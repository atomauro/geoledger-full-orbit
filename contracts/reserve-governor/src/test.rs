#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    vec, Address, BytesN, Env,
};

use crate::{Error, ParcelState, ReserveGovernor, ReserveGovernorClient};

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

#[test]
fn test_reserve_lifecycle_dore_rejection_refine_lock_and_por() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let custodian = Address::generate(&env);
    let governor = Address::generate(&env);
    let auditor = Address::generate(&env);
    let controller = Address::generate(&env);
    let redeemer = Address::generate(&env);

    let gov_id = env.register(
        ReserveGovernor,
        (&admin, &operator, &custodian, &governor, &auditor),
    );
    let client = ReserveGovernorClient::new(&env, &gov_id);
    crate::seed_healthy_oracles(&env, &gov_id);
    client.set_controller(&controller);

    // 1. Unrefined dore (819.0 ‰) scans successfully but fails confirm_assignment
    let dore_rfid = h(&env, 1);
    let dore_pure = client.register_scan(
        &operator,
        &dore_rfid,
        &h(&env, 10),
        &3_050_000_000, // 3,050 g gross
        &8_190,         // 819.0 ‰
        &h(&env, 20),
        &h(&env, 30),
        &h(&env, 40),
    );
    assert_eq!(dore_pure, 2_497_950_000);
    assert!(!env.auths().is_empty());

    let assign_dore = client.try_confirm_assignment(&custodian, &dore_rfid, &h(&env, 41));
    assert_eq!(assign_dore, Err(Ok(Error::UnrefinedGoldNotEligible)));

    // 2. Refining cannot yield more fine gold than the input dore contains
    let bar_rfid = h(&env, 2);
    let bad_refine = client.try_refine_parcel(
        &operator,
        &dore_rfid,
        &bar_rfid,
        &h(&env, 11),
        &2_600_000_000,
        &9_999,
        &h(&env, 20),
        &h(&env, 42),
    );
    assert_eq!(bad_refine, Err(Ok(Error::RefinedExceedsDoreInput)));

    // 3. Valid refining (1,000 g @ 999.9 ‰ -> 999.9 g fine)
    let refined_pure = client.refine_parcel(
        &operator,
        &dore_rfid,
        &bar_rfid,
        &h(&env, 11),
        &1_000_000_000,
        &9_999,
        &h(&env, 21),
        &h(&env, 43),
    );
    assert_eq!(refined_pure, 999_900_000);
    assert_eq!(
        client.get_parcel(&dore_rfid).unwrap().state,
        ParcelState::RefinedConsumed
    );

    // 4. Custodian assigns and governor locks with external PoR enforcement active
    client.confirm_assignment(&custodian, &bar_rfid, &h(&env, 44));
    assert_eq!(
        client.get_parcel(&bar_rfid).unwrap().state,
        ParcelState::Assigned
    );

    env.ledger().set_timestamp(1_765_000_000);
    client.set_external_por_enforcement(&true, &604_800); // 7 days max staleness
    client.attest_external_por(&auditor, &1_500_000_000, &h(&env, 45));

    let locked = client.lock_parcels(&governor, &vec![&env, bar_rfid.clone()], &h(&env, 46));
    assert_eq!(locked, 999_900_000);
    assert_eq!(
        client.get_reserve_summary().total_locked_pure_ug,
        999_900_000
    );

    // 5. assert_mint_capacity accepts <= locked and rejects > locked or an expired audit
    client.assert_mint_capacity(&999_900_000);
    assert_eq!(
        client.try_assert_mint_capacity(&999_900_001),
        Err(Ok(Error::ReserveInvariantBreached))
    );

    // 6. Atomic redemption from the registered SAC controller
    let unlocked = client.unlock_for_redemption(&bar_rfid, &redeemer, &0);
    assert_eq!(unlocked, 999_900_000);
    assert_eq!(client.get_reserve_summary().total_locked_pure_ug, 0);

    client.confirm_physical_delivery(&custodian, &bar_rfid, &h(&env, 47));
    assert_eq!(
        client.get_parcel(&bar_rfid).unwrap().state,
        ParcelState::Delivered
    );

    // 7. Daily anchoring for CO (PTM/OTTM) and PE (SUNAT/REINFO)
    client.anchor_daily_traceability_root(&operator, &0, &20261210, &h(&env, 90));
    client.anchor_daily_traceability_root(&operator, &1, &20261210, &h(&env, 91));
    assert_eq!(
        client.get_traceability_root(&0, &20261210),
        Some(h(&env, 90))
    );
    assert_eq!(
        client.get_traceability_root(&1, &20261210),
        Some(h(&env, 91))
    );

    // 8. An expired external audit blocks new mints
    env.ledger().set_timestamp(1_765_000_000 + 700_000);
    assert_eq!(
        client.try_assert_mint_capacity(&0),
        Err(Ok(Error::ExternalPorAuditStale))
    );
}
