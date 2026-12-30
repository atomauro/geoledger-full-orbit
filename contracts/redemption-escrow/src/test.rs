#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env,
};

use glg_sac_controller::{GlgSacController, GlgSacControllerClient};
use reserve_governor::{ReserveGovernor, ReserveGovernorClient};

use crate::{
    Error, RedemptionEscrow, RedemptionEscrowClient, RedemptionStatus, SettlementMode,
    MAX_TIMELOCK_SECS, MIN_TIMELOCK_SECS,
};

const T0: u64 = 1_798_000_000;
const TIMELOCK: u64 = 7 * 86_400;
const XAU: i128 = 26_500_000_000;
const GRAM: i128 = 1_000_000;

struct Fx<'a> {
    #[allow(dead_code)]
    env: &'a Env,
    escrow: RedemptionEscrowClient<'a>,
    escrow_id: Address,
    gov: ReserveGovernorClient<'a>,
    ctrl: GlgSacControllerClient<'a>,
    token: TokenClient<'a>,
    operator: Address,
    user: Address,
    other: Address,
    oracles: [Address; 3],
}

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn setup(env: &Env) -> Fx<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);

    let admin = Address::generate(env);
    let vault_op = Address::generate(env);
    let custodian = Address::generate(env);
    let governor = Address::generate(env);
    let auditor = Address::generate(env);
    let officer = Address::generate(env);
    let treasury = Address::generate(env);
    let fee_pool = Address::generate(env);
    let user = Address::generate(env);
    let other = Address::generate(env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = sac.address();
    let sac_admin = StellarAssetClient::new(env, &sac_addr);
    let token = TokenClient::new(env, &sac_addr);

    let gov_id = env.register(
        ReserveGovernor,
        (&admin, &vault_op, &custodian, &governor, &auditor),
    );
    let gov = ReserveGovernorClient::new(env, &gov_id);
    let oracles = [
        Address::generate(env),
        Address::generate(env),
        Address::generate(env),
    ];
    for o in oracles.iter() {
        gov.register_oracle(o);
        gov.submit_oracle_price(o, &XAU, &T0);
    }

    let ctrl_id = env.register(GlgSacController, (&admin, &governor, &officer, &sac_addr));
    let ctrl = GlgSacControllerClient::new(env, &ctrl_id);
    sac_admin.set_admin(&ctrl_id);
    ctrl.set_reserve_governor(&gov_id);
    gov.set_controller(&ctrl_id);

    let escrow_id = env.register(
        RedemptionEscrow,
        (&admin, &vault_op, &sac_addr, &ctrl_id, &gov_id, &TIMELOCK),
    );
    let escrow = RedemptionEscrowClient::new(env, &escrow_id);
    ctrl.set_redemption_escrow(&escrow_id);
    ctrl.set_ramp_config(&admin, &fee_pool, &50, &30);

    // Lock 1,000 g of pilot gold and mint 500 g GLG to treasury.
    let rfid = h(env, 1);
    gov.register_scan(
        &vault_op,
        &rfid,
        &h(env, 2),
        &(1_000 * GRAM),
        &10_000,
        &h(env, 3),
        &h(env, 4),
        &h(env, 5),
    );
    gov.confirm_assignment(&custodian, &rfid, &h(env, 6));
    gov.lock_parcels(&governor, &vec![env, rfid], &h(env, 7));

    ctrl.authorize_system_accounts(&vec![
        env,
        treasury.clone(),
        fee_pool.clone(),
        user.clone(),
        other.clone(),
        escrow_id.clone(),
        ctrl_id.clone(),
    ]);
    ctrl.mint(&treasury, &(500 * GRAM));
    token.transfer(&treasury, &user, &(200 * GRAM * 10));
    token.transfer(&treasury, &other, &(100 * GRAM * 10));

    Fx {
        env,
        escrow,
        escrow_id,
        gov,
        ctrl,
        token,
        operator: vault_op,
        user,
        other,
        oracles,
    }
}

