#![no_std]
//! Soroban controller (SAC admin) for the regulated GLG asset on Stellar.
//! Alinea SEP-41, CAP-0058 (`__constructor`), CAP-0067 (`#[contractevent]`),
//! classic 7-decimal scale (`stroops`, 1 GLG = 10^7) versus 6-decimal EVM units (`ug`, 1 GLG = 10^6),
//! cross-contract verification against `ReserveGovernor` on Soroban, authorization of system accounts
//! (`AUTH_REQUIRED | AUTH_REVOCABLE | AUTH_CLAWBACK_ENABLED`), delegated JIT card settlement
//! (`15 g/day`), and custody plus atomic burn for physical redemption.
//!
//! Operational note: before or immediately after transferring `set_admin` to this contract,
//! the classic issuer account must be locked (`masterWeight = 0` and no additional signers)
//! with the flags `AUTH_REQUIRED | AUTH_REVOCABLE | AUTH_CLAWBACK_ENABLED` (or `AUTH_REVOCABLE |
//! AUTH_CLAWBACK_ENABLED` if open liquidity on the SDEX/AMM is enabled).

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, Vec,
};

pub const STROOPS_PER_MICROGRAM: i128 = 10; // 7 decimales Stellar SAC / 6 decimales EVM
pub const DEFAULT_DAILY_CARD_LIMIT_UG: i128 = 15_000_000; // 15 g/day (GLG card allowance)
pub const DEFAULT_RAMP_FEE_BPS: u32 = 50; // 0.50% buy/sell through ramp or anchor
pub const DEFAULT_TRANSFER_FEE_BPS: u32 = 30; // 0.30% managed transfer (0% for exempt merchants)
pub const DEFAULT_CARD_FEE_BPS: u32 = 22; // 0.22% JIT card settlement
pub const DEFAULT_REDEMPTION_FEE_BPS: u32 = 45; // 0.45% physical redemption
pub const MAX_ALLOCATION_CAP_UG: i128 = 1_000_000_000_000_000;
const TTL_THRESHOLD_LEDGERS: u32 = 120 * 17_280; // ~120 days
const TTL_EXTEND_TO_LEDGERS: u32 = 180 * 17_280; // ~180 days
const TEMP_DAY_TTL_THRESHOLD_LEDGERS: u32 = 17_280; // ~24 hours renewal threshold
const TEMP_DAY_TTL_LEDGERS: u32 = 2 * 17_280; // ~48 hours for daily buckets
pub const MAX_BATCH_ACCOUNTS: u32 = 32;
pub const DEFAULT_MAX_DAILY_MINT_UG: i128 = 1_000_000_000; // 1,000 g per 24h window
pub const DEFAULT_MINT_WINDOW_SECS: u64 = 86_400;

#[contractclient(name = "ReserveGovernorClient")]
pub trait ReserveGovernorInterface {
    fn assert_mint_capacity(env: Env, required_total_backed_ug: i128);
    fn unlock_for_redemption(
        env: Env,
        rfid_hash: BytesN<32>,
        redeemer: Address,
        resulting_total_backed_ug: i128,
    ) -> i128;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    ExceedsAuthorizedAllocation = 3,
    InvalidAmount = 4,
    Underflow = 5,
    Paused = 6,
    Overflow = 7,
    InsufficientEscrow = 8,
    DailyCardLimitExceeded = 9,
    InvalidFeeRate = 10,
    InvalidSelfTransfer = 11,
    CardSettlerNotConfigured = 12,
    RampSettlerNotConfigured = 13,
    UnauthorizedEscrow = 14,
    DailyMintCapExceeded = 15,
    InvalidMintCap = 16,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Default)]
pub struct FeePoolAccounting {
    pub total_collected_ug: i128,
    pub holders_20_ug: i128,
    pub velocity_10_ug: i128,
    pub producers_10_ug: i128,
    pub merchants_10_ug: i128,
    pub operations_50_ug: i128,
}

/// Fixed 24h window limiting how much GLG can be minted, bounding any single compromised upstream signer.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MintRateLimit {
    pub max_daily_mint_ug: i128,
    pub minted_in_window_ug: i128,
    pub window_start_ts: u64,
    pub window_seconds: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    GovernorRelayer,
    ComplianceOfficer,
    CardSettler,
    RampSettler,
    SacAddress,
    ReserveGovernor,
    Paused,
    DailyCardLimitUg,
    AuthorizedAllocationUg,      // Manual allocation or governance override
    CrossChainAllocatedUg,       // Allocation held outside Stellar (e.g. a satellite bridge)
    CirculatingStellarUg,        // Net supply minted on Stellar through the SAC
    TotalEscrowedUg,             // Total grams held in redemption escrow
    RedemptionFeePool,           // Destination account for physical redemption fees
    RedemptionFeeBps,            // Rate in bps (e.g. 45 = 0.45%, cap <= 300 bps)
    CardFeePool,                 // Destination account for JIT card payment fees
    CardFeeBps,                  // Rate in bps (e.g. 22 = 0.22%, cap <= 200 bps)
    RampFeePool,                 // Destination account for fiat/USDC ramp and managed transfer fees
    RampFeeBps,                  // Ramp buy/sell rate (e.g. 50 = 0.50%)
    TransferFeeBps,              // Managed P2P transfer rate (e.g. 30 = 0.30%)
    FeeAccounting,               // Verifiable 20/10/10/10/50 accounting
    MerchantExempt(Address),     // Persistent: partner merchants exempt from transfer fees (0%)
    DailySpentUg(Address, u64),  // Temporary: daily card spend in ug
    RedemptionEscrowUg(Address), // Persistent: grams reserved for physical redemption
    RedemptionEscrowContract,
    MintRateLimit,
}

#[contractevent]
pub struct PartitionSynced {
    #[topic]
    pub new_allocation_ug: i128,
    pub evm_proof_hash: BytesN<32>,
}

#[contractevent]
pub struct ReserveGovernorUpdated {
    #[topic]
    pub governor: Address,
}

#[contractevent]
pub struct CrossChainAllocationUpdated {
    pub allocated_ug: i128,
}

#[contractevent]
pub struct RedemptionFeeConfigUpdated {
    #[topic]
    pub fee_pool: Address,
    pub fee_bps: u32,
}

#[contractevent]
pub struct CardFeeConfigUpdated {
    #[topic]
    pub fee_pool: Address,
    pub fee_bps: u32,
}

