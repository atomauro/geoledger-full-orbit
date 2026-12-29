#![no_std]
//! GeoLedger Canonical Proof-of-Reserve & Binational Traceability Governor (Soroban).
//!
//! Maintains the physical state machine of each RFID-tagged bar or parcel natively on Stellar:
//! `Scan -> Refine (>= 995.0 ‰) -> Assign -> Lock -> UnlockForRedemption -> Deliver`,
//! plus daily official traceability Merkle roots (PTM/OTTM Colombia and SUNAT Peru)
//! and a verifiable ceiling set by external physical audits (Proof of Reserves).

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, symbol_short, Address,
    BytesN, Env, Symbol, Vec,
};

pub const MIN_BACKING_FINENESS_BPS: u32 = 9_950; // 995.0 ‰ (unrefined dore cannot back GLG)
pub const MAX_BATCH_PARCELS: u32 = 50;
pub const MIN_AUDIT_STALENESS_SECS: u64 = 86_400; // 1 day
pub const DEFAULT_AUDIT_STALENESS_SECS: u64 = 95 * 86_400; // ~95 days
pub const DEFAULT_ORACLE_STALENESS_SECS: u64 = 3_600;
pub const DEFAULT_ORACLE_DEVIATION_BPS: u32 = 150;
pub const DEFAULT_MIN_ORACLE_QUORUM: u32 = 2;
pub const MAX_ORACLES: u32 = 9;
pub const MIN_ORACLE_STALENESS_SECS: u64 = 60;
pub const MAX_ORACLE_DEVIATION_LIMIT_BPS: u32 = 5_000;

const TTL_THRESHOLD_LEDGERS: u32 = 30 * 17_280; // ~30 days
const TTL_EXTEND_TO_LEDGERS: u32 = 120 * 17_280; // ~120 days

const ROLE_VAULT_OP: Symbol = symbol_short!("VAULT_OP");
const ROLE_CUSTODIAN: Symbol = symbol_short!("CUSTODIAN");
const ROLE_GOVERNOR: Symbol = symbol_short!("GOVERNOR");
const ROLE_AUDITOR: Symbol = symbol_short!("AUDITOR");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidFineness = 2,
    ParcelAlreadyExists = 3,
    ParcelNotFound = 4,
    InvalidParcelState = 5,
    UnrefinedGoldNotEligible = 6,
    RefinedExceedsDoreInput = 7,
    BatchTooLarge = 8,
    Overflow = 9,
    Underflow = 10,
    UnauthorizedController = 11,
    ReserveInvariantBreached = 12,
    ExternalPorAuditStale = 13,
    ExternalPorCapExceeded = 14,
    InvalidJurisdiction = 15,
    OracleAlreadyRegistered = 16,
    OracleNotRegistered = 17,
    TooManyOracles = 18,
    InvalidPrice = 19,
    InvalidGuardConfig = 20,
    InsufficientOracleQuorum = 21,
    OraclePriceStale = 22,
    OracleDeviationExceeded = 23,
    FutureTimestamp = 24,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ParcelState {
    Scanned = 1,
    Assigned = 2,
    Locked = 3,
    InRedemption = 4,
    Delivered = 5,
    RefinedConsumed = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parcel {
    pub rfid_hash: BytesN<32>,
    pub serial_hash: BytesN<32>,
    pub gross_ug: i128,
    pub fineness_per_10k: u32,
    pub pure_ug: i128,
    pub vault_id: BytesN<32>,
    pub origin_lot_id: BytesN<32>,
    pub evidence_sha256: BytesN<32>,
    pub state: ParcelState,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveSummary {
    pub total_locked_pure_ug: i128,
    pub parcel_count: u64,
    pub external_audited_por_ug: i128,
    pub last_external_audit_at: u64,
    pub enforce_external_por: bool,
}

/// Latest XAU/USD quote submitted by a registered oracle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleQuote {
    pub oracle: Address,
    pub price_e7: i128,
    pub observed_at: u64,
    pub submitted_at: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum GuardState {
    Healthy = 0,
    InsufficientQuorum = 1,
    Stale = 2,
    Diverged = 3,
}

/// Aggregated view of the multi-oracle price guard.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceGuardStatus {
    pub state: GuardState,
    pub median_price_e7: i128,
    pub registered_oracles: u32,
    pub fresh_oracles: u32,
    pub max_deviation_bps: u32,
    pub observed_deviation_bps: u32,
    pub oldest_fresh_observed_at: u64,
    pub breaker_tripped: bool,
}

/// Read-only health view for downstream DeFi integrators (AMMs, lending markets, vaults).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolHealth {
    pub healthy: bool,
    pub can_mint: bool,
    pub can_redeem: bool,
    pub breaker_tripped: bool,
    pub por_fresh: bool,
    pub locked_pure_ug: i128,
    pub external_por_ug: i128,
    pub median_xau_usd_e6: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    TotalLockedPureUg,
    ParcelCount,
    GlgController,
    EnforceExternalPor,
    ExternalAuditedPorUg,
    LastExternalAuditAt,
    MaxAuditStalenessSecs,
    Parcel(BytesN<32>),
    TraceRoot(u32, u32), // (jurisdiction 0=CO|1=PE, YYYYMMDD)
    Admin,
    Role(Symbol),
    Paused,
    Oracles,
    OracleQuote(Address),
    MaxOracleStalenessSecs,
    MaxOracleDeviationBps,
    MinOracleQuorum,
}