fn stroops(ug: i128) -> i128 {
    ug * 10
}

#[test]
fn request_locks_glg_in_escrow() {
    let env = Env::default();
    let f = setup(&env);
    let before = f.token.balance(&f.user);

    let id = f.escrow.request_redemption(
        &f.user,
        &(50 * GRAM),
        &h(&env, 20),
        &SettlementMode::PhysicalDelivery,
    );
    assert_eq!(id, 1);
    assert_eq!(f.token.balance(&f.user), before - stroops(50 * GRAM));
    assert_eq!(f.token.balance(&f.escrow_id), stroops(50 * GRAM));

    let r = f.escrow.get_redemption(&id).unwrap();
    assert_eq!(r.status, RedemptionStatus::Pending);
    assert_eq!(r.amount_ug, 50 * GRAM);
    assert_eq!(r.expires_at, T0 + TIMELOCK);
    assert_eq!(r.settlement_mode, SettlementMode::PhysicalDelivery);

    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.pending_count, 1);
    assert_eq!(stats.pending_ug, 50 * GRAM);
    assert_eq!(stats.escrow_balance_ug, 50 * GRAM);
    assert_eq!(f.escrow.list_user_redemptions(&f.user).len(), 1);
}

#[test]
fn fulfill_burns_escrowed_glg_and_updates_supply() {
    let env = Env::default();
    let f = setup(&env);
    let supply_before = f.ctrl.get_supply_state().1;
    let id = f.escrow.request_redemption(
        &f.user,
        &(40 * GRAM),
        &h(&env, 21),
        &SettlementMode::UsdcSettlement,
    );

    f.escrow.fulfill_redemption(&f.operator, &id, &h(&env, 30));

    let r = f.escrow.get_redemption(&id).unwrap();
    assert_eq!(r.status, RedemptionStatus::Fulfilled);
    assert_eq!(r.receipt_hash, h(&env, 30));
    assert_eq!(f.token.balance(&f.escrow_id), 0);
    assert_eq!(f.ctrl.get_supply_state().1, supply_before - 40 * GRAM);

    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.fulfilled_count, 1);
    assert_eq!(stats.fulfilled_ug, 40 * GRAM);
    assert_eq!(stats.pending_count, 0);
    assert_eq!(stats.escrow_balance_ug, 0);

    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &id, &h(&env, 31)),
        Err(Ok(Error::RedemptionNotPending))
    );
}

#[test]
fn expired_redemption_refunds_full_amount_to_holder() {
    let env = Env::default();
    let f = setup(&env);
    let before = f.token.balance(&f.user);
    let supply_before = f.ctrl.get_supply_state().1;
    let id = f.escrow.request_redemption(
        &f.user,
        &(25 * GRAM),
        &h(&env, 22),
        &SettlementMode::PhysicalDelivery,
    );

    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.user, &id),
        Err(Ok(Error::TimelockNotExpired))
    );
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.other, &id),
        Err(Ok(Error::Unauthorized))
    );

    env.ledger().set_timestamp(T0 + TIMELOCK);
    f.escrow.cancel_expired_redemption(&f.user, &id);

    assert_eq!(f.token.balance(&f.user), before);
    assert_eq!(f.token.balance(&f.escrow_id), 0);
    assert_eq!(f.ctrl.get_supply_state().1, supply_before);
    let r = f.escrow.get_redemption(&id).unwrap();
    assert_eq!(r.status, RedemptionStatus::Cancelled);

    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.cancelled_count, 1);
    assert_eq!(stats.refunded_ug, 25 * GRAM);

    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &id, &h(&env, 32)),
        Err(Ok(Error::RedemptionNotPending))
    );
}

#[test]
fn fulfillment_is_restricted_to_vault_operator() {
    let env = Env::default();
    let f = setup(&env);
    let id = f.escrow.request_redemption(
        &f.user,
        &(10 * GRAM),
        &h(&env, 23),
        &SettlementMode::PhysicalDelivery,
    );
    assert_eq!(
        f.escrow.try_fulfill_redemption(&f.other, &id, &h(&env, 33)),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &id, &h(&env, 0)),
        Err(Ok(Error::InvalidReceipt))
    );
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &99, &h(&env, 33)),
        Err(Ok(Error::RedemptionNotFound))
    );
}

