#![no_std]
//! GeoLedger Redemption Escrow.
//!
//! Holders lock GLG in escrow to redeem physical gold or USDC settlement. The vault operator
//! fulfills a request by anchoring a receipt hash, which burns the escrowed GLG and reports the
//! settlement to the GLG SAC controller. If the request is not fulfilled before the timelock
//! expires, the holder can reclaim 100% of the escrowed GLG.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token::TokenClient, Address, BytesN, Env, Vec,
};

pub const STROOPS_PER_MICROGRAM: i128 = 10;
pub const DEFAULT_TIMELOCK_SECS: u64 = 7 * 86_400;
pub const MIN_TIMELOCK_SECS: u64 = 3_600;
pub const MAX_TIMELOCK_SECS: u64 = 90 * 86_400;
pub const MAX_PAGE_SIZE: u32 = 50;

const TTL_THRESHOLD_LEDGERS: u32 = 30 * 17_280;
const TTL_EXTEND_TO_LEDGERS: u32 = 120 * 17_280;

#[contractclient(name = "ReserveGovernorClient")]
pub trait ReserveGovernorInterface {
    fn assert_redemption_allowed(env: Env);
}

#[contractclient(name = "GlgSacControllerClient")]
pub trait GlgSacControllerInterface {
    fn record_escrow_settlement(env: Env, amount_ug: i128) -> i128;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidSettlementMode = 2,
    InvalidVault = 3,
    RedemptionNotFound = 4,
    RedemptionNotPending = 5,
    TimelockNotExpired = 6,
    Paused = 7,
    InvalidReceipt = 8,
    InvalidTimelock = 9,
    Overflow = 10,
    Unauthorized = 11,
    Underflow = 12,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum SettlementMode {
    PhysicalDelivery = 0,
    UsdcSettlement = 1,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RedemptionStatus {
    Pending = 0,
    Fulfilled = 1,
    Cancelled = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Redemption {
    pub id: u64,
    pub user: Address,
    pub amount_ug: i128,
    pub vault_id: BytesN<32>,
    pub settlement_mode: SettlementMode,
    pub status: RedemptionStatus,
    pub requested_at: u64,
    pub expires_at: u64,
    pub settled_at: u64,
    pub receipt_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowStats {
    pub total_requests: u64,
    pub pending_count: u64,
    pub fulfilled_count: u64,
    pub cancelled_count: u64,
    pub pending_ug: i128,
    pub fulfilled_ug: i128,
    pub refunded_ug: i128,
    pub escrow_balance_ug: i128,
    pub timelock_secs: u64,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    VaultOperator,
    Sac,
    Controller,
    Governor,
    TimelockSecs,
    Paused,
    NextId,
    Stats,
    Redemption(u64),
    UserRedemptions(Address),
}

#[contractevent]
pub struct RedemptionRequested {
    #[topic]
    pub user: Address,
    #[topic]
    pub redemption_id: u64,
    pub amount_ug: i128,
    pub vault_id: BytesN<32>,
    pub settlement_mode: u32,
    pub expires_at: u64,
}

#[contractevent]
pub struct RedemptionFulfilled {
    #[topic]
    pub user: Address,
    #[topic]
    pub redemption_id: u64,
    pub amount_ug: i128,
    pub receipt_hash: BytesN<32>,
}

#[contractevent]
pub struct RedemptionCancelled {
    #[topic]
    pub user: Address,
    #[topic]
    pub redemption_id: u64,
    pub amount_ug: i128,
}

#[contractevent]
pub struct TimelockUpdated {
    pub timelock_secs: u64,
}

#[contractevent]
pub struct EscrowPausedChanged {
    pub paused: bool,
}

#[contract]
pub struct RedemptionEscrow;

#[contractimpl]
impl RedemptionEscrow {
    pub fn __constructor(
        env: Env,
        admin: Address,
        vault_operator: Address,
        sac: Address,
        controller: Address,
        governor: Address,
        timelock_secs: u64,
    ) {
        // Zero selects the default; any explicit value must respect the same bounds as set_timelock.
        let timelock = if timelock_secs == 0 {
            DEFAULT_TIMELOCK_SECS
        } else if (MIN_TIMELOCK_SECS..=MAX_TIMELOCK_SECS).contains(&timelock_secs) {
            timelock_secs
        } else {
            panic_with_error!(&env, Error::InvalidTimelock);
        };
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::VaultOperator, &vault_operator);
        s.set(&DataKey::Sac, &sac);
        s.set(&DataKey::Controller, &controller);
        s.set(&DataKey::Governor, &governor);
        s.set(&DataKey::TimelockSecs, &timelock);
        s.set(&DataKey::Paused, &false);
        s.set(&DataKey::NextId, &1u64);
        s.set(&DataKey::Stats, &Stats::default());
        Self::extend_instance_ttl(&env);
    }

    /// Locks `amount_ug` of GLG from the holder into escrow and opens a redemption request.
    pub fn request_redemption(
        env: Env,
        user: Address,
        amount_ug: i128,
        vault_id: BytesN<32>,
        settlement_mode: SettlementMode,
    ) -> Result<u64, Error> {
        user.require_auth();
        Self::require_not_paused(&env)?;
        if amount_ug <= 0 {
            return Err(Error::InvalidAmount);
        }
        if Self::is_zero(&env, &vault_id) {
            return Err(Error::InvalidVault);
        }
        let stroops = amount_ug
            .checked_mul(STROOPS_PER_MICROGRAM)
            .ok_or(Error::Overflow)?;

        let governor = Self::get_address(&env, &DataKey::Governor);
        ReserveGovernorClient::new(&env, &governor).assert_redemption_allowed();

        let sac = Self::get_address(&env, &DataKey::Sac);
        let escrow = env.current_contract_address();
        TokenClient::new(&env, &sac).transfer(&user, &escrow, &stroops);

        let now = env.ledger().timestamp();
        let timelock: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TimelockSecs)
            .unwrap_or(DEFAULT_TIMELOCK_SECS);
        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        let redemption = Redemption {
            id,
            user: user.clone(),
            amount_ug,
            vault_id: vault_id.clone(),
            settlement_mode,
            status: RedemptionStatus::Pending,
            requested_at: now,
            expires_at: now.saturating_add(timelock),
            settled_at: 0,
            receipt_hash: BytesN::from_array(&env, &[0u8; 32]),
        };
        Self::save_redemption(&env, &redemption);

        let user_key = DataKey::UserRedemptions(user.clone());
        let mut ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&user_key)
            .unwrap_or(Vec::new(&env));
        ids.push_back(id);
        env.storage().persistent().set(&user_key, &ids);
        env.storage().persistent().extend_ttl(
            &user_key,
            TTL_THRESHOLD_LEDGERS,
            TTL_EXTEND_TO_LEDGERS,
        );

        let mut stats = Self::stats(&env);
        stats.total_requests = stats.total_requests.checked_add(1).ok_or(Error::Overflow)?;
        stats.pending_count = stats.pending_count.checked_add(1).ok_or(Error::Overflow)?;
        stats.pending_ug = stats
            .pending_ug
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;
        env.storage().instance().set(&DataKey::Stats, &stats);
        env.storage().instance().set(
            &DataKey::NextId,
            &(id.checked_add(1).ok_or(Error::Overflow)?),
        );
        Self::extend_instance_ttl(&env);

        RedemptionRequested {
            user,
            redemption_id: id,
            amount_ug,
            vault_id,
            settlement_mode: settlement_mode as u32,
            expires_at: redemption.expires_at,
        }
        .publish(&env);
        Ok(id)
    }

    /// Vault operator confirms delivery or USDC settlement; escrowed GLG is burned.
    pub fn fulfill_redemption(
        env: Env,
        operator: Address,
        redemption_id: u64,
        receipt_hash: BytesN<32>,
    ) -> Result<(), Error> {
        operator.require_auth();
        let vault_operator = Self::get_address(&env, &DataKey::VaultOperator);
        if operator != vault_operator {
            return Err(Error::Unauthorized);
        }
        Self::require_not_paused(&env)?;
        if Self::is_zero(&env, &receipt_hash) {
            return Err(Error::InvalidReceipt);
        }

        let mut redemption = Self::load_redemption(&env, redemption_id)?;
        if redemption.status != RedemptionStatus::Pending {
            return Err(Error::RedemptionNotPending);
        }

        let amount_ug = redemption.amount_ug;
        let stroops = amount_ug
            .checked_mul(STROOPS_PER_MICROGRAM)
            .ok_or(Error::Overflow)?;

        // Checks-effects-interactions: commit the settled state before any external call.
        redemption.status = RedemptionStatus::Fulfilled;
        redemption.settled_at = env.ledger().timestamp();
        redemption.receipt_hash = receipt_hash.clone();
        Self::save_redemption(&env, &redemption);

        let mut stats = Self::stats(&env);
        stats.pending_ug = Self::decrease_pending(&stats, amount_ug)?;
        stats.pending_count = stats.pending_count.saturating_sub(1);
        stats.fulfilled_count = stats
            .fulfilled_count
            .checked_add(1)
            .ok_or(Error::Overflow)?;
        stats.fulfilled_ug = stats
            .fulfilled_ug
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;
        env.storage().instance().set(&DataKey::Stats, &stats);
        Self::extend_instance_ttl(&env);

        let sac = Self::get_address(&env, &DataKey::Sac);
        let escrow = env.current_contract_address();
        TokenClient::new(&env, &sac).burn(&escrow, &stroops);

        let controller = Self::get_address(&env, &DataKey::Controller);
        GlgSacControllerClient::new(&env, &controller).record_escrow_settlement(&amount_ug);

        RedemptionFulfilled {
            user: redemption.user,
            redemption_id,
            amount_ug: redemption.amount_ug,
            receipt_hash,
        }
        .publish(&env);
        Ok(())
    }

    /// Holder reclaims the full escrowed GLG once the timelock has elapsed without fulfillment.
    pub fn cancel_expired_redemption(
        env: Env,
        user: Address,
        redemption_id: u64,
    ) -> Result<(), Error> {
        user.require_auth();
        let mut redemption = Self::load_redemption(&env, redemption_id)?;
        if redemption.user != user {
            return Err(Error::Unauthorized);
        }
        if redemption.status != RedemptionStatus::Pending {
            return Err(Error::RedemptionNotPending);
        }
        if env.ledger().timestamp() < redemption.expires_at {
            return Err(Error::TimelockNotExpired);
        }

        let amount_ug = redemption.amount_ug;
        let stroops = amount_ug
            .checked_mul(STROOPS_PER_MICROGRAM)
            .ok_or(Error::Overflow)?;

        // Checks-effects-interactions: mark the request cancelled before refunding the holder.
        redemption.status = RedemptionStatus::Cancelled;
        redemption.settled_at = env.ledger().timestamp();
        Self::save_redemption(&env, &redemption);

        let mut stats = Self::stats(&env);
        stats.pending_ug = Self::decrease_pending(&stats, amount_ug)?;
        stats.pending_count = stats.pending_count.saturating_sub(1);
        stats.cancelled_count = stats
            .cancelled_count
            .checked_add(1)
            .ok_or(Error::Overflow)?;
        stats.refunded_ug = stats
            .refunded_ug
            .checked_add(amount_ug)
            .ok_or(Error::Overflow)?;
        env.storage().instance().set(&DataKey::Stats, &stats);
        Self::extend_instance_ttl(&env);

        let sac = Self::get_address(&env, &DataKey::Sac);
        let escrow = env.current_contract_address();
        TokenClient::new(&env, &sac).transfer(&escrow, &user, &stroops);

        RedemptionCancelled {
            user,
            redemption_id,
            amount_ug: redemption.amount_ug,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_timelock(env: Env, timelock_secs: u64) -> Result<(), Error> {
        Self::require_admin(&env);
        if !(MIN_TIMELOCK_SECS..=MAX_TIMELOCK_SECS).contains(&timelock_secs) {
            return Err(Error::InvalidTimelock);
        }
        env.storage()
            .instance()
            .set(&DataKey::TimelockSecs, &timelock_secs);
        Self::extend_instance_ttl(&env);
        TimelockUpdated { timelock_secs }.publish(&env);
        Ok(())
    }

    pub fn set_vault_operator(env: Env, vault_operator: Address) {
        Self::require_admin(&env);
        env.storage()
            .instance()
            .set(&DataKey::VaultOperator, &vault_operator);
        Self::extend_instance_ttl(&env);
    }

    pub fn set_paused(env: Env, paused: bool) {
        Self::require_admin(&env);
        env.storage().instance().set(&DataKey::Paused, &paused);
        Self::extend_instance_ttl(&env);
        EscrowPausedChanged { paused }.publish(&env);
    }

    pub fn get_redemption(env: Env, redemption_id: u64) -> Option<Redemption> {
        env.storage()
            .persistent()
            .get(&DataKey::Redemption(redemption_id))
    }

    pub fn list_user_redemptions(env: Env, user: Address) -> Vec<Redemption> {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::UserRedemptions(user))
            .unwrap_or(Vec::new(&env));
        let mut out: Vec<Redemption> = Vec::new(&env);
        let start = ids.len().saturating_sub(MAX_PAGE_SIZE);
        for i in start..ids.len() {
            if let Some(r) = Self::get_redemption(env.clone(), ids.get(i).unwrap()) {
                out.push_back(r);
            }
        }
        out
    }

    pub fn list_redemptions(env: Env, start_id: u64, limit: u32) -> Vec<Redemption> {
        let next: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        let limit = limit.min(MAX_PAGE_SIZE) as u64;
        let mut out: Vec<Redemption> = Vec::new(&env);
        let mut id = start_id.max(1);
        while id < next && (out.len() as u64) < limit {
            if let Some(r) = Self::get_redemption(env.clone(), id) {
                out.push_back(r);
            }
            id += 1;
        }
        out
    }

    pub fn get_escrow_stats(env: Env) -> EscrowStats {
        let stats = Self::stats(&env);
        let sac = Self::get_address(&env, &DataKey::Sac);
        let balance = TokenClient::new(&env, &sac).balance(&env.current_contract_address());
        EscrowStats {
            total_requests: stats.total_requests,
            pending_count: stats.pending_count,
            fulfilled_count: stats.fulfilled_count,
            cancelled_count: stats.cancelled_count,
            pending_ug: stats.pending_ug,
            fulfilled_ug: stats.fulfilled_ug,
            refunded_ug: stats.refunded_ug,
            escrow_balance_ug: balance / STROOPS_PER_MICROGRAM,
            timelock_secs: env
                .storage()
                .instance()
                .get(&DataKey::TimelockSecs)
                .unwrap_or(DEFAULT_TIMELOCK_SECS),
            paused: env
                .storage()
                .instance()
                .get(&DataKey::Paused)
                .unwrap_or(false),
        }
    }

    fn require_admin(env: &Env) {
        Self::get_address(env, &DataKey::Admin).require_auth();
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

    fn get_address(env: &Env, key: &DataKey) -> Address {
        env.storage().instance().get(key).expect("not initialized")
    }

    fn load_redemption(env: &Env, id: u64) -> Result<Redemption, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Redemption(id))
            .ok_or(Error::RedemptionNotFound)
    }

    fn save_redemption(env: &Env, redemption: &Redemption) {
        let key = DataKey::Redemption(redemption.id);
        env.storage().persistent().set(&key, redemption);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
    }

    /// Subtracts a settled amount from pending_ug, rejecting inconsistent accounting.
    /// i128::checked_sub alone would accept a negative result, so the bound is checked first.
    fn decrease_pending(stats: &Stats, amount_ug: i128) -> Result<i128, Error> {
        if stats.pending_ug < amount_ug {
            return Err(Error::Underflow);
        }
        stats
            .pending_ug
            .checked_sub(amount_ug)
            .ok_or(Error::Underflow)
    }

    fn stats(env: &Env) -> Stats {
        env.storage()
            .instance()
            .get(&DataKey::Stats)
            .unwrap_or_default()
    }

    fn is_zero(env: &Env, hash: &BytesN<32>) -> bool {
        *hash == BytesN::from_array(env, &[0u8; 32])
    }

    fn extend_instance_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Default)]
pub struct Stats {
    pub total_requests: u64,
    pub pending_count: u64,
    pub fulfilled_count: u64,
    pub cancelled_count: u64,
    pub pending_ug: i128,
    pub fulfilled_ug: i128,
    pub refunded_ug: i128,
}

#[cfg(test)]
mod test;
