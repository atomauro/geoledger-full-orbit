import { Config, Horizon } from "@stellar/stellar-sdk";
import { nativeToScVal } from "@stellar/stellar-sdk";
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
import { simulateRead } from "./simulate";
import { withTimeout } from "@/lib/errors";

type Rec = Record<string, unknown>;

const GUARD_STATES = ["Healthy", "Insufficient quorum", "Stale quotes", "Oracle divergence"];
const PARCEL_STATES = ["", "Scanned", "Assigned", "Locked in vault", "In redemption", "Delivered", "Refined"];
const SETTLEMENT = ["Physical delivery", "USDC settlement"];
const REDEMPTION_STATUS = ["Pending", "Fulfilled", "Cancelled"];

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

export interface Snapshot {
  network: string;
  fetchedAt: string;
  ledger: number | null;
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
  balances: Record<string, string>;
  transactions: { step: string; hash: string; source: string }[];
}

function ratio(locked: bigint, circulating: bigint): string {
  if (circulating === 0n) return "n/a";
  const hundredths = (locked * 10_000n) / circulating;
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}%`;
}

async function glgBalances(): Promise<Record<string, string>> {
  Config.setTimeout(20_000);
  const horizon = new Horizon.Server(HORIZON_URL);
  const names = ["treasury", "fee_pool", "demo_user", "demo_merchant"] as const;
  const out: Record<string, string> = {};
  await Promise.all(
    names.map(async (name) => {
      try {
        const account = await withTimeout(horizon.loadAccount(ACCOUNTS[name]), 20_000);
        const line = account.balances.find(
          (b) => "asset_code" in b && b.asset_code === "GLG" && "asset_issuer" in b && b.asset_issuer === GLG_ISSUER,
        );
        out[name] = line?.balance ?? "0";
      } catch {
        out[name] = "unavailable";
      }
    }),
  );
  return out;
}

export async function loadSnapshot(): Promise<Snapshot> {
  const parcelArg = nativeToScVal(Buffer.from(PILOT_PARCEL.rfidHash, "hex"), { type: "bytes" });
  const [reserve, guard, quotes, supply, fees, schedule, stats, redemptions, parcel, root, balances] = await Promise.all([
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
  ]);

  let ledger: number | null = null;
  try {
    const { server } = await import("./simulate");
    ledger = (await server.getLatestLedger()).sequence;
  } catch {
    ledger = null;
  }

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
    fetchedAt: new Date().toISOString(),
    ledger,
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
      paused: Boolean(supply[2]),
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
      transferFeeBps: Number(schedule[1]),
      totalCollectedUg: toBigInt(fees.total_collected_ug).toString(),
      buckets: [
        bucket("holders", "Holders", 2000, "holders_20_ug"),
        bucket("velocity", "Velocity", 1000, "velocity_10_ug"),
        bucket("producers", "Producers", 1000, "producers_10_ug"),
        bucket("merchants", "Merchants", 1000, "merchants_10_ug"),
        bucket("operations", "Operations", 5000, "operations_50_ug"),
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
    balances,
    transactions: TRANSACTIONS.map((t) => ({ step: t.step, hash: t.hash, source: t.source ?? "" })),
  };
}
