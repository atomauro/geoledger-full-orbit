use glg_sac_controller::{
    Error, FeePoolAccounting, GlgSacController, GlgSacControllerClient, DEFAULT_MAX_DAILY_MINT_UG,
    DEFAULT_MINT_WINDOW_SECS,
};
use reserve_governor::{ReserveGovernor, ReserveGovernorClient};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, IntoVal,
};

const T0: u64 = 1_798_000_000;
const GRAM: i128 = 1_000_000;

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

struct Eco<'a> {
    ctrl_id: Address,
    ctrl: GlgSacControllerClient<'a>,
    token: TokenClient<'a>,
    admin: Address,
    relayer: Address,
    treasury: Address,
    fee_pool: Address,
    user: Address,
    peer: Address,
}

fn setup<'a>(env: &'a Env) -> Eco<'a> {
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(env);
    let operator = Address::generate(env);
    let custodian = Address::generate(env);
    let gov_signer = Address::generate(env);
    let auditor = Address::generate(env);
    let relayer = Address::generate(env);
    let officer = Address::generate(env);
    let treasury = Address::generate(env);
    let fee_pool = Address::generate(env);
    let user = Address::generate(env);
    let peer = Address::generate(env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = sac.address();

    let gov_id = env.register(
        ReserveGovernor,
        (&admin, &operator, &custodian, &gov_signer, &auditor),
    );
    let gov = ReserveGovernorClient::new(env, &gov_id);
    reserve_governor::seed_healthy_oracles(env, &gov_id);

    let ctrl_id = env.register(GlgSacController, (&admin, &relayer, &officer, &sac_addr));
    let ctrl = GlgSacControllerClient::new(env, &ctrl_id);
    StellarAssetClient::new(env, &sac_addr).set_admin(&ctrl_id);
    gov.set_controller(&ctrl_id);
    ctrl.set_reserve_governor(&gov_id);
    ctrl.set_ramp_config(&relayer, &fee_pool, &50, &30);
    ctrl.authorize_system_accounts(&vec![
        env,
        treasury.clone(),
        fee_pool.clone(),
        user.clone(),
        peer.clone(),
    ]);

    let bar = h(env, 10);
    gov.register_scan(
        &operator,
        &bar,
        &h(env, 11),
        &100_000_000_000,
        &10_000,
        &h(env, 12),
        &h(env, 13),
        &h(env, 14),
    );
    gov.confirm_assignment(&custodian, &bar, &h(env, 15));
    gov.lock_parcels(&gov_signer, &vec![env, bar], &h(env, 16));

    Eco {
        ctrl_id,
        ctrl,
        token: TokenClient::new(env, &sac_addr),
        admin,
        relayer,
        treasury,
        fee_pool,
        user,
        peer,
    }
}

fn bucket_sum(stats: &FeePoolAccounting) -> i128 {
    stats.holders_20_ug
        + stats.velocity_10_ug
        + stats.producers_10_ug
        + stats.merchants_10_ug
        + stats.operations_50_ug
}

#[test]
fn daily_mint_window_rolls_exactly_at_twenty_four_hours() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.treasury, &DEFAULT_MAX_DAILY_MINT_UG);

    env.ledger()
        .set_timestamp(T0 + DEFAULT_MINT_WINDOW_SECS - 1);
    let before = eco.ctrl.get_mint_rate_limit();
    assert_eq!(before.minted_in_window_ug, DEFAULT_MAX_DAILY_MINT_UG);
    assert_eq!(before.window_start_ts, T0);
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &1),
        Err(Ok(Error::DailyMintCapExceeded))
    );

    env.ledger().set_timestamp(T0 + DEFAULT_MINT_WINDOW_SECS);
    let rolled = eco.ctrl.get_mint_rate_limit();
    assert_eq!(rolled.minted_in_window_ug, 0);
    assert_eq!(rolled.window_start_ts, T0 + DEFAULT_MINT_WINDOW_SECS);

    eco.ctrl.mint(&eco.treasury, &DEFAULT_MAX_DAILY_MINT_UG);
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().minted_in_window_ug,
        DEFAULT_MAX_DAILY_MINT_UG
    );
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &1),
        Err(Ok(Error::DailyMintCapExceeded))
    );
}

#[test]
fn failed_over_cap_mint_does_not_shift_the_window_start() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.treasury, &(600 * GRAM));
    env.ledger().set_timestamp(T0 + 3_600);
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &(401 * GRAM)),
        Err(Ok(Error::DailyMintCapExceeded))
    );
    let limit = eco.ctrl.get_mint_rate_limit();
    assert_eq!(limit.window_start_ts, T0);
    assert_eq!(limit.minted_in_window_ug, 600 * GRAM);
    eco.ctrl.mint(&eco.treasury, &(400 * GRAM));
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().minted_in_window_ug,
        1_000 * GRAM
    );
}