#[contractevent]
pub struct ControllerUpdated {
    #[topic]
    pub controller: Address,
}

#[contractevent]
pub struct ParcelEventAnchored {
    #[topic]
    pub rfid_hash: BytesN<32>,
    #[topic]
    pub event_type: u32, // 0=Scan,1=Assign,2=Lock,3=Unlock,4=Deliver,5=Refine
    pub evidence_sha256: BytesN<32>,
    pub pure_ug: i128,
}

#[contractevent]
pub struct ParcelRefined {
    #[topic]
    pub dore_rfid: BytesN<32>,
    #[topic]
    pub refined_rfid: BytesN<32>,
    pub refined_pure_ug: i128,
    pub certificate_sha256: BytesN<32>,
}

#[contractevent]
pub struct ExternalPorAttested {
    pub audited_vault_pure_ug: i128,
    pub audit_report_sha256: BytesN<32>,
    #[topic]
    pub auditor: Address,
    pub attested_at: u64,
}

#[contractevent]
pub struct OracleRegistered {
    #[topic]
    pub oracle: Address,
}

#[contractevent]
pub struct OracleRemoved {
    #[topic]
    pub oracle: Address,
}

#[contractevent]
pub struct OraclePriceSubmitted {
    #[topic]
    pub oracle: Address,
    pub price_e7: i128,
    pub observed_at: u64,
}

#[contractevent]
pub struct PriceGuardConfigured {
    pub max_staleness_secs: u64,
    pub max_deviation_bps: u32,
    pub min_quorum: u32,
}

#[contractevent]
pub struct DailyTraceabilityRootAnchored {
    #[topic]
    pub jurisdiction: u32,
    #[topic]
    pub date_key: u32,
    pub merkle_root: BytesN<32>,
}

#[contract]
pub struct ReserveGovernor;

fn enforce_admin_auth(env: &Env) {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .expect("admin not set");
    admin.require_auth();
}

fn ensure_role(env: &Env, role: &Symbol, account: &Address) {
    let holder: Option<Address> = env.storage().instance().get(&DataKey::Role(role.clone()));
    if holder.as_ref() != Some(account) {
        panic!("account is missing role");
    }
}

fn when_not_paused(env: &Env) {
    let paused: bool = env
        .storage()
        .instance()
        .get(&DataKey::Paused)
        .unwrap_or(false);
    if paused {
        panic!("contract is paused");
    }
}

#[contractimpl]
impl ReserveGovernor {
    /// Atomic CAP-0058 constructor assigning the admin and operational roles.
    #[allow(clippy::too_many_arguments)] // Contract ABI parameters are fixed by the protocol spec.
    pub fn __constructor(
        env: Env,
        admin: Address,
        vault_operator: Address,
        custodian: Address,
        governor: Address,
        auditor: Address,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Role(ROLE_VAULT_OP), &vault_operator);
        env.storage()
            .instance()
            .set(&DataKey::Role(ROLE_CUSTODIAN), &custodian);
        env.storage()
            .instance()
            .set(&DataKey::Role(ROLE_GOVERNOR), &governor);
        env.storage()
            .instance()
            .set(&DataKey::Role(ROLE_AUDITOR), &auditor);
        env.storage().instance().set(&DataKey::Paused, &false);

