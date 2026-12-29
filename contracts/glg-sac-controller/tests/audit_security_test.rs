use glg_sac_controller::{
    Error, GlgSacController, GlgSacControllerClient, DEFAULT_CARD_FEE_BPS,
    DEFAULT_REDEMPTION_FEE_BPS, STROOPS_PER_MICROGRAM,
};
use reserve_governor::{ReserveGovernor, ReserveGovernorClient};
use soroban_sdk::{
    testutils::{
        storage::{Instance, Persistent, Temporary},
        Address as _, Events, IssuerFlags, Ledger, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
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

struct Ecosystem<'a> {
    _env: Env,
    ctrl_id: Address,
    ctrl: GlgSacControllerClient<'a>,
    _gov: ReserveGovernorClient<'a>,
    token: TokenClient<'a>,
    _admin: Address,
    _relayer: Address,
    _officer: Address,
    treasury: Address,
    fee_pool: Address,
    user: Address,
    peer: Address,
    merchant: Address,
}

fn setup_ecosystem<'a>(env: &'a Env) -> Ecosystem<'a> {
    env.mock_all_auths();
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
    let merchant = Address::generate(env);

    let stellar_asset = env.register_stellar_asset_contract_v2(admin.clone());
    stellar_asset.issuer().set_flag(IssuerFlags::RequiredFlag);
    stellar_asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    stellar_asset
        .issuer()
        .set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = stellar_asset.address();
    let sac_admin = StellarAssetClient::new(env, &sac_addr);

    let gov_id = env.register(
        ReserveGovernor,
        (&admin, &operator, &custodian, &gov_signer, &auditor),
    );
    let gov = ReserveGovernorClient::new(env, &gov_id);
    reserve_governor::seed_healthy_oracles(env, &gov_id);

    let ctrl_id = env.register(GlgSacController, (&admin, &relayer, &officer, &sac_addr));
    let ctrl = GlgSacControllerClient::new(env, &ctrl_id);

    sac_admin.set_admin(&ctrl_id);
    gov.set_controller(&ctrl_id);
    ctrl.set_reserve_governor(&gov_id);
    ctrl.set_ramp_config(&relayer, &fee_pool, &50, &30);
    ctrl.set_merchant_exempt(&merchant, &true);
    ctrl.authorize_system_accounts(&vec![
        env,
        treasury.clone(),
        fee_pool.clone(),
        user.clone(),
        peer.clone(),
        merchant.clone(),
    ]);

    // Back 100 kg = 100_000_000_000 ug refined gold in ReserveGovernor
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

    Ecosystem {
        _env: env.clone(),
        ctrl_id,
        ctrl,
        _gov: gov,
        token: TokenClient::new(env, &sac_addr),
        _admin: admin,
        _relayer: relayer,
        _officer: officer,
        treasury,
        fee_pool,
        user,
        peer,
        merchant,
    }
}

