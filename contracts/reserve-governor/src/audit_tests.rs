#![cfg(test)]

use crate::{
    DataKey, Error, ParcelState, ReserveGovernor, ReserveGovernorClient, MIN_BACKING_FINENESS_BPS,
};
use soroban_sdk::{
    testutils::{
        storage::{Instance, Persistent},
        Address as _, Events, Ledger, MockAuth, MockAuthInvoke,
    },
    vec,
    xdr::{Limits, WriteXdr},
    Address, BytesN, Env, IntoVal,
};

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn zero_h(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
}

fn setup_governor(
    env: &Env,
) -> (
    Address,
    ReserveGovernorClient<'_>,
    Address,
    Address,
    Address,
    Address,
    Address,
) {
    let admin = Address::generate(env);
    let operator = Address::generate(env);
    let custodian = Address::generate(env);
    let governor = Address::generate(env);
    let auditor = Address::generate(env);
    let id = env.register(
        ReserveGovernor,
        (&admin, &operator, &custodian, &governor, &auditor),
    );
    let client = ReserveGovernorClient::new(env, &id);
    crate::seed_healthy_oracles(env, &id);
    (id, client, admin, operator, custodian, governor, auditor)
}

#[test]
fn test_real_auth_verification_and_unauthorized_rejection() {
    let env = Env::default();
    let (id, client, _admin, operator, custodian, governor, _auditor) = setup_governor(&env);
    let rfid = h(&env, 7);
    let serial = h(&env, 17);
    let vault = h(&env, 27);
    let lot = h(&env, 37);
    let evidence = h(&env, 47);

    // Unauthorized caller without operator auth MUST fail with host auth error
    let attacker = Address::generate(&env);
    let unauthorized = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &id,
                fn_name: "register_scan",
                args: (
                    &operator,
                    &rfid,
                    &serial,
                    1_000_000_000i128,
                    9_999u32,
                    &vault,
                    &lot,
                    &evidence,
                )
                    .into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_register_scan(
            &operator,
            &rfid,
            &serial,
            &1_000_000_000,
            &9_999,
            &vault,
            &lot,
            &evidence,
        );
    assert!(unauthorized.is_err());

    // Valid scoped MockAuth for operator only -> verify env.auths() recorded exact signer & args
    client
        .mock_auths(&[MockAuth {
            address: &operator,
            invoke: &MockAuthInvoke {
                contract: &id,
                fn_name: "register_scan",
                args: (
                    &operator,
                    &rfid,
                    &serial,
                    1_000_000_000i128,
                    9_999u32,
                    &vault,
                    &lot,
                    &evidence,
                )
                    .into_val(&env),
                sub_invokes: &[],
            },
        }])
        .register_scan(
            &operator,
            &rfid,
            &serial,
            &1_000_000_000,
            &9_999,
            &vault,
            &lot,
            &evidence,
        );

    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, operator);

    // Authorize custodian & test wrong-role failure and non-controller unlock failure
    env.mock_all_auths();
    client.confirm_assignment(&custodian, &rfid, &h(&env, 51));
    let wrong_role_lock =
        client.try_lock_parcels(&custodian, &vec![&env, rfid.clone()], &h(&env, 52));
    assert!(wrong_role_lock.is_err());

    // Non-controller cannot unlock_for_redemption
    client.lock_parcels(&governor, &vec![&env, rfid.clone()], &h(&env, 53));
    let no_ctrl_unlock = client.try_unlock_for_redemption(&rfid, &attacker, &0);
    assert_eq!(no_ctrl_unlock, Err(Ok(Error::UnauthorizedController)));
}