#[contractevent]
pub struct StellarMinted {
    #[topic]
    pub to: Address,
    pub amount_ug: i128,
    pub stroops: i128,
}

#[contractevent]
pub struct StellarBurned {
    #[topic]
    pub from: Address,
    pub amount_ug: i128,
    pub redemption_ref: BytesN<32>,
}

#[contractevent]
pub struct StellarClawback {
    #[topic]
    pub from: Address,
    pub amount_ug: i128,
    pub reason_hash: BytesN<32>,
}

#[contractevent]
pub struct CardPaymentSettled {
    #[topic]
    pub user: Address,
    #[topic]
    pub day_bucket: u64,
    pub net_ug: i128,
    pub fee_ug: i128,
    pub tx_ref: BytesN<32>,
}

#[contractevent]
pub struct RedemptionEscrowed {
    #[topic]
    pub user: Address,
    pub amount_ug: i128,
    pub rfid_ref: BytesN<32>,
}

#[contractevent]
pub struct RedemptionEscrowCancelled {
    #[topic]
    pub user: Address,
    pub amount_ug: i128,
    pub reason_ref: BytesN<32>,
}

#[contractevent]
pub struct SacAdminHandedOver {
    #[topic]
    pub new_admin: Address,
}

#[contractevent]
pub struct PausedChanged {
    pub paused: bool,
}

#[contractevent]
pub struct RampTradeSettled {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub net_ug: i128,
    pub fee_ug: i128,
    pub tx_ref: BytesN<32>,
}

#[contractevent]
pub struct ManagedTransferSettled {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub net_ug: i128,
    pub fee_ug: i128,
    pub fee_exempt: bool,
}

#[contractevent]
pub struct MerchantExemptUpdated {
    #[topic]
    pub merchant: Address,
    pub exempt: bool,
}

#[contractevent]
pub struct RedemptionEscrowUpdated {
    #[topic]
    pub escrow: Address,
}

#[contractevent]
pub struct EscrowSettlementRecorded {
    pub amount_ug: i128,
    pub circulating_ug: i128,
}

#[contractevent]
pub struct RolesRotated {
    #[topic]
    pub admin: Address,
    pub relayer: Address,
    pub officer: Address,
}

#[contractevent]
pub struct DailyMintCapUpdated {
    pub max_daily_mint_ug: i128,
}

#[contract]
pub struct GlgSacController;

#[contractimpl]
impl GlgSacController {
    /// Atomic CAP-0058 constructor executed at deployment.
    pub fn __constructor(
        env: Env,
        admin: Address,
        governor_relayer: Address,
        compliance_officer: Address,
        sac_address: Address,
    ) {
        Self::init_internal(
            &env,
            admin,
            governor_relayer,
            compliance_officer,
            sac_address,
        );
    }