#[test]
fn test_security_redemption_default_fee_card_config_and_pause_guards() {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });
    let eco = setup_ecosystem(&env);

    // 1. Default schedule must report (50, 30, 22, 45) AND escrow_for_redemption MUST charge 45 bps
    // immediately without requiring a separate set_redemption_fee_config call
    assert_eq!(
        eco.ctrl.get_fee_schedule(),
        (50, 30, DEFAULT_CARD_FEE_BPS, DEFAULT_REDEMPTION_FEE_BPS)
    );

    eco.ctrl.mint(&eco.user, &200_000_000); // 200 g

    // Pay 10 g via direct card JIT: must enforce stored 22 bps -> 22_000 ug -> 220_000 stroops to configured fee_pool
    let day_bucket = env.ledger().timestamp() / 86_400;
    eco.ctrl.settle_card_payment_jit(
        &eco.user,
        &eco.treasury,
        &10_000_000,
        &day_bucket,
        &h(&env, 21),
    );
    assert_eq!(
        eco.token.balance(&eco.treasury),
        10_000_000 * STROOPS_PER_MICROGRAM
    );
    assert_eq!(
        eco.token.balance(&eco.fee_pool),
        22_000 * STROOPS_PER_MICROGRAM
    );

    // Self-transfer or controller/fee_pool target in card JIT must fail
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.user,
            &1_000_000,
            &day_bucket,
            &h(&env, 22)
        ),
        Err(Ok(Error::InvalidSelfTransfer))
    );
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.ctrl_id,
            &1_000_000,
            &day_bucket,
            &h(&env, 23)
        ),
        Err(Ok(Error::InvalidSelfTransfer))
    );
    // Stale day_bucket or zero tx_ref must fail
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.treasury,
            &1_000_000,
            &(day_bucket - 1),
            &h(&env, 24)
        ),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.treasury,
            &1_000_000,
            &day_bucket,
            &zero_h(&env)
        ),
        Err(Ok(Error::InvalidAmount))
    );

    // 2. Escrow 100 g for physical redemption BEFORE ever calling set_redemption_fee_config:
    // MUST charge DEFAULT_REDEMPTION_FEE_BPS = 45 bps -> 450_000 ug = 4_500_000 stroops!
    eco.ctrl
        .escrow_for_redemption(&eco.user, &100_000_000, &h(&env, 30));
    assert_eq!(
        eco.token.balance(&eco.fee_pool),
        (22_000 + 450_000) * STROOPS_PER_MICROGRAM
    );
    assert_eq!(eco.ctrl.get_total_escrowed(), 100_000_000);

    // 3. Emergency pause blocks ALL user & operational settlement entrypoints, EXCEPT clawback_and_burn
    eco.ctrl.set_paused(&true);
    assert_eq!(
        eco.ctrl.try_mint(&eco.user, &1_000_000),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_transfer_p2p_with_fee(&eco.user, &eco.peer, &1_000_000),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl.try_settle_card_payment_jit(
            &eco.user,
            &eco.treasury,
            &1_000_000,
            &day_bucket,
            &h(&env, 31)
        ),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_escrow_for_redemption(&eco.user, &1_000_000, &h(&env, 32)),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_redeem_burn(&eco.user, &1_000_000, &h(&env, 33)),
        Err(Ok(Error::Paused))
    );
    assert_eq!(
        eco.ctrl
            .try_settle_ramp_trade(&eco.treasury, &eco.peer, &1_000_000, &h(&env, 34)),
        Err(Ok(Error::Paused))
    );

    // Regulatory clawback MUST still operate even when protocol is paused
    eco.ctrl
        .clawback_and_burn(&eco.user, &10_000_000, &h(&env, 35));
    assert_eq!(eco.ctrl.get_supply_state().1, 190_000_000);

    // Unpause resumes normal flow
    eco.ctrl.set_paused(&false);
    // Cancel remaining escrow and verify user receives 100 g back
    eco.ctrl
        .cancel_redemption_escrow(&eco.user, &100_000_000, &h(&env, 36));
    assert_eq!(eco.ctrl.get_total_escrowed(), 0);
}

