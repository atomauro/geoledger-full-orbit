#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    vec, Address, BytesN, Env,
};

use crate::{
    Error, GuardState, ReserveGovernor, ReserveGovernorClient, DEFAULT_MIN_ORACLE_QUORUM,
    DEFAULT_ORACLE_DEVIATION_BPS,
};

const T0: u64 = 1_798_000_000;
const XAU: i128 = 26_500_000_000; // 2,650.00 USD/oz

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

fn lock_pilot_parcel(f: &Fixture, pure_ug: i128) -> BytesN<32> {
    let rfid = h(f.env, 1);
    f.client.register_scan(
        &f.operator,
        &rfid,
        &h(f.env, 2),
        &pure_ug,
        &10_000,
        &h(f.env, 3),
        &h(f.env, 4),
        &h(f.env, 5),
    );
    f.client
        .confirm_assignment(&f.custodian, &rfid, &h(f.env, 6));
    f.client
        .lock_parcels(&f.governor, &vec![f.env, rfid.clone()], &h(f.env, 7));
    rfid
}

#[test]
fn guarded_median_price_from_three_oracles() {
    let env = Env::default();
    let f = setup(&env);
    f.client
        .submit_oracle_price(&f.oracles[0], &(XAU - 10_000_000), &T0);
    f.client.submit_oracle_price(&f.oracles[1], &XAU, &T0);
    f.client
        .submit_oracle_price(&f.oracles[2], &(XAU + 20_000_000), &T0);

    assert_eq!(f.client.get_guarded_gold_price(), XAU);
    let status = f.client.get_price_guard_status();
    assert_eq!(status.state, GuardState::Healthy);
    assert_eq!(status.fresh_oracles, 3);
    assert_eq!(status.registered_oracles, 3);
    assert!(!status.breaker_tripped);
    assert_eq!(f.client.get_oracle_quotes().len(), 3);
}

#[test]
fn breaker_trips_on_oracle_divergence_and_blocks_mint_and_redemption() {
    let env = Env::default();
    let f = setup(&env);
    lock_pilot_parcel(&f, 1_000_000_000);

    f.client.submit_oracle_price(&f.oracles[0], &XAU, &T0);
    f.client.submit_oracle_price(&f.oracles[1], &XAU, &T0);
    f.client.submit_oracle_price(&f.oracles[2], &XAU, &T0);
    f.client.assert_mint_capacity(&1_000_000_000);
    f.client.assert_redemption_allowed();

    // Third oracle prints 5% above the others, beyond the 150 bps tolerance.
    f.client
        .submit_oracle_price(&f.oracles[2], &(XAU + XAU / 20), &T0);
    let status = f.client.get_price_guard_status();
    assert_eq!(status.state, GuardState::Diverged);
    assert!(status.breaker_tripped);
    assert!(status.observed_deviation_bps > DEFAULT_ORACLE_DEVIATION_BPS);
    assert_eq!(
        f.client.try_get_guarded_gold_price(),
        Err(Ok(Error::OracleDeviationExceeded))
    );
    assert_eq!(
        f.client.try_assert_mint_capacity(&1),
        Err(Ok(Error::OracleDeviationExceeded))
    );
    assert_eq!(
        f.client.try_assert_redemption_allowed(),
        Err(Ok(Error::OracleDeviationExceeded))
    );

    // Oracle corrects its quote and the breaker resets.
    f.client.submit_oracle_price(&f.oracles[2], &XAU, &T0);
    f.client.assert_mint_capacity(&1_000_000_000);
}

#[test]
fn breaker_trips_when_quotes_go_stale() {
    let env = Env::default();
    let f = setup(&env);
    lock_pilot_parcel(&f, 1_000_000_000);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }
    f.client.assert_mint_capacity(&1);

    env.ledger().set_timestamp(T0 + 3_601);
    let status = f.client.get_price_guard_status();
    assert_eq!(status.state, GuardState::Stale);
    assert_eq!(status.fresh_oracles, 0);
    assert_eq!(
        f.client.try_assert_mint_capacity(&1),
        Err(Ok(Error::OraclePriceStale))
    );
    assert_eq!(
        f.client.try_assert_redemption_allowed(),
        Err(Ok(Error::OraclePriceStale))
    );

    // Two refreshed quotes restore quorum.
    let now = env.ledger().timestamp();
    f.client.submit_oracle_price(&f.oracles[0], &XAU, &now);
    f.client.submit_oracle_price(&f.oracles[1], &XAU, &now);
    assert_eq!(f.client.get_guarded_gold_price(), XAU);
}

