#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    vec, Address, BytesN, Env,
};

use crate::{ReserveGovernor, ReserveGovernorClient};

const T0: u64 = 1_798_000_000;
const XAU: i128 = 26_500_000_000; // 2,650.00 USD/oz (7 decimals)
const DAY: u64 = 86_400;

struct Fixture<'a> {
    env: &'a Env,
    client: ReserveGovernorClient<'a>,
    operator: Address,
    custodian: Address,
    governor: Address,
    auditor: Address,
    oracles: [Address; 3],
}

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn setup(env: &Env) -> Fixture<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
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
    let oracles = [
        Address::generate(env),
        Address::generate(env),
        Address::generate(env),
    ];
    for o in oracles.iter() {
        client.register_oracle(o);
    }
    Fixture {
        env,
        client,
        operator,
        custodian,
        governor,
        auditor,
        oracles,
    }
}

fn lock_pilot_parcel(f: &Fixture) {
    let rfid = h(f.env, 1);
    f.client.register_scan(
        &f.operator,
        &rfid,
        &h(f.env, 2),
        &1_000_100_000,
        &9_999,
        &h(f.env, 3),
        &h(f.env, 4),
        &h(f.env, 5),
    );
    f.client
        .confirm_assignment(&f.custodian, &rfid, &h(f.env, 6));
    f.client
        .lock_parcels(&f.governor, &vec![f.env, rfid], &h(f.env, 7));
}

fn healthy_protocol(env: &Env) -> Fixture<'_> {
    let f = setup(env);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }
    f.client
        .attest_external_por(&f.auditor, &1_000_000_000, &h(f.env, 9));
    f.client.set_external_por_enforcement(&true, &(90 * DAY));
    lock_pilot_parcel(&f);
    f
}

#[test]
fn protocol_health_reports_healthy_state() {
    let env = Env::default();
    let f = healthy_protocol(&env);
    let health = f.client.get_protocol_health();
    assert!(health.healthy);
    assert!(health.can_mint);
    assert!(health.can_redeem);
    assert!(!health.breaker_tripped);
    assert!(health.por_fresh);
    assert_eq!(health.locked_pure_ug, 999_999_990);
    assert_eq!(health.external_por_ug, 1_000_000_000);
    assert_eq!(health.median_xau_usd_e6, XAU / 10);
    assert_eq!(health.timestamp, T0);
    f.client.assert_mint_capacity(&health.locked_pure_ug);
    f.client.assert_redemption_allowed();
}

#[test]
fn protocol_health_reports_tripped_circuit_breaker() {
    let env = Env::default();
    let f = healthy_protocol(&env);
    // Third oracle prints 5% above the others, beyond the 150 bps tolerance.
    f.client
        .submit_oracle_price(&f.oracles[2], &(XAU + XAU / 20), &T0);
    let health = f.client.get_protocol_health();
    assert!(!health.healthy);
    assert!(!health.can_mint);
    assert!(!health.can_redeem);
    assert!(health.breaker_tripped);
    assert!(health.por_fresh);
    assert!(f.client.try_assert_mint_capacity(&1).is_err());
    assert!(f.client.try_assert_redemption_allowed().is_err());
}

#[test]
fn protocol_health_reports_stale_external_por() {
    let env = Env::default();
    let f = healthy_protocol(&env);
    env.ledger().set_timestamp(T0 + 90 * DAY + 1);
    let now = env.ledger().timestamp();
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &now);
    }
    let health = f.client.get_protocol_health();
    assert!(!health.por_fresh);
    assert!(!health.healthy);
    assert!(!health.can_mint);
    assert!(!health.breaker_tripped);
    // Redemptions depend on the price guard only, so holders can still exit.
    assert!(health.can_redeem);
    assert_eq!(health.timestamp, now);
}