#[test]
fn request_validation_and_pause() {
    let env = Env::default();
    let f = setup(&env);
    assert_eq!(
        f.escrow.try_request_redemption(
            &f.user,
            &0,
            &h(&env, 24),
            &SettlementMode::PhysicalDelivery
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        f.escrow.try_request_redemption(
            &f.user,
            &GRAM,
            &h(&env, 0),
            &SettlementMode::PhysicalDelivery
        ),
        Err(Ok(Error::InvalidVault))
    );
    assert!(f
        .escrow
        .try_request_redemption(
            &f.user,
            &(1_000 * GRAM),
            &h(&env, 24),
            &SettlementMode::PhysicalDelivery
        )
        .is_err());

    f.escrow.set_paused(&true);
    assert_eq!(
        f.escrow.try_request_redemption(
            &f.user,
            &GRAM,
            &h(&env, 24),
            &SettlementMode::PhysicalDelivery
        ),
        Err(Ok(Error::Paused))
    );
}

#[test]
fn price_guard_breaker_blocks_new_redemptions() {
    let env = Env::default();
    let f = setup(&env);
    f.gov
        .submit_oracle_price(&f.oracles[2], &(XAU + XAU / 10), &T0);
    assert!(f
        .escrow
        .try_request_redemption(
            &f.user,
            &(5 * GRAM),
            &h(&env, 25),
            &SettlementMode::PhysicalDelivery
        )
        .is_err());
    assert_eq!(f.token.balance(&f.escrow_id), 0);
}

#[test]
fn multiple_redemptions_are_tracked_per_user() {
    let env = Env::default();
    let f = setup(&env);
    let a = f.escrow.request_redemption(
        &f.user,
        &(5 * GRAM),
        &h(&env, 26),
        &SettlementMode::PhysicalDelivery,
    );
    let b = f.escrow.request_redemption(
        &f.other,
        &(7 * GRAM),
        &h(&env, 27),
        &SettlementMode::UsdcSettlement,
    );
    let c = f.escrow.request_redemption(
        &f.user,
        &(3 * GRAM),
        &h(&env, 28),
        &SettlementMode::PhysicalDelivery,
    );
    assert_eq!((a, b, c), (1, 2, 3));

    f.escrow.fulfill_redemption(&f.operator, &a, &h(&env, 40));

    let mine = f.escrow.list_user_redemptions(&f.user);
    assert_eq!(mine.len(), 2);
    assert_eq!(mine.get(0).unwrap().status, RedemptionStatus::Fulfilled);
    assert_eq!(mine.get(1).unwrap().id, c);
    assert_eq!(f.escrow.list_user_redemptions(&f.other).len(), 1);

    let all = f.escrow.list_redemptions(&1, &10);
    assert_eq!(all.len(), 3);

    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.total_requests, 3);
    assert_eq!(stats.pending_count, 2);
    assert_eq!(stats.pending_ug, 10 * GRAM);
    assert_eq!(stats.escrow_balance_ug, 10 * GRAM);
}

#[test]
fn timelock_configuration_bounds() {
    let env = Env::default();
    let f = setup(&env);
    assert_eq!(
        f.escrow.try_set_timelock(&60),
        Err(Ok(Error::InvalidTimelock))
    );
    f.escrow.set_timelock(&86_400);
    assert_eq!(f.escrow.get_escrow_stats().timelock_secs, 86_400);
}

