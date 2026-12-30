import { Config, Horizon, nativeToScVal } from "@stellar/stellar-sdk";
import {
  ACCOUNTS,
  CONTRACTS,
  GLG_ISSUER,
  HORIZON_URL,
  NETWORK_LABEL,
  PILOT_PARCEL,
  TRACEABILITY,
  TRANSACTIONS,
  WASM_HASHES,
} from "@/lib/deployment";
import { bytesToHex, toBigInt } from "@/lib/format";
import { withTimeout } from "@/lib/errors";
import { runtimeEnv, type KVLike } from "./env";
import { simulateRead } from "./simulate";

type Rec = Record<string, unknown>;

const GUARD_STATES = ["Healthy", "Insufficient quorum", "Stale quotes", "Oracle divergence"];
const PARCEL_STATES = ["", "Scanned", "Assigned", "Locked in vault", "In redemption", "Delivered", "Refined"];
const SETTLEMENT = ["Physical delivery", "USDC settlement"];
const REDEMPTION_STATUS = ["Pending", "Fulfilled", "Cancelled"];

const SNAPSHOT_KV_KEY = "protocol:snapshot:v2";
export const SNAPSHOT_FRESH_TTL_MS = 15_000;
/** Minimum age of the cached snapshot before `?refresh=1` triggers another upstream load. */
export const SNAPSHOT_FORCE_REFRESH_COOLDOWN_MS = 8_000;
const SNAPSHOT_STALE_TTL_SECS = 86_400;
const HORIZON_TIMEOUT_MS = 8_000;
const LEDGER_TIMEOUT_MS = 8_000;

export interface RedemptionView {
  id: number;
  user: string;
  amountUg: string;
  settlement: string;
  status: string;
  requestedAt: number;
  expiresAt: number;
  settledAt: number;
  receiptHash: string | null;
}

export interface SnapshotConnectionMeta {
  status: "live" | "cached";
  syncedAt: string;
  latencyMs: number;
  ledger: number | null;
  rpcHealthy: boolean;
  horizonHealthy: boolean;
  contractsCount: number;
}

export interface Snapshot {
  network: string;
  fetchedAt: string;
  ledger: number | null;
  meta?: SnapshotConnectionMeta;
  contracts: typeof CONTRACTS;
  wasmHashes: typeof WASM_HASHES;
  accounts: typeof ACCOUNTS;
  issuer: string;
  reserves: {
    lockedPureUg: string;
    parcelCount: number;
    externalAuditedPorUg: string;
    enforceExternalPor: boolean;
    lastExternalAuditAt: number;
    circulatingUg: string;
    paused: boolean;
    solvencyRatio: string;
  };
  priceGuard: {
    state: string;
    medianPriceE7: string;
    registeredOracles: number;
    freshOracles: number;
    maxDeviationBps: number;
    observedDeviationBps: number;
    breakerTripped: boolean;
    quotes: { oracle: string; priceE7: string; observedAt: number }[];
  };
  fees: {
    transferFeeBps: number;
    totalCollectedUg: string;
    buckets: { key: string; label: string; shareBps: number; amountUg: string }[];
  };
  escrow: {
    totalRequests: number;
    pendingCount: number;
    fulfilledCount: number;
    cancelledCount: number;
    pendingUg: string;
    fulfilledUg: string;
    escrowBalanceUg: string;
    timelockSecs: number;
    redemptions: RedemptionView[];
  };
  vault: {
    rfidHash: string;
    serialHash: string;
    vaultId: string;
    originLotId: string;
    evidenceSha256: string;
    grossUg: string;
    pureUg: string;
    finenessPer10k: number;
    state: string;
    traceability: {
      jurisdiction: string;
      dateKey: number;
      merkleRoot: string | null;
      anchorTx: string;
    };
  };
  health: ProtocolHealthView;
  mintRateLimit: MintRateLimitView;
  balances: Record<string, string>;
  transactions: { step: string; hash: string; source: string }[];
}

/** Live `get_protocol_health()` view exposed to downstream DeFi integrators. */
export interface ProtocolHealthView {
  healthy: boolean;
  canMint: boolean;
  canRedeem: boolean;
  breakerTripped: boolean;
  porFresh: boolean;
  lockedPureUg: string;
  externalPorUg: string;
  medianXauUsdE6: string;
  timestamp: number;
}

/** Live `get_mint_rate_limit()` plus the controller emergency pause flag. */
export interface MintRateLimitView {
  maxDailyMintUg: string;
  mintedInWindowUg: string;
  remainingUg: string;
  windowStartTs: number;
  windowSeconds: number;
  paused: boolean;
}

interface CachedRecord {
  snapshot: Snapshot;
  storedAt: number;
}

let memoryCache: CachedRecord | null = null;

