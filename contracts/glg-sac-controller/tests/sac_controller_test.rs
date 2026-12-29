use glg_sac_controller::{Error, GlgSacController, GlgSacControllerClient};
use reserve_governor::{ParcelState, ReserveGovernor, ReserveGovernorClient};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env,
};

fn h(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

#[test]
fn test_cross_contract_por_mint_delegated_card_jit_and_atomic_redemption() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_765_000_000); // day_bucket = 20428
    let day_bucket: u64 = 1_765_000_000 / 86_400;

    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let custodian = Address::generate(&env);
    let governor_signer = Address::generate(&env);
    let auditor = Address::generate(&env);
    let relayer = Address::generate(&env);
    let officer = Address::generate(&env);
    let card_settler = Address::generate(&env);
    let user = Address::generate(&env);
    let treasury = Address::generate(&env);
    let fee_pool = Address::generate(&env);

    // 1. Deploy Stellar Asset Contract (GLG Classic + SAC wrapper) with regulated asset flags
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = sac.address();
    let sac_admin = StellarAssetClient::new(&env, &sac_addr);
    let token = TokenClient::new(&env, &sac_addr);

    // 2. Deploy canonical Soroban ReserveGovernor & GlgSacController
    let gov_id = env.register(
        ReserveGovernor,
        (&admin, &operator, &custodian, &governor_signer, &auditor),
    );
    let gov_client = ReserveGovernorClient::new(&env, &gov_id);
    reserve_governor::seed_healthy_oracles(&env, &gov_id);

    let ctrl_id = env.register(GlgSacController, (&admin, &relayer, &officer, &sac_addr));
    let ctrl_client = GlgSacControllerClient::new(&env, &ctrl_id);

    // Handover SAC admin from classic issuer -> Soroban GlgSacController
    sac_admin.set_admin(&ctrl_id);
    gov_client.set_controller(&ctrl_id);
    ctrl_client.set_reserve_governor(&gov_id);
    ctrl_client.set_card_settler(&card_settler);
    ctrl_client.set_card_fee_config(&fee_pool, &22); // 0.22 %
    ctrl_client.set_redemption_fee_config(&fee_pool, &45); // 0.45 %

    // Authorize system accounts (self escrow, treasury, fee_pool, user)
    ctrl_client.authorize_system_accounts(&vec![
        &env,
        treasury.clone(),
        fee_pool.clone(),
        user.clone(),
    ]);

    // 3. Mint without locked gold in ReserveGovernor MUST fail (panics across contract boundary)
    let unbacked_mint = ctrl_client.try_mint(&user, &1_000_000);
    assert!(unbacked_mint.is_err());

    // 4. Register 1,000 g (999.9 ‰ -> 999.9 g pure = 999_900_000 ug) refined parcel in Soroban PoR
    let bar_rfid = h(&env, 7);
    let pure_ug = gov_client.register_scan(
        &operator,
        &bar_rfid,
        &h(&env, 11),
        &1_000_000_000,
        &9_999,
        &h(&env, 21),
        &h(&env, 31),
        &h(&env, 41),
    );
    assert_eq!(pure_ug, 999_900_000);
    gov_client.confirm_assignment(&custodian, &bar_rfid, &h(&env, 42));
    gov_client.lock_parcels(
        &governor_signer,
        &vec![&env, bar_rfid.clone()],
        &h(&env, 43),
    );

    // Reserve cross-chain bridge allocation of 100 g so Stellar max mintable is 899.9 g
    ctrl_client.set_cross_chain_allocation(&100_000_000);
    assert!(ctrl_client.try_mint(&user, &900_000_000).is_err());

    // Mint exact bar amount minus bridge partition? Wait: mint 999.9 g after releasing bridge partition or mint 800 g now
    // Raise the 1,000 g / 24h mint cap so this lifecycle can mint about 1,100 g.
    ctrl_client.set_daily_mint_cap(&2_000_000_000);
    ctrl_client.mint(&user, &800_000_000); // 800 GLG -> 8_000_000_000 stroops
    assert_eq!(token.balance(&user), 8_000_000_000);
    assert_eq!(ctrl_client.get_supply_state().1, 800_000_000);

    // Releasing cross-chain partition allows minting up to remaining 199.9 g
    ctrl_client.set_cross_chain_allocation(&0);
    ctrl_client.mint(&user, &199_900_000);
    assert_eq!(token.balance(&user), 9_999_000_000);

    // 5. Delegated Card JIT settlement via SAC approve -> transfer_from
    // Approve controller for 20 GLG (200_000_000 stroops)
    token.approve(&user, &ctrl_id, &200_000_000, &10_000);
    // Pay 10 g (10_000_000 ug) @ on-chain configured 22 bps -> fee = ceil(10_000_000 * 22 / 10_000) = 22_000 ug = 220_000 stroops
    ctrl_client.settle_card_jit_delegated(&user, &treasury, &10_000_000, &day_bucket, &h(&env, 50));
    assert_eq!(token.balance(&treasury), 100_000_000);
    assert_eq!(token.balance(&fee_pool), 220_000);

    // Next 6 g exceeds DEFAULT_DAILY_CARD_LIMIT_UG (15 g/day)
    let limit_err = ctrl_client.try_settle_card_jit_delegated(
        &user,
        &treasury,
        &6_000_000,
        &day_bucket,
        &h(&env, 51),
    );
    assert_eq!(limit_err, Err(Ok(Error::DailyCardLimitExceeded)));

    // 6. Test escrow_for_redemption + finalize_redemption_burn atomic unlock
    // Prepare user balance to hold full bar_rfid pure_ug (mint residual 10_022_000 ug back via treasury or use second parcel)
    let bar2 = h(&env, 8);
    gov_client.register_scan(
        &operator,
        &bar2,
        &h(&env, 12),
        &100_000_000, // 100 g @ 10000 ‰ = 100 g
        &10_000,
        &h(&env, 21),
        &h(&env, 32),
        &h(&env, 44),
    );
    gov_client.confirm_assignment(&custodian, &bar2, &h(&env, 45));
    gov_client.lock_parcels(&governor_signer, &vec![&env, bar2.clone()], &h(&env, 46));
    ctrl_client.mint(&user, &100_000_000); // +100 GLG

    // Burn non-escrowed bar1 portion using direct redeem_burn vs escrow bar2 cleanly:
    // First escrow bar2 (100 g = 100_000_000 ug) -> collects 0.45% fee = 450_000 ug = 4_500_000 stroops
    ctrl_client.escrow_for_redemption(&user, &100_000_000, &bar2);
    assert_eq!(ctrl_client.get_redemption_escrow(&user), 100_000_000);
    assert_eq!(ctrl_client.get_total_escrowed(), 100_000_000);
    assert_eq!(token.balance(&fee_pool), 220_000 + 4_500_000);

    // Finalize redemption burn atomically burns GLG and unlocks bar2 in ReserveGovernor
    ctrl_client.finalize_redemption_burn(&user, &100_000_000, &bar2);
    assert_eq!(ctrl_client.get_redemption_escrow(&user), 0);
    assert_eq!(ctrl_client.get_total_escrowed(), 0);
    assert_eq!(
        gov_client.get_parcel(&bar2).unwrap().state,
        ParcelState::InRedemption
    );
    assert_eq!(
        gov_client.get_reserve_summary().total_locked_pure_ug,
        999_900_000
    );
    assert_eq!(ctrl_client.get_supply_state().1, 999_900_000);
}