#[test]
fn constructor_enforces_timelock_bounds() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let sac = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let controller = Address::generate(&env);
    let governor = Address::generate(&env);

    for bad in [1, MIN_TIMELOCK_SECS - 1, MAX_TIMELOCK_SECS + 1, u64::MAX] {
        let deployed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(
                RedemptionEscrow,
                (&admin, &operator, &sac, &controller, &governor, &bad),
            )
        }));
        assert!(deployed.is_err(), "timelock {bad} must be rejected");
    }

    for good in [0, MIN_TIMELOCK_SECS, TIMELOCK, MAX_TIMELOCK_SECS] {
        let id = env.register(
            RedemptionEscrow,
            (&admin, &operator, &sac, &controller, &governor, &good),
        );
        let expected = if good == 0 {
            crate::DEFAULT_TIMELOCK_SECS
        } else {
            good
        };
        assert_eq!(
            RedemptionEscrowClient::new(&env, &id)
                .get_escrow_stats()
                .timelock_secs,
            expected
        );
    }
}

fn corrupt_pending_ug(env: &Env, escrow_id: &Address, pending_ug: i128) {
    env.as_contract(escrow_id, || {
        let mut stats: crate::Stats = env
            .storage()
            .instance()
            .get(&crate::DataKey::Stats)
            .unwrap();
        stats.pending_ug = pending_ug;
        env.storage().instance().set(&crate::DataKey::Stats, &stats);
    });
}

#[test]
fn settlement_rejects_inconsistent_pending_accounting_before_token_calls() {
    let env = Env::default();
    let f = setup(&env);
    let fulfill_id = f.escrow.request_redemption(
        &f.user,
        &(20 * GRAM),
        &h(&env, 50),
        &SettlementMode::PhysicalDelivery,
    );
    let cancel_id = f.escrow.request_redemption(
        &f.other,
        &(15 * GRAM),
        &h(&env, 51),
        &SettlementMode::UsdcSettlement,
    );
    let escrow_before = f.token.balance(&f.escrow_id);
    let supply_before = f.ctrl.get_supply_state().1;

    // Simulate drifted accounting where pending_ug is lower than the settled amount.
    corrupt_pending_ug(&env, &f.escrow_id, 10 * GRAM);
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &fulfill_id, &h(&env, 52)),
        Err(Ok(Error::Underflow))
    );

    env.ledger().set_timestamp(T0 + TIMELOCK);
    corrupt_pending_ug(&env, &f.escrow_id, 10 * GRAM);
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.other, &cancel_id),
        Err(Ok(Error::Underflow))
    );

    // Failed settlements leave the escrowed GLG, supply, and request states untouched.
    assert_eq!(f.token.balance(&f.escrow_id), escrow_before);
    assert_eq!(f.ctrl.get_supply_state().1, supply_before);
    assert_eq!(
        f.escrow.get_redemption(&fulfill_id).unwrap().status,
        RedemptionStatus::Pending
    );
    assert_eq!(
        f.escrow.get_redemption(&cancel_id).unwrap().status,
        RedemptionStatus::Pending
    );

    // With consistent accounting both settlements succeed and pending_ug returns to zero.
    corrupt_pending_ug(&env, &f.escrow_id, 35 * GRAM);
    f.escrow
        .fulfill_redemption(&f.operator, &fulfill_id, &h(&env, 53));
    f.escrow.cancel_expired_redemption(&f.other, &cancel_id);
    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.pending_ug, 0);
    assert_eq!(stats.fulfilled_ug, 20 * GRAM);
    assert_eq!(stats.refunded_ug, 15 * GRAM);
    assert_eq!(f.token.balance(&f.escrow_id), 0);
}

#[test]
fn cancel_is_rejected_until_the_timelock_and_allowed_at_expiry() {
    let env = Env::default();
    let f = setup(&env);
    let id = f.escrow.request_redemption(
        &f.user,
        &(10 * GRAM),
        &h(&env, 70),
        &SettlementMode::PhysicalDelivery,
    );
    let expires_at = f.escrow.get_redemption(&id).unwrap().expires_at;
    assert_eq!(expires_at, T0 + TIMELOCK);

    env.ledger().set_timestamp(expires_at - 1);
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.user, &id),
        Err(Ok(Error::TimelockNotExpired))
    );
    assert_eq!(
        f.escrow.get_redemption(&id).unwrap().status,
        RedemptionStatus::Pending
    );

    env.ledger().set_timestamp(expires_at);
    let before = f.token.balance(&f.user);
    f.escrow.cancel_expired_redemption(&f.user, &id);
    assert_eq!(f.token.balance(&f.user), before + stroops(10 * GRAM));
    assert_eq!(
        f.escrow.get_redemption(&id).unwrap().status,
        RedemptionStatus::Cancelled
    );
}

