import type { Snapshot } from "@/lib/snapshot-types";

export const SNAPSHOT_STORAGE_KEY = "geoledger:protocol-snapshot:v1";
export const MAX_CLIENT_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
export const POLL_INTERVAL_MS = 30_000;
export const RETRY_BACKOFF_MS = [1_000, 2_500, 5_000] as const;

export type ConnectionStatus = "live" | "syncing" | "cached" | "degraded";

interface StoredSnapshot {
  snapshot: Snapshot;
  savedAt: number;
}

function isValidSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<Snapshot>;
  return Boolean(
    s.reserves &&
      typeof s.reserves.lockedPureUg === "string" &&
      s.priceGuard &&
      s.fees &&
      s.escrow &&
      s.vault &&
      s.contracts,
  );
}

export function readStoredSnapshot(storage?: Pick<Storage, "getItem"> | null, now = Date.now()): StoredSnapshot | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return null;
    const raw = store.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSnapshot>;
    if (!parsed || typeof parsed.savedAt !== "number" || !isValidSnapshot(parsed.snapshot)) return null;
    if (now - parsed.savedAt > MAX_CLIENT_CACHE_AGE_MS) return null;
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

export function formatRelativeTime(isoOrMs: string | number | null, nowMs = Date.now()): string {
  if (isoOrMs == null) return "—";
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ts)) return "—";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function formatExactClock(isoOrMs: string | number | null): string {
  if (isoOrMs == null) return "";
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ts)) return "";
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