#[test]
fn test_micro_fee_bresenham_conservation_20_10_10_10_50() {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });
    let eco = setup_ecosystem(&env);
    eco.ctrl.mint(&eco.user, &100_000_000);

    // Execute 100 tiny P2P transfers of 100 ug each -> fee_bps = 30 bps -> ceil(100 * 30 / 10000) = 1 ug fee EACH!
    // Previously, 100 * 1 ug fees funneled 100% (100 ug) to operations_50_ug and 0 to holders/velocity/producers/merchants!
    for _ in 0..100 {
        eco.ctrl.transfer_p2p_with_fee(&eco.user, &eco.peer, &100);
        let acct = eco.ctrl.get_fee_pool_accounting();
        let sum = acct.holders_20_ug
            + acct.velocity_10_ug
            + acct.producers_10_ug
            + acct.merchants_10_ug
            + acct.operations_50_ug;
        assert_eq!(sum, acct.total_collected_ug);
    }

    let acct = eco.ctrl.get_fee_pool_accounting();
    assert_eq!(acct.total_collected_ug, 100);
    assert_eq!(acct.holders_20_ug, 20);
    assert_eq!(acct.velocity_10_ug, 10);
    assert_eq!(acct.producers_10_ug, 10);
    assert_eq!(acct.merchants_10_ug, 10);
    assert_eq!(acct.operations_50_ug, 50);

    // Bidirectional allied merchant exemption AND FeePool self-payout exemption
    let bal_pool_before = eco.token.balance(&eco.fee_pool);
    eco.ctrl
        .transfer_p2p_with_fee(&eco.user, &eco.merchant, &500_000);
    eco.ctrl
        .transfer_p2p_with_fee(&eco.merchant, &eco.peer, &200_000);
    eco.ctrl
        .transfer_p2p_with_fee(&eco.fee_pool, &eco.peer, &50);
    assert_eq!(
        eco.token.balance(&eco.fee_pool),
        bal_pool_before - 50 * STROOPS_PER_MICROGRAM
    );
}

#[test]
fn test_sac_controller_mock_auths_events_xdr_and_temporary_storage_ttl() {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
        li.sequence_number = 500;
    });
    let eco = setup_ecosystem(&env);
    eco.ctrl.mint(&eco.user, &100_000_000);

    let day_bucket = env.ledger().timestamp() / 86_400;
    let tx_ref = h(&env, 77);

    // Real scoped authorization check without mock_all_auths
    let non_owner = Address::generate(&env);
    let forged_auth = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &non_owner,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "transfer_p2p_with_fee",
                args: (&eco.user, &eco.peer, 1_000_000i128).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_transfer_p2p_with_fee(&eco.user, &eco.peer, &1_000_000);
    assert!(forged_auth.is_err());

    // Valid user card JIT call with CardFeeConfig updated to 15 bps by admin
    env.mock_all_auths();
    eco.ctrl.set_card_fee_config(&eco.fee_pool, &15);
    assert_eq!(eco.ctrl.get_fee_schedule().2, 15);
    eco.ctrl
        .settle_card_payment_jit(&eco.user, &eco.treasury, &10_000_000, &day_bucket, &tx_ref);

    // Verify CAP-0067 event emission XDR serialization immediately after settle_card_payment_jit
    let events = env.events().all().filter_by_contract(&eco.ctrl_id);
    assert!(!events.events().is_empty());
    let xdr_payload = events.events()[0].to_xdr(Limits::none()).unwrap();
    assert!(!xdr_payload.is_empty());
    assert_eq!(
        eco.token.balance(&eco.fee_pool),
        15_000 * STROOPS_PER_MICROGRAM
    );

    // Verify DailySpentUg resides in TEMPORARY storage (~48h TTL) and instance/merchant reside in instance/persistent TTL
    env.as_contract(&eco.ctrl_id, || {
        let spend_key = glg_sac_controller::DataKey::DailySpentUg(eco.user.clone(), day_bucket);
        let temp_ttl = env.storage().temporary().get_ttl(&spend_key);
        let inst_ttl = env.storage().instance().get_ttl();
        let merch_ttl =
            env.storage()
                .persistent()
                .get_ttl(&glg_sac_controller::DataKey::MerchantExempt(
                    eco.merchant.clone(),
                ));
        assert_eq!(temp_ttl, 2 * 17_280);
        assert!(inst_ttl >= 120 * 17_280);
        assert!(merch_ttl >= 120 * 17_280);
    });

    // Next day (+86400s) resets daily card spend bucket cleanly
    env.ledger().with_mut(|li| {
        li.timestamp += 86_400;
        li.sequence_number += 17_280;
    });
    let next_day = env.ledger().timestamp() / 86_400;
    eco.ctrl.settle_card_payment_jit(
        &eco.user,
        &eco.treasury,
        &15_000_000,
        &next_day,
        &h(&env, 78),
    );
    assert_eq!(
        eco.token.balance(&eco.treasury),
        25_000_000 * STROOPS_PER_MICROGRAM
    );
}