#[test]
fn holder_can_reclaim_after_expiry_even_while_escrow_is_paused() {
    let env = Env::default();
    let f = setup(&env);
    let id = f.escrow.request_redemption(
        &f.user,
        &(8 * GRAM),
        &h(&env, 71),
        &SettlementMode::PhysicalDelivery,
    );
    f.escrow.set_paused(&true);
    assert!(f.escrow.get_escrow_stats().paused);

    env.ledger().set_timestamp(T0 + TIMELOCK);
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &id, &h(&env, 72)),
        Err(Ok(Error::Paused))
    );

    let before = f.token.balance(&f.user);
    f.escrow.cancel_expired_redemption(&f.user, &id);
    assert_eq!(f.token.balance(&f.user), before + stroops(8 * GRAM));
    assert_eq!(
        f.escrow.get_redemption(&id).unwrap().status,
        RedemptionStatus::Cancelled
    );
    assert_eq!(f.escrow.get_escrow_stats().pending_ug, 0);
}

#[test]
fn premature_cancel_by_holder_or_stranger_is_rejected() {
    let env = Env::default();
    let f = setup(&env);
    let id = f.escrow.request_redemption(
        &f.user,
        &(6 * GRAM),
        &h(&env, 73),
        &SettlementMode::UsdcSettlement,
    );
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.user, &id),
        Err(Ok(Error::TimelockNotExpired))
    );
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.other, &id),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(f.token.balance(&f.escrow_id), stroops(6 * GRAM));
}

#[test]
fn double_fulfill_and_double_cancel_are_rejected() {
    let env = Env::default();
    let f = setup(&env);
    let fulfilled = f.escrow.request_redemption(
        &f.user,
        &(4 * GRAM),
        &h(&env, 74),
        &SettlementMode::PhysicalDelivery,
    );
    let cancelled = f.escrow.request_redemption(
        &f.other,
        &(5 * GRAM),
        &h(&env, 75),
        &SettlementMode::PhysicalDelivery,
    );

    f.escrow
        .fulfill_redemption(&f.operator, &fulfilled, &h(&env, 76));
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &fulfilled, &h(&env, 77)),
        Err(Ok(Error::RedemptionNotPending))
    );

    env.ledger().set_timestamp(T0 + TIMELOCK);
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.user, &fulfilled),
        Err(Ok(Error::RedemptionNotPending))
    );
    f.escrow.cancel_expired_redemption(&f.other, &cancelled);
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.other, &cancelled),
        Err(Ok(Error::RedemptionNotPending))
    );
    assert_eq!(
        f.escrow
            .try_fulfill_redemption(&f.operator, &cancelled, &h(&env, 78)),
        Err(Ok(Error::RedemptionNotPending))
    );

    let stats = f.escrow.get_escrow_stats();
    assert_eq!(stats.pending_count, 0);
    assert_eq!(stats.pending_ug, 0);
    assert_eq!(stats.fulfilled_count, 1);
    assert_eq!(stats.cancelled_count, 1);
}