    /// Binds the Soroban ReserveGovernor as the canonical Proof-of-Reserves source.
    pub fn set_reserve_governor(env: Env, governor: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::ReserveGovernor, &governor);
        Self::extend_instance_ttl(&env);
        ReserveGovernorUpdated { governor }.publish(&env);
        Ok(())
    }

    /// Configures the JIT card authorizer for delegated payments via `approve`/`transfer_from`.
    pub fn set_card_settler(env: Env, settler: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::CardSettler, &settler);
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Configures the optional physical redemption fee (e.g. 45 bps = 0.45%) and its destination pool.
    pub fn set_redemption_fee_config(
        env: Env,
        fee_pool: Address,
        fee_bps: u32,
    ) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        if fee_bps > 300 {
            return Err(Error::InvalidFeeRate);
        }
        env.storage()
            .instance()
            .set(&DataKey::RedemptionFeePool, &fee_pool);
        env.storage()
            .instance()
            .set(&DataKey::RedemptionFeeBps, &fee_bps);
        Self::extend_instance_ttl(&env);
        RedemptionFeeConfigUpdated { fee_pool, fee_bps }.publish(&env);
        Ok(())
    }

    /// Configures the JIT card fee (e.g. 22 bps = 0.22%) and its destination pool.
    pub fn set_card_fee_config(env: Env, fee_pool: Address, fee_bps: u32) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        if fee_bps > 200 {
            return Err(Error::InvalidFeeRate);
        }
        env.storage()
            .instance()
            .set(&DataKey::CardFeePool, &fee_pool);
        env.storage().instance().set(&DataKey::CardFeeBps, &fee_bps);
        Self::extend_instance_ttl(&env);
        CardFeeConfigUpdated { fee_pool, fee_bps }.publish(&env);
        Ok(())
    }

    /// Configures fiat/anchor ramp (50 bps = 0.50%), managed transfers (30 bps = 0.30%), and the fee pool.
    pub fn set_ramp_config(
        env: Env,
        settler: Address,
        fee_pool: Address,
        ramp_fee_bps: u32,
        transfer_fee_bps: u32,
    ) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        if ramp_fee_bps > 200 || transfer_fee_bps > 200 {
            return Err(Error::InvalidFeeRate);
        }
        env.storage()
            .instance()
            .set(&DataKey::RampSettler, &settler);
        env.storage()
            .instance()
            .set(&DataKey::RampFeePool, &fee_pool);
        env.storage()
            .instance()
            .set(&DataKey::RampFeeBps, &ramp_fee_bps);
        env.storage()
            .instance()
            .set(&DataKey::TransferFeeBps, &transfer_fee_bps);
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Adds or removes a partner merchant exempt from transfer fees (0%).
    pub fn set_merchant_exempt(env: Env, merchant: Address, exempt: bool) -> Result<(), Error> {
        let officer = Self::require_officer(&env)?;
        officer.require_auth();
        let key = DataKey::MerchantExempt(merchant.clone());
        env.storage().persistent().set(&key, &exempt);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        Self::extend_instance_ttl(&env);
        MerchantExemptUpdated { merchant, exempt }.publish(&env);
        Ok(())
    }

    pub fn set_paused(env: Env, paused: bool) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::extend_instance_ttl(&env);
        PausedChanged { paused }.publish(&env);
        Ok(())
    }

    /// Sets the maximum GLG (micrograms) mintable within each 24h window.
    pub fn set_daily_mint_cap(env: Env, new_cap_ug: i128) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        if new_cap_ug <= 0 || new_cap_ug > MAX_ALLOCATION_CAP_UG {
            return Err(Error::InvalidMintCap);
        }
        let mut limit = Self::load_mint_rate_limit(&env);
        limit.max_daily_mint_ug = new_cap_ug;
        env.storage()
            .instance()
            .set(&DataKey::MintRateLimit, &limit);
        Self::extend_instance_ttl(&env);
        DailyMintCapUpdated {
            max_daily_mint_ug: new_cap_ug,
        }
        .publish(&env);
        Ok(())
    }

    /// Current mint window; an elapsed window is reported as reset without writing state.
    pub fn get_mint_rate_limit(env: Env) -> MintRateLimit {
        let mut limit = Self::load_mint_rate_limit(&env);
        let now = env.ledger().timestamp();
        if now >= limit.window_start_ts.saturating_add(limit.window_seconds) {
            limit.minted_in_window_ug = 0;
            limit.window_start_ts = now;
        }
        limit
    }

    /// Emergency stop for issuance and managed transfers. Direct SAC transfers stay live.
    pub fn emergency_pause(env: Env, paused: bool) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::extend_instance_ttl(&env);
        PausedChanged { paused }.publish(&env);
        Ok(())
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    pub fn set_daily_card_limit(env: Env, limit_ug: i128) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        if limit_ug <= 0 || limit_ug > 100_000_000_000 {
            return Err(Error::InvalidAmount);
        }
        env.storage()
            .instance()
            .set(&DataKey::DailyCardLimitUg, &limit_ug);
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Records or adjusts reserves allocated to secondary rails to prevent double counting.
    pub fn set_cross_chain_allocation(env: Env, allocated_ug: i128) -> Result<(), Error> {
        if !(0..=MAX_ALLOCATION_CAP_UG).contains(&allocated_ug) {
            return Err(Error::ExceedsAuthorizedAllocation);
        }
        let relayer = Self::require_relayer(&env)?;
        relayer.require_auth();

        let circulating = Self::circulating_ug(&env);
        let total_backed = circulating
            .checked_add(allocated_ug)
            .ok_or(Error::Overflow)?;
        if let Some(gov) = Self::get_reserve_governor(&env) {
            ReserveGovernorClient::new(&env, &gov).assert_mint_capacity(&total_backed);
        }

        env.storage()
            .instance()
            .set(&DataKey::CrossChainAllocatedUg, &allocated_ug);
        Self::extend_instance_ttl(&env);
        CrossChainAllocationUpdated { allocated_ug }.publish(&env);
        Ok(())
    }

    /// Updates the partition ceiling authorized by the governor or reserve relayer.
    pub fn sync_partition_allocation(
        env: Env,
        new_allocation_ug: i128,
        evm_proof_hash: BytesN<32>,
    ) -> Result<(), Error> {
        if Self::is_zero_bytes(&env, &evm_proof_hash) {
            return Err(Error::InvalidAmount);
        }
        let relayer = Self::require_relayer(&env)?;
        relayer.require_auth();

        let circulating = Self::circulating_ug(&env);
        if new_allocation_ug < 0
            || new_allocation_ug < circulating
            || new_allocation_ug > MAX_ALLOCATION_CAP_UG
        {
            return Err(Error::ExceedsAuthorizedAllocation);
        }

        env.storage()
            .instance()
            .set(&DataKey::AuthorizedAllocationUg, &new_allocation_ug);
        Self::extend_instance_ttl(&env);
        PartitionSynced {
            new_allocation_ug,
            evm_proof_hash,
        }
        .publish(&env);
        Ok(())
    }

    /// Authorizes the controller contract itself (escrow) and system treasuries/pools on the SAC.
    pub fn authorize_system_accounts(env: Env, accounts: Vec<Address>) -> Result<(), Error> {
        let officer = Self::require_officer(&env)?;
        officer.require_auth();
        if accounts.len() > MAX_BATCH_ACCOUNTS {
            return Err(Error::InvalidAmount);
        }

        let sac_addr = Self::require_sac_address(&env)?;
        let sac = StellarAssetClient::new(&env, &sac_addr);
        sac.set_authorized(&env.current_contract_address(), &true);
        for acct in accounts.iter() {
            sac.set_authorized(&acct, &true);
        }
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Authorizes or freezes an account on the SAC after KYC/AML validation.
    pub fn set_authorized(env: Env, account: Address, authorize: bool) -> Result<(), Error> {
        let officer = Self::require_officer(&env)?;
        officer.require_auth();

        let sac_addr = Self::require_sac_address(&env)?;
        let sac = StellarAssetClient::new(&env, &sac_addr);
        sac.set_authorized(&account, &authorize);
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Mints GLG on Stellar (6 -> 7 decimals) after checking physical backing in ReserveGovernor or the partition.
    pub fn mint(env: Env, to: Address, amount_ug: i128) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        let stroops = Self::ug_to_stroops(amount_ug)?;
        let relayer = Self::require_relayer(&env)?;
        relayer.require_auth();

        let circulating = Self::circulating_ug(&env);
        let next_circulating = circulating.checked_add(amount_ug).ok_or(Error::Overflow)?;
        if next_circulating > MAX_ALLOCATION_CAP_UG {
            return Err(Error::ExceedsAuthorizedAllocation);
        }

        let gov_opt = Self::get_reserve_governor(&env);
        let has_manual_alloc: bool = env
            .storage()
            .instance()
            .has(&DataKey::AuthorizedAllocationUg);

        if let Some(gov) = gov_opt {
            let cross_chain = Self::cross_chain_ug(&env);
            let total_backed = next_circulating
                .checked_add(cross_chain)
                .ok_or(Error::Overflow)?;
            ReserveGovernorClient::new(&env, &gov).assert_mint_capacity(&total_backed);
            if has_manual_alloc {
                let allocated = Self::authorized_allocation_ug(&env);
                if allocated > 0 && next_circulating > allocated {
                    return Err(Error::ExceedsAuthorizedAllocation);
                }
            }
        } else {
            let allocated = Self::authorized_allocation_ug(&env);
            if next_circulating > allocated {
                return Err(Error::ExceedsAuthorizedAllocation);
            }
        }

        Self::consume_mint_allowance(&env, amount_ug)?;

        let sac_addr = Self::require_sac_address(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &next_circulating);
        Self::extend_instance_ttl(&env);

        let sac = StellarAssetClient::new(&env, &sac_addr);
        sac.mint(&to, &stroops);

        StellarMinted {
            to,
            amount_ug,
            stroops,
        }
        .publish(&env);
        Ok(())
    }

    /// Direct just-in-time (JIT) settlement signed by the holder, honoring the on-chain fee (22 bps) and daily limit.
    pub fn settle_card_payment_jit(
        env: Env,
        user: Address,
        liquidity_treasury: Address,
        net_ug: i128,
        day_bucket: u64,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        user.require_auth();
        let (sac_addr, fee_pool, net_stroops, fee_ug, fee_stroops) = Self::prepare_card_settlement(
            &env,
            &user,
            &liquidity_treasury,
            net_ug,
            day_bucket,
            &tx_ref,
        )?;

        let token = TokenClient::new(&env, &sac_addr);
        token.transfer(&user, &liquidity_treasury, &net_stroops);
        if fee_stroops > 0 {
            token.transfer(&user, &fee_pool, &fee_stroops);
            Self::record_fee_accounting(&env, fee_ug)?;
        }

        CardPaymentSettled {
            user,
            day_bucket,
            net_ug,
            fee_ug,
            tx_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// JIT settlement delegated by the card processor against an allowance (`approve`), using the configured fee and pool.
    pub fn settle_card_jit_delegated(
        env: Env,
        user: Address,
        liquidity_treasury: Address,
        net_ug: i128,
        day_bucket: u64,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        let settler: Address = env
            .storage()
            .instance()
            .get(&DataKey::CardSettler)
            .ok_or(Error::CardSettlerNotConfigured)?;
        settler.require_auth();

        let (sac_addr, fee_pool, net_stroops, fee_ug, fee_stroops) = Self::prepare_card_settlement(
            &env,
            &user,
            &liquidity_treasury,
            net_ug,
            day_bucket,
            &tx_ref,
        )?;

        let spender = env.current_contract_address();
        let token = TokenClient::new(&env, &sac_addr);
        token.transfer_from(&spender, &user, &liquidity_treasury, &net_stroops);
        if fee_stroops > 0 {
            token.transfer_from(&spender, &user, &fee_pool, &fee_stroops);
            Self::record_fee_accounting(&env, fee_ug)?;
        }

        CardPaymentSettled {
            user,
            day_bucket,
            net_ug,
            fee_ug,
            tx_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Moves GLG into controller custody before physical RFID dispatch.
    pub fn escrow_for_redemption(
        env: Env,
        user: Address,
        amount_ug: i128,
        rfid_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        if Self::is_zero_bytes(&env, &rfid_ref) {
            return Err(Error::InvalidAmount);
        }
        user.require_auth();
        let stroops = Self::ug_to_stroops(amount_ug)?;

        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::RedemptionFeeBps)
            .unwrap_or(DEFAULT_REDEMPTION_FEE_BPS);
        let fee_ug = Self::compute_fee_ceil(amount_ug, fee_bps)?;
        let fee_stroops = if fee_ug > 0 {
            Self::ug_to_stroops(fee_ug)?
        } else {
            0
        };

        let redemption_pool = if fee_stroops > 0 {
            let pool = Self::resolve_redemption_fee_pool(&env)?;
            if pool == user || user == env.current_contract_address() {
                return Err(Error::InvalidSelfTransfer);
            }
            Some(pool)
        } else {
            None
        };

        let escrow_key = DataKey::RedemptionEscrowUg(user.clone());
        let current_escrow: i128 = env.storage().persistent().get(&escrow_key).unwrap_or(0);
        let next_escrow = current_escrow
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;
        let total_escrowed = Self::total_escrowed_ug(&env);
        let next_total_escrowed = total_escrowed
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;

        let sac_addr = Self::require_sac_address(&env)?;

        env.storage().persistent().set(&escrow_key, &next_escrow);
        env.storage()
            .instance()
            .set(&DataKey::TotalEscrowedUg, &next_total_escrowed);
        env.storage().persistent().extend_ttl(
            &escrow_key,
            TTL_THRESHOLD_LEDGERS,
            TTL_EXTEND_TO_LEDGERS,
        );
        Self::extend_instance_ttl(&env);

        let token = TokenClient::new(&env, &sac_addr);
        if let Some(pool) = redemption_pool {
            token.transfer(&user, &pool, &fee_stroops);
            Self::record_fee_accounting(&env, fee_ug)?;
        }
        token.transfer(&user, env.current_contract_address(), &stroops);

        RedemptionEscrowed {
            user,
            amount_ug,
            rfid_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Permanently burns escrowed grams after the physical parcel is released.
    pub fn finalize_redemption_burn(
        env: Env,
        user: Address,
        amount_ug: i128,
        rfid_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        if Self::is_zero_bytes(&env, &rfid_ref) {
            return Err(Error::InvalidAmount);
        }
        let stroops = Self::ug_to_stroops(amount_ug)?;
        let relayer = Self::require_relayer(&env)?;
        relayer.require_auth();

        let escrow_key = DataKey::RedemptionEscrowUg(user.clone());
        let current_escrow: i128 = env.storage().persistent().get(&escrow_key).unwrap_or(0);
        if current_escrow < amount_ug {
            return Err(Error::InsufficientEscrow);
        }
        let next_escrow = current_escrow
            .checked_sub(amount_ug)
            .ok_or(Error::InsufficientEscrow)?;

        let total_escrowed = Self::total_escrowed_ug(&env);
        if total_escrowed < amount_ug {
            return Err(Error::Underflow);
        }
        let next_total_escrowed = total_escrowed
            .checked_sub(amount_ug)
            .ok_or(Error::Underflow)?;

        let circulating = Self::circulating_ug(&env);
        if circulating < amount_ug {
            return Err(Error::Underflow);
        }
        let next_circulating = circulating.checked_sub(amount_ug).ok_or(Error::Underflow)?;
        let sac_addr = Self::require_sac_address(&env)?;

        if next_escrow == 0 {
            env.storage().persistent().remove(&escrow_key);
        } else {
            env.storage().persistent().set(&escrow_key, &next_escrow);
            env.storage().persistent().extend_ttl(
                &escrow_key,
                TTL_THRESHOLD_LEDGERS,
                TTL_EXTEND_TO_LEDGERS,
            );
        }
        env.storage()
            .instance()
            .set(&DataKey::TotalEscrowedUg, &next_total_escrowed);
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &next_circulating);
        Self::extend_instance_ttl(&env);

        let token = TokenClient::new(&env, &sac_addr);
        token.burn(&env.current_contract_address(), &stroops);

        if let Some(gov) = Self::get_reserve_governor(&env) {
            let total_backed = next_circulating
                .checked_add(Self::cross_chain_ug(&env))
                .ok_or(Error::Overflow)?;
            ReserveGovernorClient::new(&env, &gov).unlock_for_redemption(
                &rfid_ref,
                &user,
                &total_backed,
            );
        }

        StellarBurned {
            from: user,
            amount_ug,
            redemption_ref: rfid_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Cancels a physical redemption escrow (failed delivery or holder withdrawal) and returns the GLG.
    pub fn cancel_redemption_escrow(
        env: Env,
        user: Address,
        amount_ug: i128,
        reason_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        let officer = Self::require_officer(&env)?;
        officer.require_auth();

        let stroops = Self::ug_to_stroops(amount_ug)?;
        let escrow_key = DataKey::RedemptionEscrowUg(user.clone());
        let current_escrow: i128 = env.storage().persistent().get(&escrow_key).unwrap_or(0);
        if current_escrow < amount_ug {
            return Err(Error::InsufficientEscrow);
        }
        let next_escrow = current_escrow
            .checked_sub(amount_ug)
            .ok_or(Error::InsufficientEscrow)?;
        let total_escrowed = Self::total_escrowed_ug(&env);
        if total_escrowed < amount_ug {
            return Err(Error::Underflow);
        }
        let next_total_escrowed = total_escrowed
            .checked_sub(amount_ug)
            .ok_or(Error::Underflow)?;
        let sac_addr = Self::require_sac_address(&env)?;

        if next_escrow == 0 {
            env.storage().persistent().remove(&escrow_key);
        } else {
            env.storage().persistent().set(&escrow_key, &next_escrow);
            env.storage().persistent().extend_ttl(
                &escrow_key,
                TTL_THRESHOLD_LEDGERS,
                TTL_EXTEND_TO_LEDGERS,
            );
        }
        env.storage()
            .instance()
            .set(&DataKey::TotalEscrowedUg, &next_total_escrowed);
        Self::extend_instance_ttl(&env);

        let token = TokenClient::new(&env, &sac_addr);
        token.transfer(&env.current_contract_address(), &user, &stroops);

        RedemptionEscrowCancelled {
            user,
            amount_ug,
            reason_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Direct burn by the holder (SEP-41 burn) with explicit re-authorization at the boundary.
    pub fn redeem_burn(
        env: Env,
        from: Address,
        amount_ug: i128,
        redemption_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        if Self::is_zero_bytes(&env, &redemption_ref) {
            return Err(Error::InvalidAmount);
        }
        if from == env.current_contract_address() {
            return Err(Error::InvalidSelfTransfer);
        }
        let stroops = Self::ug_to_stroops(amount_ug)?;
        from.require_auth();

        let circulating = Self::circulating_ug(&env);
        if circulating < amount_ug {
            return Err(Error::Underflow);
        }
        let next_circulating = circulating.checked_sub(amount_ug).ok_or(Error::Underflow)?;
        let total_escrowed = Self::total_escrowed_ug(&env);
        if next_circulating < total_escrowed {
            return Err(Error::InsufficientEscrow);
        }

        let sac_addr = Self::require_sac_address(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &next_circulating);
        Self::extend_instance_ttl(&env);

        let token = TokenClient::new(&env, &sac_addr);
        token.burn(&from, &stroops);

        StellarBurned {
            from,
            amount_ug,
            redemption_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Regulated recovery or burn under a legal order (`AUTH_CLAWBACK_ENABLED`).
    pub fn clawback_and_burn(
        env: Env,
        from: Address,
        amount_ug: i128,
        reason_hash: BytesN<32>,
    ) -> Result<(), Error> {
        if Self::is_zero_bytes(&env, &reason_hash) {
            return Err(Error::InvalidAmount);
        }
        if from == env.current_contract_address() {
            return Err(Error::InvalidSelfTransfer);
        }
        let stroops = Self::ug_to_stroops(amount_ug)?;
        let officer = Self::require_officer(&env)?;
        officer.require_auth();

        let circulating = Self::circulating_ug(&env);
        if circulating < amount_ug {
            return Err(Error::Underflow);
        }
        let next_circulating = circulating.checked_sub(amount_ug).ok_or(Error::Underflow)?;
        let total_escrowed = Self::total_escrowed_ug(&env);
        if next_circulating < total_escrowed {
            return Err(Error::InsufficientEscrow);
        }

        let sac_addr = Self::require_sac_address(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &next_circulating);
        Self::extend_instance_ttl(&env);

        let sac = StellarAssetClient::new(&env, &sac_addr);
        sac.clawback(&from, &stroops);

        StellarClawback {
            from,
            amount_ug,
            reason_hash,
        }
        .publish(&env);
        Ok(())
    }

    /// Buy/sell against a SEP-24/38 anchor or bank ramp (0.50% by default, routed to the 20/10/10/10/50 pool).
    pub fn settle_ramp_trade(
        env: Env,
        from: Address,
        to: Address,
        net_ug: i128,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        if Self::is_zero_bytes(&env, &tx_ref) {
            return Err(Error::InvalidAmount);
        }
        let controller = env.current_contract_address();
        if from == to || from == controller || to == controller {
            return Err(Error::InvalidSelfTransfer);
        }
        let settler: Address = env
            .storage()
            .instance()
            .get(&DataKey::RampSettler)
            .ok_or(Error::RampSettlerNotConfigured)?;
        settler.require_auth();

        let fee_pool = Self::resolve_fee_pool(&env)?;
        if from == fee_pool || to == fee_pool {
            return Err(Error::InvalidSelfTransfer);
        }

        let ramp_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::RampFeeBps)
            .unwrap_or(DEFAULT_RAMP_FEE_BPS);
        let net_stroops = Self::ug_to_stroops(net_ug)?;
        let fee_ug = Self::compute_fee_ceil(net_ug, ramp_bps)?;
        let fee_stroops = if fee_ug > 0 {
            Self::ug_to_stroops(fee_ug)?
        } else {
            0
        };

        let sac_addr = Self::require_sac_address(&env)?;
        let spender = env.current_contract_address();
        let sac_token = TokenClient::new(&env, &sac_addr);
        sac_token.transfer_from(&spender, &from, &to, &net_stroops);
        if fee_stroops > 0 {
            sac_token.transfer_from(&spender, &from, &fee_pool, &fee_stroops);
            Self::record_fee_accounting(&env, fee_ug)?;
        }

        Self::extend_instance_ttl(&env);
        RampTradeSettled {
            from,
            to,
            net_ug,
            fee_ug,
            tx_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Managed transfer between KYC participants (0.30% standard, 0% for exempt merchants or pools).
    pub fn transfer_p2p_with_fee(
        env: Env,
        from: Address,
        to: Address,
        net_ug: i128,
    ) -> Result<(), Error> {
        Self::require_not_paused(&env)?;
        let controller = env.current_contract_address();
        if from == to || from == controller || to == controller {
            return Err(Error::InvalidSelfTransfer);
        }
        from.require_auth();

        let from_exempt = Self::is_merchant_exempt(&env, &from);
        let to_exempt = Self::is_merchant_exempt(&env, &to);
        let pool_exempt =
            Self::is_configured_fee_pool(&env, &from) || Self::is_configured_fee_pool(&env, &to);
        let is_exempt = from_exempt || to_exempt || pool_exempt;

        let transfer_bps: u32 = if is_exempt {
            0
        } else {
            env.storage()
                .instance()
                .get(&DataKey::TransferFeeBps)
                .unwrap_or(DEFAULT_TRANSFER_FEE_BPS)
        };

        let net_stroops = Self::ug_to_stroops(net_ug)?;
        let fee_ug = Self::compute_fee_ceil(net_ug, transfer_bps)?;
        let fee_stroops = if fee_ug > 0 {
            Self::ug_to_stroops(fee_ug)?
        } else {
            0
        };

        let fee_pool_opt = if fee_stroops > 0 {
            let fp = Self::resolve_fee_pool(&env)?;
            if fp == from {
                return Err(Error::InvalidSelfTransfer);
            }
            Some(fp)
        } else {
            None
        };

        let sac_addr = Self::require_sac_address(&env)?;
        let sac_token = TokenClient::new(&env, &sac_addr);
        sac_token.transfer(&from, &to, &net_stroops);
        if let Some(fee_pool) = fee_pool_opt {
            sac_token.transfer(&from, &fee_pool, &fee_stroops);
            Self::record_fee_accounting(&env, fee_ug)?;
        }

        Self::extend_instance_ttl(&env);
        ManagedTransferSettled {
            from,
            to,
            net_ug,
            fee_ug,
            fee_exempt: is_exempt,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_fee_schedule(env: Env) -> (u32, u32, u32, u32) {
        let ramp = env
            .storage()
            .instance()
            .get(&DataKey::RampFeeBps)
            .unwrap_or(DEFAULT_RAMP_FEE_BPS);
        let transfer = env
            .storage()
            .instance()
            .get(&DataKey::TransferFeeBps)
            .unwrap_or(DEFAULT_TRANSFER_FEE_BPS);
        let card = env
            .storage()
            .instance()
            .get(&DataKey::CardFeeBps)
            .unwrap_or(DEFAULT_CARD_FEE_BPS);
        let redemption = env
            .storage()
            .instance()
            .get(&DataKey::RedemptionFeeBps)
            .unwrap_or(DEFAULT_REDEMPTION_FEE_BPS);
        (ramp, transfer, card, redemption)
    }

    pub fn get_fee_pool_accounting(env: Env) -> FeePoolAccounting {
        env.storage()
            .instance()
            .get(&DataKey::FeeAccounting)
            .unwrap_or_default()
    }

    /// Transfers SAC administrative control for migrations or multisig governance.
    pub fn handover_sac_admin(env: Env, new_sac_admin: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();

        let sac_addr = Self::require_sac_address(&env)?;
        let sac = StellarAssetClient::new(&env, &sac_addr);
        sac.set_admin(&new_sac_admin);
        Self::extend_instance_ttl(&env);

        SacAdminHandedOver {
            new_admin: new_sac_admin,
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_supply_state(env: Env) -> (i128, i128, bool) {
        let allocated = Self::authorized_allocation_ug(&env);
        let circulating = Self::circulating_ug(&env);
        let paused: bool = env
            .storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false);
        (allocated, circulating, paused)
    }

    pub fn get_redemption_escrow(env: Env, user: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::RedemptionEscrowUg(user))
            .unwrap_or(0)
    }

    pub fn get_total_escrowed(env: Env) -> i128 {
        Self::total_escrowed_ug(&env)
    }

    pub fn get_cross_chain_allocated(env: Env) -> i128 {
        Self::cross_chain_ug(&env)
    }

    /// Registers the RedemptionEscrow contract allowed to report settled burns.
    pub fn set_redemption_escrow(env: Env, escrow: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::RedemptionEscrowContract, &escrow);
        Self::extend_instance_ttl(&env);
        RedemptionEscrowUpdated { escrow }.publish(&env);
        Ok(())
    }

    pub fn get_redemption_escrow_contract(env: Env) -> Option<Address> {
        env.storage()
            .instance()
            .get(&DataKey::RedemptionEscrowContract)
    }

    /// Records GLG burned by the RedemptionEscrow after fulfillment so circulating supply stays exact.
    pub fn record_escrow_settlement(env: Env, amount_ug: i128) -> Result<i128, Error> {
        if amount_ug <= 0 {
            return Err(Error::InvalidAmount);
        }
        let escrow: Address = env
            .storage()
            .instance()
            .get(&DataKey::RedemptionEscrowContract)
            .ok_or(Error::UnauthorizedEscrow)?;
        escrow.require_auth();

        let circulating = Self::circulating_ug(&env);
        if circulating < amount_ug {
            return Err(Error::Underflow);
        }
        let next_circulating = circulating.checked_sub(amount_ug).ok_or(Error::Underflow)?;
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &next_circulating);
        Self::extend_instance_ttl(&env);
        EscrowSettlementRecorded {
            amount_ug,
            circulating_ug: next_circulating,
        }
        .publish(&env);
        Ok(next_circulating)
    }

    /// Rotates the operational relayer and compliance officer roles without changing the admin.
    pub fn set_roles(env: Env, new_relayer: Address, new_officer: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();

        env.storage()
            .instance()
            .set(&DataKey::GovernorRelayer, &new_relayer);
        env.storage()
            .instance()
            .set(&DataKey::ComplianceOfficer, &new_officer);
        Self::extend_instance_ttl(&env);
        RolesRotated {
            admin,
            relayer: new_relayer,
            officer: new_officer,
        }
        .publish(&env);
        Ok(())
    }

    /// Transfers the admin role, requiring signatures from both the outgoing and incoming admin.
    pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        new_admin.require_auth();

        env.storage().instance().set(&DataKey::Admin, &new_admin);
        let relayer = Self::require_relayer(&env)?;
        let officer = Self::require_officer(&env)?;
        Self::extend_instance_ttl(&env);
        RolesRotated {
            admin: new_admin,
            relayer,
            officer,
        }
        .publish(&env);
        Ok(())
    }

    fn prepare_card_settlement(
        env: &Env,
        user: &Address,
        liquidity_treasury: &Address,
        net_ug: i128,
        day_bucket: u64,
        tx_ref: &BytesN<32>,
    ) -> Result<(Address, Address, i128, i128, i128), Error> {
        if Self::is_zero_bytes(env, tx_ref) {
            return Err(Error::InvalidAmount);
        }
        let fee_bps: u32 = env
            .storage()
            .instance()
            .get(&DataKey::CardFeeBps)
            .unwrap_or(DEFAULT_CARD_FEE_BPS);
        let fee_pool = Self::resolve_card_fee_pool(env)?;
        let controller = env.current_contract_address();
        if user == liquidity_treasury
            || user == &fee_pool
            || user == &controller
            || liquidity_treasury == &controller
        {
            return Err(Error::InvalidSelfTransfer);
        }
        if fee_bps > 200 {
            return Err(Error::InvalidFeeRate);
        }
        let current_day: u64 = env.ledger().timestamp() / 86_400;
        if day_bucket != current_day {
            return Err(Error::InvalidAmount);
        }

        let net_stroops = Self::ug_to_stroops(net_ug)?;
        let fee_ug = Self::compute_fee_ceil(net_ug, fee_bps)?;
        let fee_stroops = if fee_ug > 0 {
            Self::ug_to_stroops(fee_ug)?
        } else {
            0
        };

        let daily_limit: i128 = env
            .storage()
            .instance()
            .get(&DataKey::DailyCardLimitUg)
            .unwrap_or(DEFAULT_DAILY_CARD_LIMIT_UG);
        let spend_key = DataKey::DailySpentUg(user.clone(), day_bucket);
        let spent_today: i128 = env.storage().temporary().get(&spend_key).unwrap_or(0);
        let next_spent = spent_today.checked_add(net_ug).ok_or(Error::Overflow)?;
        if next_spent > daily_limit {
            return Err(Error::DailyCardLimitExceeded);
        }

        let sac_addr = Self::require_sac_address(env)?;
        env.storage().temporary().set(&spend_key, &next_spent);
        env.storage().temporary().extend_ttl(
            &spend_key,
            TEMP_DAY_TTL_THRESHOLD_LEDGERS,
            TEMP_DAY_TTL_LEDGERS,
        );
        Self::extend_instance_ttl(env);

        Ok((sac_addr, fee_pool, net_stroops, fee_ug, fee_stroops))
    }

    fn init_internal(
        env: &Env,
        admin: Address,
        governor_relayer: Address,
        compliance_officer: Address,
        sac_address: Address,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::GovernorRelayer, &governor_relayer);
        env.storage()
            .instance()
            .set(&DataKey::ComplianceOfficer, &compliance_officer);
        env.storage()
            .instance()
            .set(&DataKey::SacAddress, &sac_address);
        env.storage().instance().set(&DataKey::Paused, &false);
        env.storage()
            .instance()
            .set(&DataKey::DailyCardLimitUg, &DEFAULT_DAILY_CARD_LIMIT_UG);
        env.storage()
            .instance()
            .set(&DataKey::AuthorizedAllocationUg, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::CrossChainAllocatedUg, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::CirculatingStellarUg, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::TotalEscrowedUg, &0i128);
        env.storage().instance().set(
            &DataKey::MintRateLimit,
            &MintRateLimit {
                max_daily_mint_ug: DEFAULT_MAX_DAILY_MINT_UG,
                minted_in_window_ug: 0,
                window_start_ts: env.ledger().timestamp(),
                window_seconds: DEFAULT_MINT_WINDOW_SECS,
            },
        );
        env.storage()
            .instance()
            .set(&DataKey::RampFeeBps, &DEFAULT_RAMP_FEE_BPS);
        env.storage()
            .instance()
            .set(&DataKey::TransferFeeBps, &DEFAULT_TRANSFER_FEE_BPS);
        env.storage()
            .instance()
            .set(&DataKey::CardFeeBps, &DEFAULT_CARD_FEE_BPS);
        env.storage()
            .instance()
            .set(&DataKey::RedemptionFeeBps, &DEFAULT_REDEMPTION_FEE_BPS);
        env.storage()
            .instance()
            .set(&DataKey::FeeAccounting, &FeePoolAccounting::default());
        Self::extend_instance_ttl(env);
    }

    fn resolve_fee_pool(env: &Env) -> Result<Address, Error> {
        if let Some(p) = env
            .storage()
            .instance()
            .get::<_, Address>(&DataKey::RampFeePool)
        {
            return Ok(p);
        }
        if let Some(p) = env
            .storage()
            .instance()
            .get::<_, Address>(&DataKey::CardFeePool)
        {
            return Ok(p);
        }
        env.storage()
            .instance()
            .get(&DataKey::RedemptionFeePool)
            .ok_or(Error::NotInitialized)
    }

    fn resolve_card_fee_pool(env: &Env) -> Result<Address, Error> {
        if let Some(p) = env
            .storage()
            .instance()
            .get::<_, Address>(&DataKey::CardFeePool)
        {
            return Ok(p);
        }
        Self::resolve_fee_pool(env)
    }

    fn resolve_redemption_fee_pool(env: &Env) -> Result<Address, Error> {
        if let Some(p) = env
            .storage()
            .instance()
            .get::<_, Address>(&DataKey::RedemptionFeePool)
        {
            return Ok(p);
        }
        Self::resolve_fee_pool(env)
    }

    fn is_configured_fee_pool(env: &Env, addr: &Address) -> bool {
        let inst = env.storage().instance();
        inst.get::<_, Address>(&DataKey::RampFeePool).as_ref() == Some(addr)
            || inst.get::<_, Address>(&DataKey::CardFeePool).as_ref() == Some(addr)
            || inst.get::<_, Address>(&DataKey::RedemptionFeePool).as_ref() == Some(addr)
    }

    fn is_merchant_exempt(env: &Env, account: &Address) -> bool {
        let key = DataKey::MerchantExempt(account.clone());
        let pers = env.storage().persistent();
        if let Some(exempt) = pers.get::<_, bool>(&key) {
            if exempt {
                pers.extend_ttl(&key, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
            }
            return exempt;
        }
        false
    }

    fn is_zero_bytes(env: &Env, hash: &BytesN<32>) -> bool {
        *hash == BytesN::from_array(env, &[0u8; 32])
    }

    /// Records fees while preserving the exact 20/10/10/10/50 proportion, even for micro-payments of 1..9 ug,
    /// using a 10-slot Bresenham schedule that conserves the collected total.
    fn record_fee_accounting(env: &Env, fee_ug: i128) -> Result<(), Error> {
        if fee_ug <= 0 {
            return Ok(());
        }
        let mut stats: FeePoolAccounting = env
            .storage()
            .instance()
            .get(&DataKey::FeeAccounting)
            .unwrap_or_default();

        let prev_total = stats.total_collected_ug;
        let chunks_10 = fee_ug / 10;
        let rem = (fee_ug % 10) as usize;

        let mut holders = chunks_10.checked_mul(2).ok_or(Error::Overflow)?;
        let mut velocity = chunks_10;
        let mut producers = chunks_10;
        let mut merchants = chunks_10;
        let mut ops = chunks_10.checked_mul(5).ok_or(Error::Overflow)?;

        // 10 ranuras ponderadas [5 Ops, 2 Holders, 1 Velocity, 1 Producers, 1 Merchants]
        let start_slot = (prev_total.rem_euclid(10)) as usize;
        for step in 0..rem {
            let slot = start_slot.checked_add(step).ok_or(Error::Overflow)? % 10;
            match slot {
                1 | 5 => holders = holders.checked_add(1).ok_or(Error::Overflow)?,
                3 => velocity = velocity.checked_add(1).ok_or(Error::Overflow)?,
                6 => producers = producers.checked_add(1).ok_or(Error::Overflow)?,
                8 => merchants = merchants.checked_add(1).ok_or(Error::Overflow)?,
                _ => ops = ops.checked_add(1).ok_or(Error::Overflow)?,
            }
        }

        stats.total_collected_ug = prev_total.checked_add(fee_ug).ok_or(Error::Overflow)?;
        stats.holders_20_ug = stats
            .holders_20_ug
            .checked_add(holders)
            .ok_or(Error::Overflow)?;
        stats.velocity_10_ug = stats
            .velocity_10_ug
            .checked_add(velocity)
            .ok_or(Error::Overflow)?;
        stats.producers_10_ug = stats
            .producers_10_ug
            .checked_add(producers)
            .ok_or(Error::Overflow)?;
        stats.merchants_10_ug = stats
            .merchants_10_ug
            .checked_add(merchants)
            .ok_or(Error::Overflow)?;
        stats.operations_50_ug = stats
            .operations_50_ug
            .checked_add(ops)
            .ok_or(Error::Overflow)?;

        env.storage()
            .instance()
            .set(&DataKey::FeeAccounting, &stats);
        Ok(())
    }

    fn compute_fee_ceil(amount_ug: i128, fee_bps: u32) -> Result<i128, Error> {
        if fee_bps == 0 {
            return Ok(0);
        }
        let scaled = amount_ug
            .checked_mul(fee_bps as i128)
            .ok_or(Error::Overflow)?
            .checked_add(9_999)
            .ok_or(Error::Overflow)?;
        Ok(scaled / 10_000)
    }

    fn require_admin(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)
    }

    fn require_relayer(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::GovernorRelayer)
            .ok_or(Error::NotInitialized)
    }

    fn require_officer(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::ComplianceOfficer)
            .ok_or(Error::NotInitialized)
    }

    fn require_sac_address(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::SacAddress)
            .ok_or(Error::NotInitialized)
    }

    fn get_reserve_governor(env: &Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::ReserveGovernor)
    }

    fn circulating_ug(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::CirculatingStellarUg)
            .unwrap_or(0)
    }

    fn cross_chain_ug(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::CrossChainAllocatedUg)
            .unwrap_or(0)
    }

    fn authorized_allocation_ug(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::AuthorizedAllocationUg)
            .unwrap_or(0)
    }

    fn total_escrowed_ug(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalEscrowedUg)
            .unwrap_or(0)
    }

    fn load_mint_rate_limit(env: &Env) -> MintRateLimit {
        env.storage()
            .instance()
            .get(&DataKey::MintRateLimit)
            .unwrap_or(MintRateLimit {
                max_daily_mint_ug: DEFAULT_MAX_DAILY_MINT_UG,
                minted_in_window_ug: 0,
                window_start_ts: env.ledger().timestamp(),
                window_seconds: DEFAULT_MINT_WINDOW_SECS,
            })
    }

    /// Rolls the window forward when it has elapsed, then accounts `amount_ug` against the cap.
    fn consume_mint_allowance(env: &Env, amount_ug: i128) -> Result<(), Error> {
        let mut limit = Self::load_mint_rate_limit(env);
        let now = env.ledger().timestamp();
        if now >= limit.window_start_ts.saturating_add(limit.window_seconds) {
            limit.minted_in_window_ug = 0;
            limit.window_start_ts = now;
        }
        let minted = limit
            .minted_in_window_ug
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;
        if minted > limit.max_daily_mint_ug {
            return Err(Error::DailyMintCapExceeded);
        }
        limit.minted_in_window_ug = minted;
        env.storage()
            .instance()
            .set(&DataKey::MintRateLimit, &limit);
        Ok(())
    }

    fn require_not_paused(env: &Env) -> Result<(), Error> {
        if env
            .storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
        {
            return Err(Error::Paused);
        }
        Ok(())
    }

    fn ug_to_stroops(amount_ug: i128) -> Result<i128, Error> {
        if amount_ug <= 0 {
            return Err(Error::InvalidAmount);
        }
        amount_ug
            .checked_mul(STROOPS_PER_MICROGRAM)
            .ok_or(Error::Overflow)
    }

    fn extend_instance_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
    }
}
