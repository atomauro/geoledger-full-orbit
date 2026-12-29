use glg_sac_controller::{
    Error, GlgSacController, GlgSacControllerClient, MintRateLimit, DEFAULT_MAX_DAILY_MINT_UG,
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
    treasury: Address,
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

    // 100 kg of locked pure gold so reserve capacity never binds before the mint cap.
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
        treasury,
        user,
        peer,
    }
}

#[test]
fn default_daily_cap_is_one_thousand_grams() {
    let env = Env::default();
    let eco = setup(&env);
    assert_eq!(
        eco.ctrl.get_mint_rate_limit(),
        MintRateLimit {
            max_daily_mint_ug: DEFAULT_MAX_DAILY_MINT_UG,
            minted_in_window_ug: 0,
            window_start_ts: T0,
            window_seconds: DEFAULT_MINT_WINDOW_SECS,
        }
    );
    assert_eq!(DEFAULT_MAX_DAILY_MINT_UG, 1_000 * GRAM);
}

#[test]
fn mint_within_daily_cap_succeeds_and_is_accounted() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.treasury, &(500 * GRAM));
    let limit = eco.ctrl.get_mint_rate_limit();
    assert_eq!(limit.minted_in_window_ug, 500 * GRAM);
    assert_eq!(
        limit.max_daily_mint_ug - limit.minted_in_window_ug,
        500 * GRAM
    );

    eco.ctrl.mint(&eco.treasury, &(500 * GRAM));
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().minted_in_window_ug,
        1_000 * GRAM
    );
}

#[test]
fn mint_exceeding_daily_cap_fails_without_changing_supply() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.treasury, &(500 * GRAM));
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &(500 * GRAM + 1)),
        Err(Ok(Error::DailyMintCapExceeded))
    );
    assert_eq!(eco.ctrl.get_supply_state().1, 500 * GRAM);
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().minted_in_window_ug,
        500 * GRAM
    );

    // A failed mint above does not consume allowance; filling the cap exactly still works.
    eco.ctrl.mint(&eco.treasury, &(500 * GRAM));
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &1),
        Err(Ok(Error::DailyMintCapExceeded))
    );
}

#[test]
fn window_resets_after_twenty_four_hours() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.treasury, &(1_000 * GRAM));
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &GRAM),
        Err(Ok(Error::DailyMintCapExceeded))
    );

    env.ledger().set_timestamp(T0 + 86_401);
    let limit = eco.ctrl.get_mint_rate_limit();
    assert_eq!(limit.minted_in_window_ug, 0);
    assert_eq!(limit.window_start_ts, T0 + 86_401);

    eco.ctrl.mint(&eco.treasury, &(1_000 * GRAM));
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().minted_in_window_ug,
        1_000 * GRAM
    );
}

#[test]
fn admin_can_configure_daily_cap_and_invalid_caps_are_rejected() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.set_daily_mint_cap(&(250 * GRAM));
    assert_eq!(eco.ctrl.get_mint_rate_limit().max_daily_mint_ug, 250 * GRAM);
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &(250 * GRAM + 1)),
        Err(Ok(Error::DailyMintCapExceeded))
    );
    assert_eq!(
        eco.ctrl.try_set_daily_mint_cap(&0),
        Err(Ok(Error::InvalidMintCap))
    );
    assert_eq!(
        eco.ctrl.try_set_daily_mint_cap(&-1),
        Err(Ok(Error::InvalidMintCap))
    );
}

#[test]
fn emergency_pause_blocks_mint_and_managed_transfer_but_not_sac_transfers() {
    let env = Env::default();
    let eco = setup(&env);
    eco.ctrl.mint(&eco.user, &(100 * GRAM));
    eco.ctrl
        .transfer_p2p_with_fee(&eco.user, &eco.peer, &(10 * GRAM));

    eco.ctrl.emergency_pause(&true);
    assert!(eco.ctrl.is_paused());
    assert_eq!(
        eco.ctrl.try_mint(&eco.treasury, &GRAM),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_transfer_p2p_with_fee(&eco.user, &eco.peer, &GRAM),
        Err(Ok(Error::Paused))
    );

    // Direct SAC transfer (as a DEX pool or liquidation would use) remains live.
    let before = eco.token.balance(&eco.peer);
    eco.token.transfer(&eco.user, &eco.peer, &(5 * GRAM * 10));
    assert_eq!(eco.token.balance(&eco.peer), before + 5 * GRAM * 10);

    eco.ctrl.emergency_pause(&false);
    assert!(!eco.ctrl.is_paused());
    eco.ctrl.mint(&eco.treasury, &GRAM);
    eco.ctrl.transfer_p2p_with_fee(&eco.user, &eco.peer, &GRAM);
}

#[test]
fn unauthorized_callers_cannot_pause_or_change_the_cap() {
    let env = Env::default();
    let eco = setup(&env);
    let stranger = Address::generate(&env);

    let pause = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &stranger,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "emergency_pause",
                args: (true,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_emergency_pause(&true);
    assert!(pause.is_err());

    let cap = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &stranger,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "set_daily_mint_cap",
                args: (GRAM,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_daily_mint_cap(&GRAM);
    assert!(cap.is_err());

    let no_auth_pause = eco.ctrl.mock_auths(&[]).try_emergency_pause(&true);
    assert!(no_auth_pause.is_err());

    env.mock_all_auths();
    assert!(!eco.ctrl.is_paused());
    assert_eq!(
        eco.ctrl.get_mint_rate_limit().max_daily_mint_ug,
        DEFAULT_MAX_DAILY_MINT_UG
    );

    let admin_pause = eco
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
    assert!(admin_pause.is_ok());
}