#[test]
fn pending_accounting_tracks_concurrent_redemptions_until_settlement() {
    let env = Env::default();
    let f = setup(&env);
    let amounts = [3 * GRAM, 11 * GRAM, 7 * GRAM, 2 * GRAM];
    let mut ids = [0u64; 4];
    ids[0] = f.escrow.request_redemption(
        &f.user,
        &amounts[0],
        &h(&env, 80),
        &SettlementMode::PhysicalDelivery,
    );
    ids[1] = f.escrow.request_redemption(
        &f.other,
        &amounts[1],
        &h(&env, 81),
        &SettlementMode::UsdcSettlement,
    );
    ids[2] = f.escrow.request_redemption(
        &f.user,
        &amounts[2],
        &h(&env, 82),
        &SettlementMode::PhysicalDelivery,
    );
    ids[3] = f.escrow.request_redemption(
        &f.other,
        &amounts[3],
        &h(&env, 83),
        &SettlementMode::UsdcSettlement,
    );

    let opened = f.escrow.get_escrow_stats();
    assert_eq!(opened.pending_count, 4);
    assert_eq!(opened.pending_ug, amounts.iter().sum::<i128>());
    assert_eq!(opened.escrow_balance_ug, opened.pending_ug);
    assert_eq!(f.token.balance(&f.escrow_id), stroops(opened.pending_ug));

    f.escrow
        .fulfill_redemption(&f.operator, &ids[1], &h(&env, 84));
    let after_fulfill = f.escrow.get_escrow_stats();
    assert_eq!(after_fulfill.pending_count, 3);
    assert_eq!(
        after_fulfill.pending_ug,
        amounts[0] + amounts[2] + amounts[3]
    );
    assert_eq!(after_fulfill.escrow_balance_ug, after_fulfill.pending_ug);

    env.ledger().set_timestamp(T0 + TIMELOCK);
    f.escrow.cancel_expired_redemption(&f.user, &ids[0]);
    f.escrow.cancel_expired_redemption(&f.other, &ids[3]);
    let after_cancel = f.escrow.get_escrow_stats();
    assert_eq!(after_cancel.pending_count, 1);
    assert_eq!(after_cancel.pending_ug, amounts[2]);
    assert_eq!(after_cancel.refunded_ug, amounts[0] + amounts[3]);
    assert_eq!(f.token.balance(&f.escrow_id), stroops(amounts[2]));

    f.escrow
        .fulfill_redemption(&f.operator, &ids[2], &h(&env, 85));
    let closed = f.escrow.get_escrow_stats();
    assert_eq!(closed.pending_count, 0);
    assert_eq!(closed.pending_ug, 0);
    assert_eq!(closed.fulfilled_ug, amounts[1] + amounts[2]);
    assert_eq!(f.token.balance(&f.escrow_id), 0);
}

#[test]
fn timelock_update_applies_only_to_new_requests_and_respects_bounds() {
    let env = Env::default();
    let f = setup(&env);
    let first = f.escrow.request_redemption(
        &f.user,
        &(2 * GRAM),
        &h(&env, 86),
        &SettlementMode::PhysicalDelivery,
    );
    assert_eq!(
        f.escrow.get_redemption(&first).unwrap().expires_at,
        T0 + TIMELOCK
    );

    assert_eq!(
        f.escrow.try_set_timelock(&(MIN_TIMELOCK_SECS - 1)),
        Err(Ok(Error::InvalidTimelock))
    );
    assert_eq!(
        f.escrow.try_set_timelock(&(MAX_TIMELOCK_SECS + 1)),
        Err(Ok(Error::InvalidTimelock))
    );
    f.escrow.set_timelock(&MIN_TIMELOCK_SECS);
    let second = f.escrow.request_redemption(
        &f.other,
        &(2 * GRAM),
        &h(&env, 87),
        &SettlementMode::PhysicalDelivery,
    );
    assert_eq!(
        f.escrow.get_redemption(&second).unwrap().expires_at,
        T0 + MIN_TIMELOCK_SECS
    );
    assert_eq!(
        f.escrow.get_redemption(&first).unwrap().expires_at,
        T0 + TIMELOCK
    );

    env.ledger().set_timestamp(T0 + MIN_TIMELOCK_SECS);
    f.escrow.cancel_expired_redemption(&f.other, &second);
    assert_eq!(
        f.escrow.try_cancel_expired_redemption(&f.user, &first),
        Err(Ok(Error::TimelockNotExpired))
    );
}