        env.storage()
            .instance()
            .set(&DataKey::TotalLockedPureUg, &0i128);
        env.storage().instance().set(&DataKey::ParcelCount, &0u64);
        env.storage()
            .instance()
            .set(&DataKey::EnforceExternalPor, &false);
        env.storage()
            .instance()
            .set(&DataKey::ExternalAuditedPorUg, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::LastExternalAuditAt, &0u64);
        env.storage().instance().set(
            &DataKey::MaxAuditStalenessSecs,
            &DEFAULT_AUDIT_STALENESS_SECS,
        );
        let empty: Vec<Address> = Vec::new(&env);
        env.storage().instance().set(&DataKey::Oracles, &empty);
        env.storage().instance().set(
            &DataKey::MaxOracleStalenessSecs,
            &DEFAULT_ORACLE_STALENESS_SECS,
        );
        env.storage().instance().set(
            &DataKey::MaxOracleDeviationBps,
            &DEFAULT_ORACLE_DEVIATION_BPS,
        );
        env.storage()
            .instance()
            .set(&DataKey::MinOracleQuorum, &DEFAULT_MIN_ORACLE_QUORUM);
        Self::extend_instance_ttl(&env);
    }

    pub fn pause(env: Env) {
        enforce_admin_auth(&env);
        env.storage().instance().set(&DataKey::Paused, &true);
        Self::extend_instance_ttl(&env);
    }

    pub fn unpause(env: Env) {
        enforce_admin_auth(&env);
        env.storage().instance().set(&DataKey::Paused, &false);
        Self::extend_instance_ttl(&env);
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    /// Binds the SAC controller authorized to release locked gold on GLG redemption.
    pub fn set_controller(env: Env, controller: Address) {
        enforce_admin_auth(&env);
        env.storage()
            .instance()
            .set(&DataKey::GlgController, &controller);
        Self::extend_instance_ttl(&env);
        ControllerUpdated { controller }.publish(&env);
    }

    /// Step 1: physical RFID scan with photo evidence and weighing at the plant or vault.
    #[allow(clippy::too_many_arguments)] // Contract ABI parameters are fixed by the protocol spec.
    pub fn register_scan(
        env: Env,
        operator: Address,
        rfid_hash: BytesN<32>,
        serial_hash: BytesN<32>,
        gross_ug: i128,
        fineness_per_10k: u32,
        vault_id: BytesN<32>,
        origin_lot_id: BytesN<32>,
        evidence_sha256: BytesN<32>,
    ) -> Result<i128, Error> {
        when_not_paused(&env);
        operator.require_auth();
        ensure_role(&env, &ROLE_VAULT_OP, &operator);

        let pkey = DataKey::Parcel(rfid_hash.clone());
        if env.storage().persistent().has(&pkey) {
            return Err(Error::ParcelAlreadyExists);
        }
        if gross_ug <= 0 || fineness_per_10k == 0 || fineness_per_10k > 10_000 {
            return Err(Error::InvalidFineness);
        }
        if Self::is_zero_bytes(&env, &rfid_hash)
            || Self::is_zero_bytes(&env, &serial_hash)
            || Self::is_zero_bytes(&env, &evidence_sha256)
        {
            return Err(Error::InvalidAmount);
        }

        let pure_ug = gross_ug
            .checked_mul(fineness_per_10k as i128)
            .ok_or(Error::Overflow)?
            / 10_000;
        if pure_ug <= 0 {
            return Err(Error::InvalidAmount);
        }

        let parcel = Parcel {
            rfid_hash: rfid_hash.clone(),
            serial_hash,
            gross_ug,
            fineness_per_10k,
            pure_ug,
            vault_id,
            origin_lot_id,
            evidence_sha256: evidence_sha256.clone(),
            state: ParcelState::Scanned,
        };

        env.storage().persistent().set(&pkey, &parcel);
        env.storage()
            .persistent()
            .extend_ttl(&pkey, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);

        let count: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ParcelCount)
            .unwrap_or(0);
        let next_count = count.checked_add(1).ok_or(Error::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::ParcelCount, &next_count);
        Self::extend_instance_ttl(&env);

        ParcelEventAnchored {
            rfid_hash,
            event_type: 0,
            evidence_sha256,
            pure_ug,
        }
        .publish(&env);

        Ok(pure_ug)
    }

    /// Metallurgical conversion of dore (< 995 ‰) into a refined bar (>= 995 ‰), conserving fine mass.
    #[allow(clippy::too_many_arguments)] // Contract ABI parameters are fixed by the protocol spec.
    pub fn refine_parcel(
        env: Env,
        operator: Address,
        dore_rfid: BytesN<32>,
        refined_rfid: BytesN<32>,
        refined_serial: BytesN<32>,
        refined_gross_ug: i128,
        refined_fineness: u32,
        vault_id: BytesN<32>,
        certificate_sha256: BytesN<32>,
    ) -> Result<i128, Error> {
        when_not_paused(&env);
        operator.require_auth();
        ensure_role(&env, &ROLE_VAULT_OP, &operator);

        let dore_key = DataKey::Parcel(dore_rfid.clone());
        let mut dore: Parcel = env
            .storage()
            .persistent()
            .get(&dore_key)
            .ok_or(Error::ParcelNotFound)?;
        if dore.state != ParcelState::Scanned {
            return Err(Error::InvalidParcelState);
        }

        let ref_key = DataKey::Parcel(refined_rfid.clone());
        if env.storage().persistent().has(&ref_key) {
            return Err(Error::ParcelAlreadyExists);
        }
        if refined_gross_ug <= 0 || refined_fineness > 10_000 {
            return Err(Error::InvalidFineness);
        }
        if refined_fineness < MIN_BACKING_FINENESS_BPS {
            return Err(Error::UnrefinedGoldNotEligible);
        }
        if Self::is_zero_bytes(&env, &refined_rfid)
            || Self::is_zero_bytes(&env, &refined_serial)
            || Self::is_zero_bytes(&env, &certificate_sha256)
        {
            return Err(Error::InvalidAmount);
        }

        let refined_pure_ug = refined_gross_ug
            .checked_mul(refined_fineness as i128)
            .ok_or(Error::Overflow)?
            / 10_000;
        if refined_pure_ug <= 0 {
            return Err(Error::InvalidAmount);
        }
        if refined_pure_ug > dore.pure_ug {
            return Err(Error::RefinedExceedsDoreInput);
        }

        dore.state = ParcelState::RefinedConsumed;
        dore.evidence_sha256 = certificate_sha256.clone();
        env.storage().persistent().set(&dore_key, &dore);
        env.storage().persistent().extend_ttl(
            &dore_key,
            TTL_THRESHOLD_LEDGERS,
            TTL_EXTEND_TO_LEDGERS,
        );

        let refined = Parcel {
            rfid_hash: refined_rfid.clone(),
            serial_hash: refined_serial,
            gross_ug: refined_gross_ug,
            fineness_per_10k: refined_fineness,
            pure_ug: refined_pure_ug,
            vault_id,
            origin_lot_id: dore.origin_lot_id,
            evidence_sha256: certificate_sha256.clone(),
            state: ParcelState::Scanned,
        };
        env.storage().persistent().set(&ref_key, &refined);
        env.storage().persistent().extend_ttl(
            &ref_key,
            TTL_THRESHOLD_LEDGERS,
            TTL_EXTEND_TO_LEDGERS,
        );

        let count: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ParcelCount)
            .unwrap_or(0);
        let next_count = count.checked_add(1).ok_or(Error::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::ParcelCount, &next_count);
        Self::extend_instance_ttl(&env);

        ParcelRefined {
            dore_rfid,
            refined_rfid,
            refined_pure_ug,
            certificate_sha256,
        }
        .publish(&env);

        Ok(refined_pure_ug)
    }

    /// Step 2: the custodian confirms ownership and vault status (rejects < 995.0 ‰).
    pub fn confirm_assignment(
        env: Env,
        custodian: Address,
        rfid_hash: BytesN<32>,
        statement_sha256: BytesN<32>,
    ) -> Result<(), Error> {
        when_not_paused(&env);
        custodian.require_auth();
        ensure_role(&env, &ROLE_CUSTODIAN, &custodian);
        if Self::is_zero_bytes(&env, &statement_sha256) {
            return Err(Error::InvalidAmount);
        }

        let pkey = DataKey::Parcel(rfid_hash.clone());
        let mut parcel: Parcel = env
            .storage()
            .persistent()
            .get(&pkey)
            .ok_or(Error::ParcelNotFound)?;
        if parcel.state != ParcelState::Scanned {
            return Err(Error::InvalidParcelState);
        }
        if parcel.fineness_per_10k < MIN_BACKING_FINENESS_BPS {
            return Err(Error::UnrefinedGoldNotEligible);
        }

        parcel.state = ParcelState::Assigned;
        parcel.evidence_sha256 = statement_sha256.clone();
        env.storage().persistent().set(&pkey, &parcel);
        env.storage()
            .persistent()
            .extend_ttl(&pkey, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        Self::extend_instance_ttl(&env);

        ParcelEventAnchored {
            rfid_hash,
            event_type: 1,
            evidence_sha256: statement_sha256,
            pure_ug: parcel.pure_ug,
        }
        .publish(&env);

        Ok(())
    }

    /// Step 3: locks assigned parcels to back GLG issuance through the Stellar SAC.
    pub fn lock_parcels(
        env: Env,
        governor: Address,
        rfid_hashes: Vec<BytesN<32>>,
        issuance_act_sha256: BytesN<32>,
    ) -> Result<i128, Error> {
        when_not_paused(&env);
        governor.require_auth();
        ensure_role(&env, &ROLE_GOVERNOR, &governor);

        if rfid_hashes.is_empty() || Self::is_zero_bytes(&env, &issuance_act_sha256) {
            return Err(Error::InvalidAmount);
        }
        if rfid_hashes.len() > MAX_BATCH_PARCELS {
            return Err(Error::BatchTooLarge);
        }

        let mut total_locked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalLockedPureUg)
            .unwrap_or(0);
        let mut added: i128 = 0;

        for rfid in rfid_hashes.iter() {
            let pkey = DataKey::Parcel(rfid.clone());
            let mut parcel: Parcel = env
                .storage()
                .persistent()
                .get(&pkey)
                .ok_or(Error::ParcelNotFound)?;
            if parcel.state != ParcelState::Assigned {
                return Err(Error::InvalidParcelState);
            }
            if parcel.fineness_per_10k < MIN_BACKING_FINENESS_BPS {
                return Err(Error::UnrefinedGoldNotEligible);
            }

            parcel.state = ParcelState::Locked;
            parcel.evidence_sha256 = issuance_act_sha256.clone();
            env.storage().persistent().set(&pkey, &parcel);
            env.storage().persistent().extend_ttl(
                &pkey,
                TTL_THRESHOLD_LEDGERS,
                TTL_EXTEND_TO_LEDGERS,
            );

            total_locked = total_locked
                .checked_add(parcel.pure_ug)
                .ok_or(Error::Overflow)?;
            added = added.checked_add(parcel.pure_ug).ok_or(Error::Overflow)?;

            ParcelEventAnchored {
                rfid_hash: rfid,
                event_type: 2,
                evidence_sha256: issuance_act_sha256.clone(),
                pure_ug: parcel.pure_ug,
            }
            .publish(&env);
        }

        env.storage()
            .instance()
            .set(&DataKey::TotalLockedPureUg, &total_locked);
        Self::assert_external_por_cap(&env, total_locked)?;
        Self::extend_instance_ttl(&env);

        Ok(added)
    }

    /// Step 4 (atomic redemption): callable only by GlgSacController after GLG is burned.
    pub fn unlock_for_redemption(
        env: Env,
        rfid_hash: BytesN<32>,
        redeemer: Address,
        resulting_total_backed_ug: i128,
    ) -> Result<i128, Error> {
        when_not_paused(&env);
        if resulting_total_backed_ug < 0 {
            return Err(Error::InvalidAmount);
        }

        let controller: Address = env
            .storage()
            .instance()
            .get(&DataKey::GlgController)
            .ok_or(Error::UnauthorizedController)?;
        controller.require_auth();

        let pkey = DataKey::Parcel(rfid_hash.clone());
        let mut parcel: Parcel = env
            .storage()
            .persistent()
            .get(&pkey)
            .ok_or(Error::ParcelNotFound)?;
        if parcel.state != ParcelState::Locked {
            return Err(Error::InvalidParcelState);
        }

        let total_locked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalLockedPureUg)
            .unwrap_or(0);
        let next_locked = total_locked
            .checked_sub(parcel.pure_ug)
            .ok_or(Error::Underflow)?;
        if next_locked < resulting_total_backed_ug {
            return Err(Error::ReserveInvariantBreached);
        }

        parcel.state = ParcelState::InRedemption;
        env.storage().persistent().set(&pkey, &parcel);
        env.storage()
            .persistent()
            .extend_ttl(&pkey, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        env.storage()
            .instance()
            .set(&DataKey::TotalLockedPureUg, &next_locked);
        Self::extend_instance_ttl(&env);

        let _ = redeemer;
        ParcelEventAnchored {
            rfid_hash,
            event_type: 3,
            evidence_sha256: parcel.evidence_sha256,
            pure_ug: parcel.pure_ug,
        }
        .publish(&env);

        Ok(parcel.pure_ug)
    }

    /// Step 5: the custodian confirms physical delivery of the bar with a signed receipt.
    pub fn confirm_physical_delivery(
        env: Env,
        custodian: Address,
        rfid_hash: BytesN<32>,
        signed_acta_sha256: BytesN<32>,
    ) -> Result<(), Error> {
        custodian.require_auth();
        ensure_role(&env, &ROLE_CUSTODIAN, &custodian);
        if Self::is_zero_bytes(&env, &signed_acta_sha256) {
            return Err(Error::InvalidAmount);
        }

        let pkey = DataKey::Parcel(rfid_hash.clone());
        let mut parcel: Parcel = env
            .storage()
            .persistent()
            .get(&pkey)
            .ok_or(Error::ParcelNotFound)?;
        if parcel.state != ParcelState::InRedemption {
            return Err(Error::InvalidParcelState);
        }

        parcel.state = ParcelState::Delivered;
        parcel.evidence_sha256 = signed_acta_sha256.clone();
        env.storage().persistent().set(&pkey, &parcel);
        env.storage()
            .persistent()
            .extend_ttl(&pkey, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        Self::extend_instance_ttl(&env);

        ParcelEventAnchored {
            rfid_hash,
            event_type: 4,
            evidence_sha256: signed_acta_sha256,
            pure_ug: parcel.pure_ug,
        }
        .publish(&env);

        Ok(())
    }

    /// Records an independent physical count that caps issuance at the audited ceiling.
    pub fn attest_external_por(
        env: Env,
        auditor: Address,
        audited_vault_pure_ug: i128,
        audit_report_sha256: BytesN<32>,
    ) -> Result<(), Error> {
        auditor.require_auth();
        ensure_role(&env, &ROLE_AUDITOR, &auditor);
        if audited_vault_pure_ug <= 0 || Self::is_zero_bytes(&env, &audit_report_sha256) {
            return Err(Error::InvalidAmount);
        }

        let now = env.ledger().timestamp();
        env.storage()
            .instance()
            .set(&DataKey::ExternalAuditedPorUg, &audited_vault_pure_ug);
        env.storage()
            .instance()
            .set(&DataKey::LastExternalAuditAt, &now);
        Self::extend_instance_ttl(&env);

        ExternalPorAttested {
            audited_vault_pure_ug,
            audit_report_sha256,
            auditor,
            attested_at: now,
        }
        .publish(&env);

        Ok(())
    }

    pub fn set_external_por_enforcement(
        env: Env,
        enabled: bool,
        max_staleness_seconds: u64,
    ) -> Result<(), Error> {
        enforce_admin_auth(&env);
        if max_staleness_seconds < MIN_AUDIT_STALENESS_SECS {
            return Err(Error::InvalidAmount);
        }
        env.storage()
            .instance()
            .set(&DataKey::EnforceExternalPor, &enabled);
        env.storage()
            .instance()
            .set(&DataKey::MaxAuditStalenessSecs, &max_staleness_seconds);
        Self::extend_instance_ttl(&env);
        Ok(())
    }

    /// Anchors the daily official traceability Merkle root on Stellar (0 = CO PTM/RUCOM, 1 = PE SUNAT/REINFO).
    pub fn anchor_daily_traceability_root(
        env: Env,
        operator: Address,
        jurisdiction: u32,
        date_key: u32,
        merkle_root: BytesN<32>,
    ) -> Result<(), Error> {
        when_not_paused(&env);
        operator.require_auth();
        ensure_role(&env, &ROLE_VAULT_OP, &operator);
        if jurisdiction > 1 || !(20240101..=21001231).contains(&date_key) {
            return Err(Error::InvalidJurisdiction);
        }
        if Self::is_zero_bytes(&env, &merkle_root) {
            return Err(Error::InvalidAmount);
        }

        let key = DataKey::TraceRoot(jurisdiction, date_key);
        env.storage().persistent().set(&key, &merkle_root);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        Self::extend_instance_ttl(&env);

        DailyTraceabilityRootAnchored {
            jurisdiction,
            date_key,
            merkle_root,
        }
        .publish(&env);

        Ok(())
    }

    /// Cross-contract check executed by GlgSacController before every mint.
    pub fn assert_mint_capacity(env: Env, required_total_backed_ug: i128) -> Result<(), Error> {
        when_not_paused(&env);
        if required_total_backed_ug < 0 {
            return Err(Error::InvalidAmount);
        }
        let total_locked: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalLockedPureUg)
            .unwrap_or(0);
        if total_locked < required_total_backed_ug {
            return Err(Error::ReserveInvariantBreached);
        }
        Self::assert_external_por_cap(&env, total_locked)?;
        Self::assert_price_guard_healthy(&env)?;
        Ok(())
    }

    /// Cross-contract check used by redemption flows; fails while the circuit breaker is tripped.
    pub fn assert_redemption_allowed(env: Env) -> Result<(), Error> {
        when_not_paused(&env);
        Self::assert_price_guard_healthy(&env)
    }

    /// Registers an oracle signer allowed to submit XAU/USD quotes.
    pub fn register_oracle(env: Env, oracle: Address) -> Result<(), Error> {
        enforce_admin_auth(&env);
        let mut oracles = Self::oracles(&env);
        if oracles.iter().any(|o| o == oracle) {
            return Err(Error::OracleAlreadyRegistered);
        }
        if oracles.len() >= MAX_ORACLES {
            return Err(Error::TooManyOracles);
        }
        oracles.push_back(oracle.clone());
        env.storage().instance().set(&DataKey::Oracles, &oracles);
        Self::extend_instance_ttl(&env);
        OracleRegistered { oracle }.publish(&env);
        Ok(())
    }

    pub fn remove_oracle(env: Env, oracle: Address) -> Result<(), Error> {
        enforce_admin_auth(&env);
        let oracles = Self::oracles(&env);
        let mut next: Vec<Address> = Vec::new(&env);
        let mut found = false;
        for o in oracles.iter() {
            if o == oracle {
                found = true;
            } else {
                next.push_back(o);
            }
        }
        if !found {
            return Err(Error::OracleNotRegistered);
        }
        env.storage().instance().set(&DataKey::Oracles, &next);
        env.storage()
            .persistent()
            .remove(&DataKey::OracleQuote(oracle.clone()));
        Self::extend_instance_ttl(&env);
        OracleRemoved { oracle }.publish(&env);
        Ok(())
    }

    /// Configures staleness window, tolerated deviation between oracles, and minimum quorum.
    pub fn configure_price_guard(
        env: Env,
        max_staleness_secs: u64,
        max_deviation_bps: u32,
        min_quorum: u32,
    ) -> Result<(), Error> {
        enforce_admin_auth(&env);
        if max_staleness_secs < MIN_ORACLE_STALENESS_SECS
            || max_deviation_bps == 0
            || max_deviation_bps > MAX_ORACLE_DEVIATION_LIMIT_BPS
            || min_quorum == 0
            || min_quorum > MAX_ORACLES
        {
            return Err(Error::InvalidGuardConfig);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxOracleStalenessSecs, &max_staleness_secs);
        env.storage()
            .instance()
            .set(&DataKey::MaxOracleDeviationBps, &max_deviation_bps);
        env.storage()
            .instance()
            .set(&DataKey::MinOracleQuorum, &min_quorum);
        Self::extend_instance_ttl(&env);
        PriceGuardConfigured {
            max_staleness_secs,
            max_deviation_bps,
            min_quorum,
        }
        .publish(&env);
        Ok(())
    }

    /// Records a signed XAU/USD quote (USD per troy ounce, 7 decimals) from a registered oracle.
    pub fn submit_oracle_price(
        env: Env,
        oracle: Address,
        price_e7: i128,
        observed_at: u64,
    ) -> Result<(), Error> {
        oracle.require_auth();
        if !Self::oracles(&env).iter().any(|o| o == oracle) {
            return Err(Error::OracleNotRegistered);
        }
        if price_e7 <= 0 {
            return Err(Error::InvalidPrice);
        }
        let now = env.ledger().timestamp();
        if observed_at > now {
            return Err(Error::FutureTimestamp);
        }
        let key = DataKey::OracleQuote(oracle.clone());
        if let Some(prev) = env.storage().persistent().get::<_, OracleQuote>(&key) {
            if observed_at < prev.observed_at {
                return Err(Error::InvalidPrice);
            }
        }
        let quote = OracleQuote {
            oracle: oracle.clone(),
            price_e7,
            observed_at,
            submitted_at: now,
        };
        env.storage().persistent().set(&key, &quote);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
        Self::extend_instance_ttl(&env);
        OraclePriceSubmitted {
            oracle,
            price_e7,
            observed_at,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns the guarded median XAU/USD price, or the breaker error when quotes are stale or diverged.
    pub fn get_guarded_gold_price(env: Env) -> Result<i128, Error> {
        let status = Self::compute_guard(&env)?;
        Self::guard_error(&status)?;
        Ok(status.median_price_e7)
    }

    pub fn get_price_guard_status(env: Env) -> PriceGuardStatus {
        Self::compute_guard(&env).unwrap_or(PriceGuardStatus {
            state: GuardState::InsufficientQuorum,
            median_price_e7: 0,
            registered_oracles: Self::oracles(&env).len(),
            fresh_oracles: 0,
            max_deviation_bps: Self::max_deviation_bps(&env),
            observed_deviation_bps: 0,
            oldest_fresh_observed_at: 0,
            breaker_tripped: true,
        })
    }

    pub fn get_oracle_quotes(env: Env) -> Vec<OracleQuote> {
        let mut out: Vec<OracleQuote> = Vec::new(&env);
        for o in Self::oracles(&env).iter() {
            if let Some(q) = env
                .storage()
                .persistent()
                .get::<_, OracleQuote>(&DataKey::OracleQuote(o))
            {
                out.push_back(q);
            }
        }
        out
    }

    pub fn get_oracles(env: Env) -> Vec<Address> {
        Self::oracles(&env)
    }

    pub fn get_parcel(env: Env, rfid_hash: BytesN<32>) -> Option<Parcel> {
        env.storage().persistent().get(&DataKey::Parcel(rfid_hash))
    }

    pub fn get_traceability_root(env: Env, jurisdiction: u32, date_key: u32) -> Option<BytesN<32>> {
        env.storage()
            .persistent()
            .get(&DataKey::TraceRoot(jurisdiction, date_key))
    }

    /// Single-call health oracle for integrators. Never reverts: degraded states are reported as flags.
    /// `can_mint` mirrors `assert_mint_capacity` for any positive amount; `can_redeem` mirrors
    /// `assert_redemption_allowed`. Secondary SAC transfers are never gated by this view.
    pub fn get_protocol_health(env: Env) -> ProtocolHealth {
        let paused = Self::is_paused(env.clone());
        let guard = Self::compute_guard(&env).unwrap_or(PriceGuardStatus {
            state: GuardState::InsufficientQuorum,
            median_price_e7: 0,
            registered_oracles: 0,
            fresh_oracles: 0,
            max_deviation_bps: 0,
            observed_deviation_bps: 0,
            oldest_fresh_observed_at: 0,
            breaker_tripped: true,
        });
        let summary = Self::get_reserve_summary(env.clone());
        let locked = summary.total_locked_pure_ug;
        let now = env.ledger().timestamp();
        let por_ok = Self::assert_external_por_cap(&env, locked).is_ok();
        let por_fresh = if summary.enforce_external_por {
            let max_stale: u64 = env
                .storage()
                .instance()
                .get(&DataKey::MaxAuditStalenessSecs)
                .unwrap_or(DEFAULT_AUDIT_STALENESS_SECS);
            summary.last_external_audit_at != 0
                && now.saturating_sub(summary.last_external_audit_at) <= max_stale
        } else {
            true
        };
        let reserves_ok = locked > 0 && por_ok;
        let can_mint = !paused && !guard.breaker_tripped && reserves_ok;
        let can_redeem = !paused && !guard.breaker_tripped;
        ProtocolHealth {
            healthy: can_mint,
            can_mint,
            can_redeem,
            breaker_tripped: guard.breaker_tripped,
            por_fresh,
            locked_pure_ug: locked,
            external_por_ug: summary.external_audited_por_ug,
            median_xau_usd_e6: guard.median_price_e7 / 10,
            timestamp: now,
        }
    }

    pub fn get_reserve_summary(env: Env) -> ReserveSummary {
        ReserveSummary {
            total_locked_pure_ug: env
                .storage()
                .instance()
                .get(&DataKey::TotalLockedPureUg)
                .unwrap_or(0),
            parcel_count: env
                .storage()
                .instance()
                .get(&DataKey::ParcelCount)
                .unwrap_or(0),
            external_audited_por_ug: env
                .storage()
                .instance()
                .get(&DataKey::ExternalAuditedPorUg)
                .unwrap_or(0),
            last_external_audit_at: env
                .storage()
                .instance()
                .get(&DataKey::LastExternalAuditAt)
                .unwrap_or(0),
            enforce_external_por: env
                .storage()
                .instance()
                .get(&DataKey::EnforceExternalPor)
                .unwrap_or(false),
        }
    }

    fn assert_external_por_cap(env: &Env, locked_pure_ug: i128) -> Result<(), Error> {
        let enforce: bool = env
            .storage()
            .instance()
            .get(&DataKey::EnforceExternalPor)
            .unwrap_or(false);
        if !enforce {
            return Ok(());
        }
        let last_audit: u64 = env
            .storage()
            .instance()
            .get(&DataKey::LastExternalAuditAt)
            .unwrap_or(0);
        let max_stale: u64 = env
            .storage()
            .instance()
            .get(&DataKey::MaxAuditStalenessSecs)
            .unwrap_or(DEFAULT_AUDIT_STALENESS_SECS);
        let now = env.ledger().timestamp();
        if last_audit == 0 || now.saturating_sub(last_audit) > max_stale {
            return Err(Error::ExternalPorAuditStale);
        }
        let cap: i128 = env
            .storage()
            .instance()
            .get(&DataKey::ExternalAuditedPorUg)
            .unwrap_or(0);
        if locked_pure_ug > cap {
            return Err(Error::ExternalPorCapExceeded);
        }
        Ok(())
    }

    fn is_zero_bytes(env: &Env, hash: &BytesN<32>) -> bool {
        *hash == BytesN::from_array(env, &[0u8; 32])
    }

    fn oracles(env: &Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::Oracles)
            .unwrap_or(Vec::new(env))
    }

    fn max_deviation_bps(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::MaxOracleDeviationBps)
            .unwrap_or(DEFAULT_ORACLE_DEVIATION_BPS)
    }

    fn guard_error(status: &PriceGuardStatus) -> Result<(), Error> {
        match status.state {
            GuardState::Healthy => Ok(()),
            GuardState::InsufficientQuorum => Err(Error::InsufficientOracleQuorum),
            GuardState::Stale => Err(Error::OraclePriceStale),
            GuardState::Diverged => Err(Error::OracleDeviationExceeded),
        }
    }

    fn assert_price_guard_healthy(env: &Env) -> Result<(), Error> {
        let status = Self::compute_guard(env)?;
        Self::guard_error(&status)
    }

    /// Median of fresh quotes; the breaker trips on missing quorum, staleness, or excess deviation.
    fn compute_guard(env: &Env) -> Result<PriceGuardStatus, Error> {
        let oracles = Self::oracles(env);
        let now = env.ledger().timestamp();
        let max_stale: u64 = env
            .storage()
            .instance()
            .get(&DataKey::MaxOracleStalenessSecs)
            .unwrap_or(DEFAULT_ORACLE_STALENESS_SECS);
        let max_dev = Self::max_deviation_bps(env);
        let quorum: u32 = env
            .storage()
            .instance()
            .get(&DataKey::MinOracleQuorum)
            .unwrap_or(DEFAULT_MIN_ORACLE_QUORUM);

        let mut fresh: Vec<i128> = Vec::new(env);
        let mut oldest: u64 = u64::MAX;
        let mut quoted: u32 = 0;
        for o in oracles.iter() {
            if let Some(q) = env
                .storage()
                .persistent()
                .get::<_, OracleQuote>(&DataKey::OracleQuote(o))
            {
                quoted += 1;
                if now.saturating_sub(q.observed_at) <= max_stale {
                    fresh.push_back(q.price_e7);
                    if q.observed_at < oldest {
                        oldest = q.observed_at;
                    }
                }
            }
        }

        let fresh_count = fresh.len();
        let mut status = PriceGuardStatus {
            state: GuardState::Healthy,
            median_price_e7: 0,
            registered_oracles: oracles.len(),
            fresh_oracles: fresh_count,
            max_deviation_bps: max_dev,
            observed_deviation_bps: 0,
            oldest_fresh_observed_at: if oldest == u64::MAX { 0 } else { oldest },
            breaker_tripped: false,
        };

        if fresh_count < quorum {
            status.state = if quoted >= quorum {
                GuardState::Stale
            } else {
                GuardState::InsufficientQuorum
            };
            status.breaker_tripped = true;
            return Ok(status);
        }

        // Insertion sort over at most MAX_ORACLES quotes.
        let mut sorted: Vec<i128> = Vec::new(env);
        for p in fresh.iter() {
            let mut idx = sorted.len();
            for i in 0..sorted.len() {
                if p < sorted.get(i).unwrap() {
                    idx = i;
                    break;
                }
            }
            sorted.insert(idx, p);
        }
        let n = sorted.len();
        let median = if n % 2 == 1 {
            sorted.get(n / 2).unwrap()
        } else {
            let a = sorted.get(n / 2 - 1).unwrap();
            let b = sorted.get(n / 2).unwrap();
            a.checked_add(b).ok_or(Error::Overflow)? / 2
        };
        status.median_price_e7 = median;

        let lo = sorted.get(0).unwrap();
        let hi = sorted.get(n - 1).unwrap();
        let spread = hi.checked_sub(lo).ok_or(Error::Underflow)?;
        let deviation = spread.checked_mul(10_000).ok_or(Error::Overflow)? / median;
        status.observed_deviation_bps = deviation.min(u32::MAX as i128) as u32;
        if deviation > max_dev as i128 {
            status.state = GuardState::Diverged;
            status.breaker_tripped = true;
        }
        Ok(status)
    }

    fn extend_instance_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD_LEDGERS, TTL_EXTEND_TO_LEDGERS);
    }
}

#[cfg(any(test, feature = "testutils"))]
pub fn seed_healthy_oracles(env: &Env, gov_id: &Address) {
    use soroban_sdk::testutils::Address as _;
    env.mock_all_auths();
    let client = ReserveGovernorClient::new(env, gov_id);
    client.configure_price_guard(
        &u64::MAX,
        &DEFAULT_ORACLE_DEVIATION_BPS,
        &DEFAULT_MIN_ORACLE_QUORUM,
    );
    let now = env.ledger().timestamp();
    for _ in 0..2 {
        let oracle = Address::generate(env);
        client.register_oracle(&oracle);
        client.submit_oracle_price(&oracle, &26_500_000_000i128, &now);
    }
}

#[cfg(test)]
mod audit_tests;
#[cfg(test)]
mod test;

#[cfg(test)]
mod health_tests;
#[cfg(test)]
mod oracle_tests;