#[test]
fn protocol_health_without_locked_reserves_cannot_mint() {
    let env = Env::default();
    let f = setup(&env);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }
    let health = f.client.get_protocol_health();
    assert_eq!(health.locked_pure_ug, 0);
    assert!(!health.healthy);
    assert!(!health.can_mint);
}

#[test]
fn protocol_health_pause_blocks_mint_and_redemption_until_unpaused() {
    let env = Env::default();
    let f = healthy_protocol(&env);
    f.client.pause();
    assert!(f.client.is_paused());

    let paused = f.client.get_protocol_health();
    assert!(!paused.healthy);
    assert!(!paused.can_mint);
    assert!(!paused.can_redeem);
    assert!(!paused.breaker_tripped);
    assert!(paused.por_fresh);
    assert!(f.client.try_assert_mint_capacity(&1).is_err());
    assert!(f.client.try_assert_redemption_allowed().is_err());

    f.client.unpause();
    let resumed = f.client.get_protocol_health();
    assert!(resumed.healthy);
    assert!(resumed.can_mint);
    assert!(resumed.can_redeem);
    f.client.assert_mint_capacity(&resumed.locked_pure_ug);
    f.client.assert_redemption_allowed();
}

#[test]
fn protocol_health_matrix_tracks_breaker_por_and_reserve_flags() {
    let env = Env::default();
    let f = healthy_protocol(&env);

    // Stale external audit: minting stops, holder exits stay open.
    env.ledger().set_timestamp(T0 + 90 * DAY + 1);
    let stale_at = env.ledger().timestamp();
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &stale_at);
    }
    let stale = f.client.get_protocol_health();
    assert!(!stale.por_fresh);
    assert!(!stale.can_mint);
    assert!(stale.can_redeem);
    assert!(!stale.breaker_tripped);

    // A fresh attestation restores minting at the exact staleness boundary.
    f.client
        .attest_external_por(&f.auditor, &1_000_000_000, &h(f.env, 9));
    env.ledger().set_timestamp(stale_at + 90 * DAY);
    let boundary = env.ledger().timestamp();
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &boundary);
    }
    let fresh = f.client.get_protocol_health();
    assert!(fresh.por_fresh);
    assert!(fresh.can_mint);
    assert!(fresh.healthy);

    // Divergence trips the breaker and closes both mint and redemption.
    f.client
        .submit_oracle_price(&f.oracles[0], &(XAU + XAU / 10), &boundary);
    let tripped = f.client.get_protocol_health();
    assert!(tripped.breaker_tripped);
    assert!(!tripped.can_mint);
    assert!(!tripped.can_redeem);
    assert!(!tripped.healthy);
    assert!(tripped.por_fresh);
}

#[test]
fn lock_parcels_enforces_batch_limits_and_governor_role() {
    let env = Env::default();
    let f = setup(&env);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }

    let empty: soroban_sdk::Vec<BytesN<32>> = soroban_sdk::Vec::new(&env);
    assert_eq!(
        f.client.try_lock_parcels(&f.governor, &empty, &h(&env, 8)),
        Err(Ok(crate::Error::InvalidAmount))
    );

    let mut oversized: soroban_sdk::Vec<BytesN<32>> = soroban_sdk::Vec::new(&env);
    for seed in 1..=51u8 {
        oversized.push_back(h(&env, seed));
    }
    assert_eq!(oversized.len(), crate::MAX_BATCH_PARCELS + 1);
    assert_eq!(
        f.client
            .try_lock_parcels(&f.governor, &oversized, &h(&env, 8)),
        Err(Ok(crate::Error::BatchTooLarge))
    );

    let rfid = h(&env, 1);
    f.client.register_scan(
        &f.operator,
        &rfid,
        &h(&env, 2),
        &1_000_000_000,
        &10_000,
        &h(&env, 3),
        &h(&env, 4),
        &h(&env, 5),
    );
    f.client
        .confirm_assignment(&f.custodian, &rfid, &h(&env, 6));

    let stranger = Address::generate(&env);
    assert!(f
        .client
        .try_lock_parcels(&stranger, &vec![&env, rfid.clone()], &h(&env, 7))
        .is_err());
    assert!(f
        .client
        .try_lock_parcels(&f.operator, &vec![&env, rfid.clone()], &h(&env, 7))
        .is_err());
    assert_eq!(f.client.get_reserve_summary().total_locked_pure_ug, 0);

    let locked = f
        .client
        .lock_parcels(&f.governor, &vec![&env, rfid], &h(&env, 7));
    assert_eq!(locked, 1_000_000_000);
}

