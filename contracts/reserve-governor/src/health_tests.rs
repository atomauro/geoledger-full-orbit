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
        .attest_external_por(&f.auditor, &1_000_000_000, &h(env, 9));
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