/** Clears the in-isolate snapshot cache (used by tests). */
export function resetSnapshotCacheForTests(): void {
  memoryCache = null;
  inFlightLive = null;
}

function ratio(locked: bigint, circulating: bigint): string {
  if (circulating === 0n) return "n/a";
  const hundredths = (locked * 10_000n) / circulating;
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}%`;
}

async function glgBalances(): Promise<{ balances: Record<string, string>; healthy: boolean }> {
  Config.setTimeout(HORIZON_TIMEOUT_MS);
  const horizon = new Horizon.Server(HORIZON_URL);
  const names = ["treasury", "fee_pool", "demo_user", "demo_merchant"] as const;
  const out: Record<string, string> = {};
  let okCount = 0;

  await Promise.all(
    names.map(async (name) => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const account = await withTimeout(horizon.loadAccount(ACCOUNTS[name]), HORIZON_TIMEOUT_MS);
          const line = account.balances.find(
            (b) => "asset_code" in b && b.asset_code === "GLG" && "asset_issuer" in b && b.asset_issuer === GLG_ISSUER,
          );
          out[name] = line?.balance ?? "0";
          okCount += 1;
          return;
        } catch {
          if (attempt < 2) await new Promise((r) => setTimeout(r, 200));
        }
      }
      out[name] = "unavailable";
    }),
  );

  return { balances: out, healthy: okCount > 0 };
}

async function fetchLatestLedger(): Promise<number | null> {
  try {
    const { server } = await import("./simulate");
    const info = await withTimeout(server.getLatestLedger(), LEDGER_TIMEOUT_MS);
    return info.sequence;
  } catch {
    return null;
  }
}

export async function loadSnapshot(): Promise<Snapshot> {
  const startedAt = Date.now();
  const parcelArg = nativeToScVal(Buffer.from(PILOT_PARCEL.rfidHash, "hex"), { type: "bytes" });
  const [reserve, guard, quotes, supply, fees, schedule, stats, redemptions, parcel, root, balanceResult, ledger, health, rateLimit, paused] = await Promise.all([
    simulateRead<Rec>(CONTRACTS.reserveGovernor, "get_reserve_summary"),
    simulateRead<Rec>(CONTRACTS.reserveGovernor, "get_price_guard_status"),
    simulateRead<Rec[]>(CONTRACTS.reserveGovernor, "get_oracle_quotes"),
    simulateRead<unknown[]>(CONTRACTS.glgSacController, "get_supply_state"),
    simulateRead<Rec>(CONTRACTS.glgSacController, "get_fee_pool_accounting"),
    simulateRead<unknown[]>(CONTRACTS.glgSacController, "get_fee_schedule"),
    simulateRead<Rec>(CONTRACTS.redemptionEscrow, "get_escrow_stats"),
    simulateRead<Rec[]>(CONTRACTS.redemptionEscrow, "list_redemptions", [
      nativeToScVal(1n, { type: "u64" }),
      nativeToScVal(50, { type: "u32" }),
    ]),
    simulateRead<Rec | null>(CONTRACTS.reserveGovernor, "get_parcel", [parcelArg]),
    simulateRead<Uint8Array | null>(CONTRACTS.reserveGovernor, "get_traceability_root", [
      nativeToScVal(TRACEABILITY.jurisdiction, { type: "u32" }),
      nativeToScVal(TRACEABILITY.dateKey, { type: "u32" }),
    ]),
    glgBalances(),
    fetchLatestLedger(),
    simulateRead<Rec>(CONTRACTS.reserveGovernor, "get_protocol_health"),
    simulateRead<Rec>(CONTRACTS.glgSacController, "get_mint_rate_limit"),
    simulateRead<boolean>(CONTRACTS.glgSacController, "is_paused"),
  ]);

  const fetchedAt = new Date().toISOString();
  const latencyMs = Math.max(1, Date.now() - startedAt);
  const locked = toBigInt(reserve.total_locked_pure_ug);
  const circulating = toBigInt(supply[1]);
  const bucket = (key: string, label: string, shareBps: number, field: string) => ({
    key,
    label,
    shareBps,
    amountUg: toBigInt(fees[field]).toString(),
  });

  return {
    network: NETWORK_LABEL,
    fetchedAt,
    ledger,
    meta: {
      status: "live",
      syncedAt: fetchedAt,
      latencyMs,
      ledger,
      rpcHealthy: true,
      horizonHealthy: balanceResult.healthy,
      contractsCount: Object.keys(CONTRACTS).length,
    },
    contracts: CONTRACTS,
    wasmHashes: WASM_HASHES,
    accounts: ACCOUNTS,
    issuer: GLG_ISSUER,
    reserves: {
      lockedPureUg: locked.toString(),
      parcelCount: Number(reserve.parcel_count),
      externalAuditedPorUg: toBigInt(reserve.external_audited_por_ug).toString(),
      enforceExternalPor: Boolean(reserve.enforce_external_por),
      lastExternalAuditAt: Number(reserve.last_external_audit_at),
      circulatingUg: circulating.toString(),
      paused: Boolean(paused),
      solvencyRatio: ratio(locked, circulating),
    },
    priceGuard: {
      state: GUARD_STATES[Number(guard.state)] ?? "Unknown",
      medianPriceE7: toBigInt(guard.median_price_e7).toString(),
      registeredOracles: Number(guard.registered_oracles),
      freshOracles: Number(guard.fresh_oracles),
      maxDeviationBps: Number(guard.max_deviation_bps),
      observedDeviationBps: Number(guard.observed_deviation_bps),
      breakerTripped: Boolean(guard.breaker_tripped),
      quotes: (quotes ?? []).map((q) => ({
        oracle: String(q.oracle),
        priceE7: toBigInt(q.price_e7).toString(),
        observedAt: Number(q.observed_at),
      })),
    },
    fees: {
      // get_fee_schedule returns (ramp, transfer, card, redemption); the managed P2P fee is index 1.
      transferFeeBps: Number(schedule[1]),
      totalCollectedUg: toBigInt(fees.total_collected_ug).toString(),
      buckets: [
        bucket("holders", "Holders", 2_000, "holders_20_ug"),
        bucket("velocity", "Velocity", 1_000, "velocity_10_ug"),
        bucket("producers", "Producers", 1_000, "producers_10_ug"),
        bucket("merchants", "Merchants", 1_000, "merchants_10_ug"),
        bucket("operations", "Operations", 5_000, "operations_50_ug"),
      ],
    },
    escrow: {
      totalRequests: Number(stats.total_requests),
      pendingCount: Number(stats.pending_count),
      fulfilledCount: Number(stats.fulfilled_count),
      cancelledCount: Number(stats.cancelled_count),
      pendingUg: toBigInt(stats.pending_ug).toString(),
      fulfilledUg: toBigInt(stats.fulfilled_ug).toString(),
      escrowBalanceUg: toBigInt(stats.escrow_balance_ug).toString(),
      timelockSecs: Number(stats.timelock_secs),
      redemptions: (redemptions ?? []).map((r) => {
        const receipt = bytesToHex(r.receipt_hash);
        return {
          id: Number(r.id),
          user: String(r.user),
          amountUg: toBigInt(r.amount_ug).toString(),
          settlement: SETTLEMENT[Number(r.settlement_mode)] ?? "Unknown",
          status: REDEMPTION_STATUS[Number(r.status)] ?? "Unknown",
          requestedAt: Number(r.requested_at),
          expiresAt: Number(r.expires_at),
          settledAt: Number(r.settled_at),
          receiptHash: /^0+$/.test(receipt) ? null : receipt,
        };
      }),
    },
    vault: {
      rfidHash: parcel ? bytesToHex(parcel.rfid_hash) : PILOT_PARCEL.rfidHash,
      serialHash: parcel ? bytesToHex(parcel.serial_hash) : "",
      vaultId: parcel ? bytesToHex(parcel.vault_id) : PILOT_PARCEL.vaultId,
      originLotId: parcel ? bytesToHex(parcel.origin_lot_id) : "",
      evidenceSha256: parcel ? bytesToHex(parcel.evidence_sha256) : "",
      grossUg: parcel ? toBigInt(parcel.gross_ug).toString() : PILOT_PARCEL.grossUg,
      pureUg: parcel ? toBigInt(parcel.pure_ug).toString() : PILOT_PARCEL.pureUg,
      finenessPer10k: parcel ? Number(parcel.fineness_per_10k) : PILOT_PARCEL.finenessPer10k,
      state: parcel ? (PARCEL_STATES[Number(parcel.state)] ?? "Unknown") : "Unknown",
      traceability: {
        jurisdiction: TRACEABILITY.jurisdictionLabel,
        dateKey: TRACEABILITY.dateKey,
        merkleRoot: root ? bytesToHex(root) : null,
        anchorTx: TRACEABILITY.anchorTx,
      },
    },
    health: {
      healthy: Boolean(health.healthy),
      canMint: Boolean(health.can_mint),
      canRedeem: Boolean(health.can_redeem),
      breakerTripped: Boolean(health.breaker_tripped),
      porFresh: Boolean(health.por_fresh),
      lockedPureUg: toBigInt(health.locked_pure_ug).toString(),
      externalPorUg: toBigInt(health.external_por_ug).toString(),
      medianXauUsdE6: toBigInt(health.median_xau_usd_e6).toString(),
      timestamp: Number(health.timestamp),
    },
    mintRateLimit: {
      maxDailyMintUg: toBigInt(rateLimit.max_daily_mint_ug).toString(),
      mintedInWindowUg: toBigInt(rateLimit.minted_in_window_ug).toString(),
      remainingUg: (toBigInt(rateLimit.max_daily_mint_ug) - toBigInt(rateLimit.minted_in_window_ug)).toString(),
      windowStartTs: Number(rateLimit.window_start_ts),
      windowSeconds: Number(rateLimit.window_seconds),
      paused: Boolean(paused),
    },
    balances: balanceResult.balances,
    transactions: TRANSACTIONS.map((t) => ({ step: t.step, hash: t.hash, source: t.source ?? "" })),
  };
}

function parseCachedRecord(raw: string | null): CachedRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedRecord>;
    if (!parsed || typeof parsed.storedAt !== "number" || !parsed.snapshot || typeof parsed.snapshot !== "object") {
      return null;
    }
    return { snapshot: parsed.snapshot as Snapshot, storedAt: parsed.storedAt };
  } catch {
    return null;
  }
}

function withCachedMeta(snapshot: Snapshot, status: "live" | "cached", rpcHealthy: boolean, latencyMs: number): Snapshot {
  const prev = snapshot.meta;
  return {
    ...snapshot,
    meta: {
      status,
      syncedAt: prev?.syncedAt ?? snapshot.fetchedAt,
      latencyMs,
      ledger: snapshot.ledger,
      rpcHealthy,
      horizonHealthy: prev?.horizonHealthy ?? true,
      contractsCount: prev?.contractsCount ?? Object.keys(CONTRACTS).length,
    },
  };
}

let inFlightLive: Promise<Snapshot> | null = null;

/**
 * Loads the protocol snapshot from Stellar Testnet and stores it in the L1 memory cache and GUARD_KV.
 * Concurrent callers in the same isolate share one upstream load.
 */
function refreshLive(
  fetcher: () => Promise<Snapshot>,
  kv: KVLike | undefined,
  staleCandidate: CachedRecord | null,
  startedAt: number,
): Promise<Snapshot> {
  if (inFlightLive) return inFlightLive;
  const task = (async () => {
    try {
      const live = await fetcher();
      const record: CachedRecord = { snapshot: live, storedAt: Date.now() };
      memoryCache = record;
      if (kv) {
        await kv.put(SNAPSHOT_KV_KEY, JSON.stringify(record), { expirationTtl: SNAPSHOT_STALE_TTL_SECS }).catch(() => {});
      }
      return live;
    } catch (err) {
      if (staleCandidate) {
        return withCachedMeta(staleCandidate.snapshot, "cached", false, Math.max(1, Date.now() - startedAt));
      }
      throw err;
    }
  })().finally(() => {
    if (inFlightLive === task) inFlightLive = null;
  });
  inFlightLive = task;
  return task;
}

/**
 * Loads the protocol snapshot with L1 memory + GUARD_KV stale-while-revalidate caching.
 * Serves fresh KV/memory snapshots within 15s, and falls back to the last real on-chain
 * snapshot (marked status: "cached") if Stellar Testnet RPC temporarily fails.
 * A forced refresh (`?refresh=1`) bypasses the fresh window only when the cached snapshot is
 * older than the cooldown, so repeated forced refreshes cannot amplify load on Testnet RPC.
 */
export async function loadCachedSnapshot(
  options: { forceRefresh?: boolean; fetcher?: () => Promise<Snapshot> } = {},
): Promise<Snapshot> {
  const { forceRefresh = false, fetcher = loadSnapshot } = options;
  const startedAt = Date.now();
  const now = startedAt;
  const env = await runtimeEnv();
  const kv = env.GUARD_KV;
  const maxAgeMs = forceRefresh ? SNAPSHOT_FORCE_REFRESH_COOLDOWN_MS : SNAPSHOT_FRESH_TTL_MS;

  let staleCandidate: CachedRecord | null = memoryCache;

  if (memoryCache && now - memoryCache.storedAt < maxAgeMs) {
    return withCachedMeta(memoryCache.snapshot, "live", true, Math.max(1, Date.now() - startedAt));
  }

  if (kv) {
    try {
      const fromKv = parseCachedRecord(await kv.get(SNAPSHOT_KV_KEY));
      if (fromKv) {
        if (!staleCandidate || fromKv.storedAt > staleCandidate.storedAt) staleCandidate = fromKv;
        if (now - fromKv.storedAt < maxAgeMs) {
          memoryCache = fromKv;
          return withCachedMeta(fromKv.snapshot, "live", true, Math.max(1, Date.now() - startedAt));
        }
      }
    } catch {
      // Proceed to live fetch when KV read fails.
    }
  }

  return refreshLive(fetcher, kv, staleCandidate, startedAt);
}