#[test]
fn test_property_solvency_and_mixed_micro_macro_fee_conservation() {
    let env = Env::default();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });
    let eco = setup_ecosystem(&env);

    // Mint 10,000 g across cycles of escrow, burn, cancel, ramp and mixed tiny P2P fees.
    // The default 1,000 g / 24h mint cap is raised so this conservation scenario can run.
    eco.ctrl.set_daily_mint_cap(&10_000_000_000);
    eco.ctrl.mint(&eco.user, &10_000_000_000);
    let mut expected_circulating: i128 = 10_000_000_000;
    let mut expected_escrow: i128 = 0;

    // 1. Mixed tiny + odd micro-fee amounts exercising every modulo-10 cursor transition
    let test_transfers = [
        1i128, 333, 667, 1_000, 1_337, 2_500, 9_999, 123_456, 5_000_000,
    ];
    let mut prev_acct = eco.ctrl.get_fee_pool_accounting();
    for amt in test_transfers {
        eco.ctrl.transfer_p2p_with_fee(&eco.user, &eco.peer, &amt);
        let next_acct = eco.ctrl.get_fee_pool_accounting();
        // Every individual bucket MUST be monotonically non-decreasing
        assert!(next_acct.holders_20_ug >= prev_acct.holders_20_ug);
        assert!(next_acct.velocity_10_ug >= prev_acct.velocity_10_ug);
        assert!(next_acct.producers_10_ug >= prev_acct.producers_10_ug);
        assert!(next_acct.merchants_10_ug >= prev_acct.merchants_10_ug);
        assert!(next_acct.operations_50_ug >= prev_acct.operations_50_ug);
        assert_eq!(
            next_acct.holders_20_ug
                + next_acct.velocity_10_ug
                + next_acct.producers_10_ug
                + next_acct.merchants_10_ug
                + next_acct.operations_50_ug,
            next_acct.total_collected_ug
        );
        prev_acct = next_acct;
    }

    // 2. Escrow / partial cancel / burn invariance check
    eco.ctrl
        .escrow_for_redemption(&eco.user, &500_000_000, &h(&env, 81));
    expected_escrow += 500_000_000;
    assert_eq!(eco.ctrl.get_total_escrowed(), expected_escrow);

    eco.ctrl
        .cancel_redemption_escrow(&eco.user, &200_000_000, &h(&env, 82));
    expected_escrow -= 200_000_000;
    assert_eq!(eco.ctrl.get_total_escrowed(), expected_escrow);

    eco.ctrl
        .redeem_burn(&eco.user, &1_000_000_000, &h(&env, 83));
    expected_circulating -= 1_000_000_000;
    let (_, circ, _) = eco.ctrl.get_supply_state();
    assert_eq!(circ, expected_circulating);
    assert!(circ >= eco.ctrl.get_total_escrowed());
    assert!(eco.gov_locked_ok());
}

trait GovCheck {
    fn gov_locked_ok(&self) -> bool;
}
impl<'a> GovCheck for Ecosystem<'a> {
    fn gov_locked_ok(&self) -> bool {
        let (_, circ, _) = self.ctrl.get_supply_state();
        self._gov.get_reserve_summary().total_locked_pure_ug >= circ
    }
}