#[test]
fn emergency_pause_blocks_mint_ramp_and_card_but_not_secondary_sac_transfers() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.user, &(100 * GRAM));
    eco.ctrl.mint(&eco.treasury, &(100 * GRAM));
    let day_bucket = env.ledger().timestamp() / 86_400;

    eco.ctrl.emergency_pause(&true);
    assert!(eco.ctrl.is_paused());
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &GRAM),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_settle_ramp_trade(&eco.treasury, &eco.peer, &GRAM, &h(&env, 40)),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.treasury,
            &GRAM,
            &day_bucket,
            &h(&env, 41)
        ),
        Err(Ok(Error::Paused))
    );

    let peer_before = eco.token.balance(&eco.peer);
    eco.token.transfer(&eco.user, &eco.peer, &(2 * GRAM * 10));
    assert_eq!(eco.token.balance(&eco.peer), peer_before + 2 * GRAM * 10);

    eco.ctrl.emergency_pause(&false);
    eco.token
        .approve(&eco.treasury, &eco.ctrl_id, &(300 * GRAM * 10), &10_000);
    eco.ctrl
        .settle_ramp_trade(&eco.treasury, &eco.peer, &GRAM, &h(&env, 42));
    eco.ctrl
        .settle_card_payment_jit(&eco.user, &eco.treasury, &GRAM, &day_bucket, &h(&env, 43));
}

#[test]
fn clawback_remains_available_while_emergency_paused() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.user, &(50 * GRAM));
    let supply_before = eco.ctrl.get_supply_state().1;

    eco.ctrl.emergency_pause(&true);
    eco.ctrl
        .clawback_and_burn(&eco.user, &(10 * GRAM), &h(&env, 50));
    assert_eq!(eco.ctrl.get_supply_state().1, supply_before - 10 * GRAM);
    assert!(eco.ctrl.is_paused());
    assert_eq!(eco.token.balance(&eco.user), 40 * GRAM * 10);
}

#[test]
fn admin_handover_requires_both_outgoing_and_incoming_signatures() {
    let env = Env::default();
    let eco = setup(&env);
    let next_admin = Address::generate(&env);

    let incoming_only = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &next_admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "set_admin",
                args: (&next_admin,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_admin(&next_admin);
    assert!(incoming_only.is_err());

    let outgoing_only = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &eco.admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "set_admin",
                args: (&next_admin,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_admin(&next_admin);
    assert!(outgoing_only.is_err());

    let both = eco
        .ctrl
        .mock_auths(&[
            MockAuth {
                address: &eco.admin,
                invoke: &MockAuthInvoke {
                    contract: &eco.ctrl_id,
                    fn_name: "set_admin",
                    args: (&next_admin,).into_val(&env),
                    sub_invokes: &[],
                },
            },
            MockAuth {
                address: &next_admin,
                invoke: &MockAuthInvoke {
                    contract: &eco.ctrl_id,
                    fn_name: "set_admin",
                    args: (&next_admin,).into_val(&env),
                    sub_invokes: &[],
                },
            },
        ])
        .try_set_admin(&next_admin);
    assert!(both.is_ok());

    // The outgoing admin can no longer pause the controller.
    let stale_admin = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &eco.admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "emergency_pause",
                args: (true,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_emergency_pause(&true);
    assert!(stale_admin.is_err());
    assert!(!eco.ctrl.is_paused());

    let new_admin_pause = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &next_admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "emergency_pause",
                args: (true,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_emergency_pause(&true);
    assert!(new_admin_pause.is_ok());
}

#[test]
fn fee_buckets_conserve_every_microgram_across_mixed_settlements() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.user, &(300 * GRAM));
    eco.ctrl.mint(&eco.treasury, &(300 * GRAM));
    let day_bucket = env.ledger().timestamp() / 86_400;

    let transfers = [1i128, 7, 333, 1_001, 12_345, 999_999, 2_500_001];
    for (i, amount) in transfers.iter().enumerate() {
        eco.ctrl.transfer_p2p_with_fee(&eco.user, &eco.peer, amount);
        let stats = eco.ctrl.get_fee_pool_accounting();
        assert_eq!(bucket_sum(&stats), stats.total_collected_ug);
        assert!(stats.total_collected_ug >= 0);
        let _ = i;
    }

    eco.token
        .approve(&eco.treasury, &eco.ctrl_id, &(300 * GRAM * 10), &10_000);
    eco.ctrl
        .settle_ramp_trade(&eco.treasury, &eco.peer, &12_347, &h(&env, 60));
    eco.ctrl
        .settle_card_payment_jit(&eco.user, &eco.treasury, &77_777, &day_bucket, &h(&env, 61));
    eco.ctrl
        .escrow_for_redemption(&eco.user, &1_234_567, &h(&env, 62));

    let stats = eco.ctrl.get_fee_pool_accounting();
    assert!(stats.total_collected_ug > 0);
    assert_eq!(bucket_sum(&stats), stats.total_collected_ug);
    assert!(stats.operations_50_ug >= stats.holders_20_ug);
    let _ = eco.fee_pool;
    let _ = eco.relayer;
}

#[test]
fn mint_rejects_zero_and_negative_amounts_without_touching_supply() {
    let env = Env::default();
    let eco = setup(&env);
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &-GRAM),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(eco.ctrl.get_supply_state().1, 0);
    assert_eq!(eco.ctrl.get_mint_rate_limit().minted_in_window_ug, 0);
}