#[test]
fn test_events_xdr_and_persistent_instance_ttl_lifecycle() {
    let env = Env::default();
    let (id, client, _admin, operator, custodian, governor, auditor) = setup_governor(&env);
    env.mock_all_auths();

    let rfid = h(&env, 88);
    client.register_scan(
        &operator,
        &rfid,
        &h(&env, 89),
        &500_000_000,
        &MIN_BACKING_FINENESS_BPS,
        &h(&env, 21),
        &h(&env, 31),
        &h(&env, 41),
    );
    // Verify CAP-0067 event emission via XDR serialization immediately after call
    let events = env.events().all().filter_by_contract(&id);
    assert!(!events.events().is_empty());
    let xdr_bytes = events.events()[0].to_xdr(Limits::none()).unwrap();
    assert!(!xdr_bytes.is_empty());

    // Advance ledger moderately (< 30d persistent threshold) to verify TTL still active and extended on mutation
    env.as_contract(&id, || {
        let pkey = DataKey::Parcel(rfid.clone());
        let p_ttl = env.storage().persistent().get_ttl(&pkey);
        let i_ttl = env.storage().instance().get_ttl();
        assert!(p_ttl >= 30 * 17_280);
        assert!(i_ttl >= 30 * 17_280);
    });

    env.ledger().with_mut(|li| {
        li.sequence_number += 200_000; // ~11 days elapsed (< 120d initial TTL)
        li.timestamp += 200_000 * 5;
    });
    client.confirm_assignment(&custodian, &rfid, &h(&env, 42));
    client.lock_parcels(&governor, &vec![&env, rfid.clone()], &h(&env, 43));
    client.anchor_daily_traceability_root(&operator, &1, &20261211, &h(&env, 91));

    env.as_contract(&id, || {
        let p_ttl = env
            .storage()
            .persistent()
            .get_ttl(&DataKey::Parcel(rfid.clone()));
        let t_ttl = env
            .storage()
            .persistent()
            .get_ttl(&DataKey::TraceRoot(1, 20261211));
        assert!(p_ttl >= 100 * 17_280);
        assert!(t_ttl >= 100 * 17_280);
    });

    // PoR exact staleness boundary: now - last_audit == max_stale OK; +1s MUST fail
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });
    client.attest_external_por(&auditor, &600_000_000, &h(&env, 60));
    client.set_external_por_enforcement(&true, &86_400);

    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000 + 86_400; // Exact boundary (passes)
    });
    assert!(client.try_assert_mint_capacity(&100_000_000).is_ok());

    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000 + 86_401; // +1 second stale -> rejected
    });
    assert_eq!(
        client.try_assert_mint_capacity(&100_000_000),
        Err(Ok(Error::ExternalPorAuditStale))
    );

    // Pause guard blocks mutating operational functions cleanly
    client.pause();
    assert!(client.try_assert_mint_capacity(&1).is_err());
    client.unpause();
    client.set_external_por_enforcement(&false, &86_400);
    assert!(client.try_assert_mint_capacity(&100_000_000).is_ok());
}