#[test]
fn test_set_admin_requires_new_admin_auth_and_authorize_batch_limit() {
    let env = Env::default();
    let eco = setup_ecosystem(&env);

    let fake_new_admin = Address::generate(&env);
    let new_relayer = Address::generate(&env);
    let new_officer = Address::generate(&env);

    // 1. Transferring admin with ONLY current admin signature (without new_admin auth) MUST fail!
    let missing_new_admin_sig = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &eco._admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "set_admin",
                args: (&fake_new_admin,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_admin(&fake_new_admin);
    assert!(missing_new_admin_sig.is_err());

    // 2. Transferring admin with BOTH old admin AND new_admin co-signatures succeeds!
    let both_signed_ok = eco
        .ctrl
        .mock_auths(&[
            MockAuth {
                address: &eco._admin,
                invoke: &MockAuthInvoke {
                    contract: &eco.ctrl_id,
                    fn_name: "set_admin",
                    args: (&fake_new_admin,).into_val(&env),
                    sub_invokes: &[],
                },
            },
            MockAuth {
                address: &fake_new_admin,
                invoke: &MockAuthInvoke {
                    contract: &eco.ctrl_id,
                    fn_name: "set_admin",
                    args: (&fake_new_admin,).into_val(&env),
                    sub_invokes: &[],
                },
            },
        ])
        .try_set_admin(&fake_new_admin);
    assert!(both_signed_ok.is_ok());

    // 3. Rotating operational roles with new_admin succeeds with single admin auth
    let rotate_ops_ok = eco
        .ctrl
        .mock_auths(&[MockAuth {
            address: &fake_new_admin,
            invoke: &MockAuthInvoke {
                contract: &eco.ctrl_id,
                fn_name: "set_roles",
                args: (&new_relayer, &new_officer).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_roles(&new_relayer, &new_officer);
    assert!(rotate_ops_ok.is_ok());

    // 4. Batch authorize_system_accounts > 32 rejects with InvalidAmount
    env.mock_all_auths();
    let mut too_many = soroban_sdk::Vec::new(&env);
    for _ in 0..33 {
        too_many.push_back(Address::generate(&env));
    }
    let batch_err = eco.ctrl.try_authorize_system_accounts(&too_many);
    assert_eq!(batch_err, Err(Ok(Error::InvalidAmount)));
}

#[test]
fn test_signed_sub_underflow_blocked_on_escrow_and_settlement() {
    let env = Env::default();
    let eco = setup_ecosystem(&env);
    env.mock_all_auths();

    // Mint 100 g to user against locked reserves
    eco.ctrl.mint(&eco.user, &100_000_000);

    // User escrows 50 g in controller
    eco.ctrl
        .escrow_for_redemption(&eco.user, &50_000_000, &h(&env, 92));
    assert_eq!(eco.ctrl.get_redemption_escrow(&eco.user), 50_000_000);
    assert_eq!(eco.ctrl.get_total_escrowed(), 50_000_000);

    // Peer has 0 g escrowed: cancel_redemption_escrow and finalize_redemption_burn MUST reject
    // instead of underflowing signed i128 to negative and stealing user's escrowed GLG.
    assert_eq!(
        eco.ctrl
            .try_cancel_redemption_escrow(&eco.peer, &10_000_000, &h(&env, 93)),
        Err(Ok(Error::InsufficientEscrow))
    );
    assert_eq!(
        eco.ctrl
            .try_finalize_redemption_burn(&eco.peer, &10_000_000, &h(&env, 94)),
        Err(Ok(Error::InsufficientEscrow))
    );
    // Over-cancelling or over-burning user's own escrow must also fail cleanly
    assert_eq!(
        eco.ctrl
            .try_cancel_redemption_escrow(&eco.user, &50_000_001, &h(&env, 95)),
        Err(Ok(Error::InsufficientEscrow))
    );
    assert_eq!(
        eco.ctrl
            .try_finalize_redemption_burn(&eco.user, &50_000_001, &h(&env, 96)),
        Err(Ok(Error::InsufficientEscrow))
    );
    assert_eq!(eco.ctrl.get_redemption_escrow(&eco.user), 50_000_000);
    assert_eq!(eco.ctrl.get_redemption_escrow(&eco.peer), 0);
    assert_eq!(eco.ctrl.get_total_escrowed(), 50_000_000);

    // record_escrow_settlement with amount > circulating must return Underflow
    let escrow_addr = Address::generate(&env);
    eco.ctrl.set_redemption_escrow(&escrow_addr);
    assert_eq!(
        eco.ctrl.try_record_escrow_settlement(&100_000_001),
        Err(Ok(Error::Underflow))
    );
    assert_eq!(eco.ctrl.get_supply_state().1, 100_000_000);
}