#[test]
fn breaker_requires_minimum_quorum() {
    let env = Env::default();
    let f = setup(&env);
    assert_eq!(
        f.client.get_price_guard_status().state,
        GuardState::InsufficientQuorum
    );
    f.client.submit_oracle_price(&f.oracles[0], &XAU, &T0);
    assert_eq!(
        f.client.try_get_guarded_gold_price(),
        Err(Ok(Error::InsufficientOracleQuorum))
    );
    f.client.submit_oracle_price(&f.oracles[1], &XAU, &T0);
    assert_eq!(f.client.get_guarded_gold_price(), XAU);
    assert_eq!(DEFAULT_MIN_ORACLE_QUORUM, 2);
}

#[test]
fn oracle_submission_validates_registration_price_and_time() {
    let env = Env::default();
    let f = setup(&env);
    let stranger = Address::generate(&env);
    assert_eq!(
        f.client.try_submit_oracle_price(&stranger, &XAU, &T0),
        Err(Ok(Error::OracleNotRegistered))
    );
    assert_eq!(
        f.client.try_submit_oracle_price(&f.oracles[0], &0, &T0),
        Err(Ok(Error::InvalidPrice))
    );
    assert_eq!(
        f.client
            .try_submit_oracle_price(&f.oracles[0], &XAU, &(T0 + 1)),
        Err(Ok(Error::FutureTimestamp))
    );
    f.client.submit_oracle_price(&f.oracles[0], &XAU, &T0);
    assert_eq!(
        f.client
            .try_submit_oracle_price(&f.oracles[0], &XAU, &(T0 - 10)),
        Err(Ok(Error::InvalidPrice))
    );
    assert_eq!(
        f.client.try_register_oracle(&f.oracles[0]),
        Err(Ok(Error::OracleAlreadyRegistered))
    );

    f.client.remove_oracle(&f.oracles[0]);
    assert_eq!(f.client.get_oracles().len(), 2);
    assert_eq!(
        f.client.try_submit_oracle_price(&f.oracles[0], &XAU, &T0),
        Err(Ok(Error::OracleNotRegistered))
    );
}

#[test]
fn price_guard_configuration_bounds() {
    let env = Env::default();
    let f = setup(&env);
    assert_eq!(
        f.client.try_configure_price_guard(&10, &100, &2),
        Err(Ok(Error::InvalidGuardConfig))
    );
    assert_eq!(
        f.client.try_configure_price_guard(&600, &0, &2),
        Err(Ok(Error::InvalidGuardConfig))
    );
    f.client.configure_price_guard(&600, &50, &3);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }
    f.client
        .submit_oracle_price(&f.oracles[2], &(XAU + XAU / 100), &T0);
    assert_eq!(
        f.client.get_price_guard_status().state,
        GuardState::Diverged
    );
}

#[test]
fn external_por_attestation_caps_locked_reserves() {
    let env = Env::default();
    let f = setup(&env);
    for o in f.oracles.iter() {
        f.client.submit_oracle_price(o, &XAU, &T0);
    }
    f.client
        .attest_external_por(&f.auditor, &900_000_000, &h(&env, 9));
    f.client.set_external_por_enforcement(&true, &604_800);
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
    assert_eq!(
        f.client
            .try_lock_parcels(&f.governor, &vec![&env, rfid], &h(&env, 7)),
        Err(Ok(Error::ExternalPorCapExceeded))
    );
    let summary = f.client.get_reserve_summary();
    assert!(summary.enforce_external_por);
    assert_eq!(summary.external_audited_por_ug, 900_000_000);
}