#[test]
fn test_escrow_cancel_clawback_and_handover() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let relayer = Address::generate(&env);
    let officer = Address::generate(&env);
    let user = Address::generate(&env);
    let new_sac_admin = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = sac.address();
    let sac_admin = StellarAssetClient::new(&env, &sac_addr);
    let token = TokenClient::new(&env, &sac_addr);

    let ctrl_id = env.register(GlgSacController, (&admin, &relayer, &officer, &sac_addr));
    let ctrl_client = GlgSacControllerClient::new(&env, &ctrl_id);
    sac_admin.set_admin(&ctrl_id);
    ctrl_client.authorize_system_accounts(&vec![&env, user.clone()]);
    ctrl_client.set_redemption_fee_config(&admin, &0);

    ctrl_client.sync_partition_allocation(&50_000_000, &h(&env, 1));
    ctrl_client.mint(&user, &50_000_000);

    ctrl_client.escrow_for_redemption(&user, &20_000_000, &h(&env, 2));
    // Direct redeem_burn cannot underflow below TotalEscrowedUg
    assert_eq!(
        ctrl_client.try_redeem_burn(&user, &40_000_000, &h(&env, 3)),
        Err(Ok(Error::InsufficientEscrow))
    );

    ctrl_client.cancel_redemption_escrow(&user, &20_000_000, &h(&env, 4));
    assert_eq!(token.balance(&user), 500_000_000);

    ctrl_client.clawback_and_burn(&user, &10_000_000, &h(&env, 5));
    assert_eq!(ctrl_client.get_supply_state().1, 40_000_000);

    ctrl_client.handover_sac_admin(&new_sac_admin);
    assert_eq!(sac_admin.admin(), new_sac_admin);
}