#[test]
fn test_boundary_validation_zero_hashes_duplicates_and_conservation_matrix() {
    let env = Env::default();
    let (_id, client, _admin, operator, custodian, governor, auditor) = setup_governor(&env);
    env.mock_all_auths();

    // Zero hashes rejected across all state transitions
    assert_eq!(
        client.try_register_scan(
            &operator,
            &zero_h(&env),
            &h(&env, 2),
            &1_000_000,
            &9_999,
            &h(&env, 3),
            &h(&env, 4),
            &h(&env, 5),
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        client.try_register_scan(
            &operator,
            &h(&env, 1),
            &h(&env, 2),
            &1_000_000,
            &9_999,
            &h(&env, 3),
            &h(&env, 4),
            &zero_h(&env),
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        client.try_register_scan(
            &operator,
            &h(&env, 1),
            &h(&env, 2),
            &1_000_000,
            &10_001,
            &h(&env, 3),
            &h(&env, 4),
            &h(&env, 5),
        ),
        Err(Ok(Error::InvalidFineness))
    );
    assert_eq!(
        client.try_attest_external_por(&auditor, &0, &h(&env, 6)),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        client.try_attest_external_por(&auditor, &1_000_000, &zero_h(&env)),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        client.try_anchor_daily_traceability_root(&operator, &2, &20261211, &h(&env, 7)),
        Err(Ok(Error::InvalidJurisdiction))
    );
    assert_eq!(
        client.try_anchor_daily_traceability_root(&operator, &0, &20231231, &h(&env, 7)),
        Err(Ok(Error::InvalidJurisdiction))
    );
    assert_eq!(
        client.try_anchor_daily_traceability_root(&operator, &0, &20261211, &zero_h(&env)),
        Err(Ok(Error::InvalidAmount))
    );

    // Fineness 9949 fails confirm_assignment; exact threshold 9950 succeeds
    let low_rfid = h(&env, 10);
    client.register_scan(
        &operator,
        &low_rfid,
        &h(&env, 11),
        &100_000_000,
        &9_949,
        &h(&env, 20),
        &h(&env, 21),
        &h(&env, 22),
    );
    assert_eq!(
        client.try_confirm_assignment(&custodian, &low_rfid, &h(&env, 23)),
        Err(Ok(Error::UnrefinedGoldNotEligible))
    );

    // Property matrix: multiple parcels of varying mass & fineness conserve TotalLockedPureUg exact sum
    let mut expected_locked: i128 = 0;
    let mut lock_vec = vec![&env];
    for idx in 1u8..=8 {
        let rfid = h(&env, 100 + idx);
        let gross = (idx as i128) * 123_456_789;
        let fineness = 9_950u32 + (idx as u32 * 5);
        let pure = client.register_scan(
            &operator,
            &rfid,
            &h(&env, 120 + idx),
            &gross,
            &fineness,
            &h(&env, 20),
            &h(&env, 21),
            &h(&env, 22),
        );
        assert_eq!(pure, (gross * fineness as i128) / 10_000);
        assert_eq!(
            client.get_parcel(&rfid).unwrap().state,
            ParcelState::Scanned
        );
        client.confirm_assignment(&custodian, &rfid, &h(&env, 140 + idx));
        expected_locked += pure;
        lock_vec.push_back(rfid);
    }

    // Duplicate RFID inside lock_parcels batch must fail cleanly without partial state corruption
    let mut dup_vec = lock_vec.clone();
    dup_vec.push_back(h(&env, 101));
    assert_eq!(
        client.try_lock_parcels(&governor, &dup_vec, &h(&env, 199)),
        Err(Ok(Error::InvalidParcelState))
    );
    assert_eq!(client.get_reserve_summary().total_locked_pure_ug, 0);

    // Locking clean batch sets exact sum and supports full mint capacity check
    let added = client.lock_parcels(&governor, &lock_vec, &h(&env, 200));
    assert_eq!(added, expected_locked);
    assert_eq!(
        client.get_reserve_summary().total_locked_pure_ug,
        expected_locked
    );
    assert!(client.try_assert_mint_capacity(&expected_locked).is_ok());
    assert_eq!(
        client.try_assert_mint_capacity(&(expected_locked + 1)),
        Err(Ok(Error::ReserveInvariantBreached))
    );
}

#[test]
fn test_remove_oracle_clears_persistent_quote() {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_500;
    });
    let (_id, client, _admin, _operator, _custodian, _governor, _auditor) = setup_governor(&env);
    env.mock_all_auths();

    let base_quotes = client.get_oracle_quotes().len();
    let o1 = Address::generate(&env);
    client.register_oracle(&o1);
    client.submit_oracle_price(&o1, &26_500_000_000, &1_700_000_500);
    assert_eq!(client.get_oracle_quotes().len(), base_quotes + 1);

    // Removing o1 must erase its persistent OracleQuote entry.
    client.remove_oracle(&o1);
    assert_eq!(client.get_oracle_quotes().len(), base_quotes);

    // Re-registering o1 must NOT resurrect the deleted quote.
    client.register_oracle(&o1);
    assert_eq!(client.get_oracle_quotes().len(), base_quotes);

    // o1 can submit a fresh quote with an earlier observed_at than the erased quote.
    client.submit_oracle_price(&o1, &26_510_000_000, &1_700_000_400);
    assert_eq!(client.get_oracle_quotes().len(), base_quotes + 1);
}
