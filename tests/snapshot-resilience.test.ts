import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadCachedSnapshot, resetSnapshotCacheForTests, SNAPSHOT_FRESH_TTL_MS, type Snapshot } from "@/lib/server/snapshot";
import {
  formatRelativeTime,
  MAX_CLIENT_CACHE_AGE_MS,
  readStoredSnapshot,
  SNAPSHOT_STORAGE_KEY,
  writeStoredSnapshot,
} from "@/lib/client/snapshot-store";
import { ACCOUNTS, CONTRACTS, GLG_ISSUER, NETWORK_LABEL, WASM_HASHES } from "@/lib/deployment";

function makeSnapshot(ledger = 987654): Snapshot {
  const now = new Date().toISOString();
  return {
    network: NETWORK_LABEL,
    fetchedAt: now,
    ledger,
    meta: {
      status: "live",
      syncedAt: now,
      latencyMs: 88,
      ledger,
      rpcHealthy: true,
      horizonHealthy: true,
      contractsCount: Object.keys(CONTRACTS).length,
    },
    contracts: CONTRACTS,
    wasmHashes: WASM_HASHES,
    accounts: ACCOUNTS,
    issuer: GLG_ISSUER,
    reserves: {
      lockedPureUg: "999999990",
      parcelCount: 1,
      externalAuditedPorUg: "1000000000",
      enforceExternalPor: true,
      lastExternalAuditAt: 1735430000,
      circulatingUg: "480000000",
      paused: false,
      solvencyRatio: "208.33%",
    },
    priceGuard: {
      state: "Healthy",
      medianPriceE7: "26500000000",
      registeredOracles: 3,
      freshOracles: 3,
      maxDeviationBps: 200,
      observedDeviationBps: 12,
      breakerTripped: false,
      quotes: [],
    },
    fees: { transferFeeBps: 25, totalCollectedUg: "1200000", buckets: [] },
    escrow: {
      totalRequests: 1,
      pendingCount: 1,
      fulfilledCount: 0,
      cancelledCount: 0,
      pendingUg: "2000000",
      fulfilledUg: "0",
      escrowBalanceUg: "2000000",
      timelockSecs: 86400,
      redemptions: [],
    },
    vault: {
      rfidHash: "aa",
      serialHash: "bb",
      vaultId: "cc",
      originLotId: "dd",
      evidenceSha256: "ee",
      grossUg: "1000000000",
      pureUg: "999999990",
      finenessPer10k: 9999,
      state: "Locked in vault",
      traceability: { jurisdiction: "Antioquia", dateKey: 20261229, merkleRoot: null, anchorTx: "" },
    },
    balances: { treasury: "100" },
    transactions: [],
  };
}

function makeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
}

describe("loadCachedSnapshot (KV stale-while-revalidate)", () => {
  beforeEach(() => {
    resetSnapshotCacheForTests();
    globalThis.__GEOLEDGER_ENV__ = undefined;
  });

  afterEach(() => {
    resetSnapshotCacheForTests();
    globalThis.__GEOLEDGER_ENV__ = undefined;
    vi.restoreAllMocks();
  });

  it("caches live snapshots in KV and serves fresh reads without hitting RPC again", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    const fetcher = vi.fn(async () => makeSnapshot(1001));

    const first = await loadCachedSnapshot({ fetcher });
    expect(first.ledger).toBe(1001);
    expect(first.meta?.status).toBe("live");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(kv.put).toHaveBeenCalledTimes(1);

    const second = await loadCachedSnapshot({ fetcher });
    expect(second.ledger).toBe(1001);
    expect(second.meta?.status).toBe("live");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("bypasses fresh cache when forceRefresh is true", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    let seq = 1001;
    const fetcher = vi.fn(async () => makeSnapshot(seq++));

    await loadCachedSnapshot({ fetcher });
    const forced = await loadCachedSnapshot({ forceRefresh: true, fetcher });
    expect(forced.ledger).toBe(1002);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("falls back to stale KV snapshot with status cached when RPC fails", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    const stale = makeSnapshot(999);
    kv.store.set("protocol:snapshot:v1", JSON.stringify({ snapshot: stale, storedAt: Date.now() - SNAPSHOT_FRESH_TTL_MS - 5_000 }));

    const fetcher = vi.fn(async () => {
      throw new Error("Testnet RPC 503");
    });

    const res = await loadCachedSnapshot({ fetcher });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.ledger).toBe(999);
    expect(res.meta?.status).toBe("cached");
    expect(res.meta?.rpcHealthy).toBe(false);
  });

  it("throws when both cache is empty and upstream RPC fails", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    const fetcher = vi.fn(async () => {
      throw new Error("RPC down");
    });

    await expect(loadCachedSnapshot({ fetcher })).rejects.toThrow("RPC down");
  });
});

describe("client snapshot-store helpers", () => {
  it("persists and restores valid snapshots within the 24h window", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const snap = makeSnapshot(4242);
    const now = 1_700_000_000_000;

    writeStoredSnapshot(snap, storage, now);
    const restored = readStoredSnapshot(storage, now + 60_000);
    expect(restored?.snapshot.ledger).toBe(4242);

    const expired = readStoredSnapshot(storage, now + MAX_CLIENT_CACHE_AGE_MS + 1);
    expect(expired).toBeNull();
  });

  it("returns null on malformed storage payloads", () => {
    const storage = {
      getItem: (k: string) => (k === SNAPSHOT_STORAGE_KEY ? "{broken-json" : null),
    };
    expect(readStoredSnapshot(storage)).toBeNull();
  });

  it("formats relative sync timestamps cleanly", () => {
    const base = 1_700_000_100_000;
    expect(formatRelativeTime(base - 2_000, base)).toBe("Just now");
    expect(formatRelativeTime(base - 14_000, base)).toBe("14s ago");
    expect(formatRelativeTime(base - 125_000, base)).toBe("2m ago");
    expect(formatRelativeTime(base - 7_200_000, base)).toBe("2h ago");
    expect(formatRelativeTime(null, base)).toBe("—");
  });
});