#[test]
fn test_ramp_p2p_merchant_exempt_and_fee_pool_conservation() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let relayer = Address::generate(&env);
    let officer = Address::generate(&env);
    let ramp_settler = Address::generate(&env);
    let treasury = Address::generate(&env);
    let buyer = Address::generate(&env);
    let peer = Address::generate(&env);
    let merchant = Address::generate(&env);
    let fee_pool = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RequiredFlag);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let sac_addr = sac.address();
    let sac_admin = StellarAssetClient::new(&env, &sac_addr);
    let token = TokenClient::new(&env, &sac_addr);

    let ctrl_id = env.register(GlgSacController, (&admin, &relayer, &officer, &sac_addr));
    let ctrl_client = GlgSacControllerClient::new(&env, &ctrl_id);
    sac_admin.set_admin(&ctrl_id);
    ctrl_client.authorize_system_accounts(&vec![
        &env,
        treasury.clone(),
        buyer.clone(),
        peer.clone(),
        merchant.clone(),
        fee_pool.clone(),
    ]);
    ctrl_client.set_ramp_config(&ramp_settler, &fee_pool, &50, &30);
    assert_eq!(ctrl_client.get_fee_schedule(), (50, 30, 22, 45));

    // Mint 100 GLG to ramp liquidity treasury
    ctrl_client.sync_partition_allocation(&100_000_000, &h(&env, 9));
    ctrl_client.mint(&treasury, &100_000_000);

    // 1. Ramp buy: 20 g (20_000_000 ug) -> 0.50 % = 100_000 ug = 1_000_000 stroops
    token.approve(&treasury, &ctrl_id, &300_000_000, &10_000);
    ctrl_client.settle_ramp_trade(&treasury, &buyer, &20_000_000, &h(&env, 10));
    assert_eq!(token.balance(&buyer), 200_000_000);
    assert_eq!(token.balance(&fee_pool), 1_000_000);

    // 2. Managed P2P transfer to regular peer: 10 g -> 0.30 % = 30_000 ug = 300_000 stroops
    ctrl_client.transfer_p2p_with_fee(&buyer, &peer, &10_000_000);
    assert_eq!(token.balance(&peer), 100_000_000);
    assert_eq!(token.balance(&fee_pool), 1_300_000);

    // 3. Whitelisted ally merchant transfer -> 0 % fee
    ctrl_client.set_merchant_exempt(&merchant, &true);
    ctrl_client.transfer_p2p_with_fee(&buyer, &merchant, &5_000_000);
    assert_eq!(token.balance(&merchant), 50_000_000);
    assert_eq!(token.balance(&fee_pool), 1_300_000);

    // 4. Verify 20/10/10/10/50 conservation over 130_000 ug total collected
    let acct = ctrl_client.get_fee_pool_accounting();
    assert_eq!(acct.total_collected_ug, 130_000);
    assert_eq!(acct.holders_20_ug, 26_000);
    assert_eq!(acct.velocity_10_ug, 13_000);
    assert_eq!(acct.producers_10_ug, 13_000);
    assert_eq!(acct.merchants_10_ug, 13_000);
    assert_eq!(acct.operations_50_ug, 65_000);
    assert_eq!(
        acct.holders_20_ug
            + acct.velocity_10_ug
            + acct.producers_10_ug
            + acct.merchants_10_ug
            + acct.operations_50_ug,
        acct.total_collected_ug
    );
}