#[test]
fn operational_roles_reject_cross_role_callers() {
    let env = Env::default();
    let f = setup(&env);
    let rfid = h(&env, 1);

    assert!(f
        .client
        .try_register_scan(
            &f.custodian,
            &rfid,
            &h(&env, 2),
            &1_000_000_000,
            &10_000,
            &h(&env, 3),
            &h(&env, 4),
            &h(&env, 5),
        )
        .is_err());
    assert!(f
        .client
        .try_register_scan(
            &f.governor,
            &rfid,
            &h(&env, 2),
            &1_000_000_000,
            &10_000,
            &h(&env, 3),
            &h(&env, 4),
            &h(&env, 5),
        )
        .is_err());
    assert!(f.client.get_parcel(&rfid).is_none());

    f.client.register_scan(
        &f.operator,
        &rfid,
        &h(&env, 2),
        &1_000_000_000,
        &10_000,
        &h(&env, 3),
        &h(&env, 4),
        &h(&env, 5),
    );
    assert!(f
        .client
        .try_confirm_assignment(&f.operator, &rfid, &h(&env, 6))
        .is_err());
    assert!(f
        .client
        .try_confirm_assignment(&f.auditor, &rfid, &h(&env, 6))
        .is_err());
    f.client
        .confirm_assignment(&f.custodian, &rfid, &h(&env, 6));

    assert!(f
        .client
        .try_attest_external_por(&f.operator, &1_000_000_000, &h(&env, 9))
        .is_err());
    assert!(f
        .client
        .try_attest_external_por(&f.custodian, &1_000_000_000, &h(&env, 9))
        .is_err());
    f.client
        .attest_external_por(&f.auditor, &1_000_000_000, &h(&env, 9));
    assert_eq!(
        f.client.get_reserve_summary().external_audited_por_ug,
        1_000_000_000
    );
}

#[test]
fn lock_parcels_accepts_the_maximum_batch_and_rejects_replay() {
    let env = Env::default();
    let f = setup(&env);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }

    let mut batch: soroban_sdk::Vec<BytesN<32>> = soroban_sdk::Vec::new(&env);
    for seed in 1..=50u8 {
        let rfid = h(&env, seed);
        f.client.register_scan(
            &f.operator,
            &rfid,
            &h(&env, seed.wrapping_add(60)),
            &1_000_000,
            &10_000,
            &h(&env, 3),
            &h(&env, 4),
            &h(&env, 5),
        );
        f.client
            .confirm_assignment(&f.custodian, &rfid, &h(&env, 6));
        batch.push_back(rfid);
    }
    assert_eq!(batch.len(), crate::MAX_BATCH_PARCELS);
    let locked = f.client.lock_parcels(&f.governor, &batch, &h(&env, 7));
    assert_eq!(locked, 50 * 1_000_000);
    assert_eq!(
        f.client.get_reserve_summary().total_locked_pure_ug,
        50 * 1_000_000
    );

    // Locked parcels cannot be locked a second time.
    assert_eq!(
        f.client.try_lock_parcels(&f.governor, &batch, &h(&env, 8)),
        Err(Ok(crate::Error::InvalidParcelState))
    );
    assert_eq!(
        f.client.get_reserve_summary().total_locked_pure_ug,
        50 * 1_000_000
    );
}
