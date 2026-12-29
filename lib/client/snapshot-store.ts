import { fmt, getMessages, type Locale } from "@/lib/i18n";
import type { Snapshot } from "@/lib/snapshot-types";

export const SNAPSHOT_STORAGE_KEY = "geoledger:protocol-snapshot:v2";
export const MAX_CLIENT_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const POLL_INTERVAL_MS = 30_000;
export const RETRY_BACKOFF_MS = [1_000, 2_500, 5_000] as const;

export type ConnectionStatus = "live" | "syncing" | "cached" | "degraded";

export interface StoredSnapshot {
  snapshot: Snapshot;
  savedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/**
 * Structural check for a snapshot restored from browser storage or received from the API.
 * Verifies every field the dashboard, docs, and terminal dereference, so a malformed or
 * tampered payload is discarded instead of crashing the render.
 */
export function isValidSnapshot(value: unknown): value is Snapshot {
  if (!isRecord(value)) return false;
  const { reserves, priceGuard, fees, escrow, vault, contracts, wasmHashes, accounts, balances, transactions } = value;

  if (!isRecord(reserves)) return false;
  if (!isString(reserves.lockedPureUg) || !isString(reserves.circulatingUg) || !isString(reserves.externalAuditedPorUg)) return false;
  if (typeof reserves.parcelCount !== "number") return false;

  if (!isRecord(priceGuard) || !isString(priceGuard.state) || !isString(priceGuard.medianPriceE7)) return false;
  if (!Array.isArray(priceGuard.quotes) || !priceGuard.quotes.every(isRecord)) return false;

  if (!isRecord(fees) || !isString(fees.totalCollectedUg) || typeof fees.transferFeeBps !== "number") return false;
  if (!Array.isArray(fees.buckets) || !fees.buckets.every(isRecord)) return false;

  if (!isRecord(escrow) || !isString(escrow.escrowBalanceUg)) return false;
  if (!Array.isArray(escrow.redemptions) || !escrow.redemptions.every(isRecord)) return false;

  if (!isRecord(vault) || !isRecord(vault.traceability)) return false;

  if (!isRecord(contracts) || !isRecord(wasmHashes) || !isRecord(accounts) || !isRecord(balances)) return false;
  if (!Array.isArray(transactions) || !transactions.every(isRecord)) return false;

  const { health, mintRateLimit } = value;
  if (!isRecord(health) || typeof health.healthy !== "boolean" || typeof health.canMint !== "boolean") return false;
  if (typeof health.canRedeem !== "boolean" || typeof health.breakerTripped !== "boolean" || typeof health.porFresh !== "boolean") return false;
  if (!isString(health.lockedPureUg) || !isString(health.externalPorUg) || !isString(health.medianXauUsdE6)) return false;
  if (!isRecord(mintRateLimit) || typeof mintRateLimit.paused !== "boolean") return false;
  if (!isString(mintRateLimit.maxDailyMintUg) || !isString(mintRateLimit.mintedInWindowUg) || !isString(mintRateLimit.remainingUg)) return false;
  if (value.ledger !== null && typeof value.ledger !== "number") return false;
  if (value.meta !== undefined) {
    if (!isRecord(value.meta)) return false;
    if (value.meta.ledger !== undefined && value.meta.ledger !== null && typeof value.meta.ledger !== "number") return false;
  }
  return true;
}

export function readStoredSnapshot(storage?: Pick<Storage, "getItem"> | null, now = Date.now()): StoredSnapshot | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return null;
    const raw = store.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.savedAt !== "number" || !Number.isFinite(parsed.savedAt)) return null;
    if (!isValidSnapshot(parsed.snapshot)) return null;
    // Reject expired entries and timestamps set implausibly far in the future.
    if (now - parsed.savedAt > MAX_CLIENT_CACHE_AGE_MS || parsed.savedAt - now > MAX_CLOCK_SKEW_MS) return null;
    return { snapshot: parsed.snapshot, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function writeStoredSnapshot(snapshot: Snapshot, storage?: Pick<Storage, "setItem"> | null, now = Date.now()): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return;
    store.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify({ snapshot, savedAt: now }));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function formatRelativeTime(isoOrMs: string | number | null, nowMs = Date.now(), locale: Locale = "en"): string {
  if (isoOrMs == null) return "—";
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ts)) return "—";
  const t = getMessages(locale).status;
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return t.justNow;
  if (diffSec < 60) return fmt(t.secondsAgo, { n: diffSec });
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return fmt(t.minutesAgo, { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return fmt(t.hoursAgo, { n: diffHr });
  return fmt(t.daysAgo, { n: Math.floor(diffHr / 24) });
}

export function formatExactClock(isoOrMs: string | number | null): string {
  if (isoOrMs == null) return "";
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ts)) return "";
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
