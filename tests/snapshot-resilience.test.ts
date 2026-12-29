import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadCachedSnapshot,
  resetSnapshotCacheForTests,
  SNAPSHOT_FORCE_REFRESH_COOLDOWN_MS,
  SNAPSHOT_FRESH_TTL_MS,
  type Snapshot,
} from "@/lib/server/snapshot";
import {
  formatRelativeTime,
  MAX_CLIENT_CACHE_AGE_MS,
  isValidSnapshot,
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
    health: {
      healthy: true,
      canMint: true,
      canRedeem: true,
      breakerTripped: false,
      porFresh: true,
      lockedPureUg: "999999990",
      externalPorUg: "1000000000",
      medianXauUsdE6: "2650200000",
      timestamp: 1798578561,
    },
    mintRateLimit: {
      maxDailyMintUg: "1000000000",
      mintedInWindowUg: "500000000",
      remainingUg: "500000000",
      windowStartTs: 1798578341,
      windowSeconds: 86400,
      paused: false,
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

  it("honors forceRefresh once the cached snapshot is older than the cooldown", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    let seq = 1001;
    const fetcher = vi.fn(async () => makeSnapshot(seq++));

    await loadCachedSnapshot({ fetcher });
    kv.store.set(
      "protocol:snapshot:v2",
      JSON.stringify({ snapshot: makeSnapshot(1001), storedAt: Date.now() - SNAPSHOT_FORCE_REFRESH_COOLDOWN_MS - 1_000 }),
    );
    resetSnapshotCacheForTests();
    const forced = await loadCachedSnapshot({ forceRefresh: true, fetcher });
    expect(forced.ledger).toBe(1002);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("serves the cached snapshot when forceRefresh repeats within the cooldown", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    let seq = 2001;
    const fetcher = vi.fn(async () => makeSnapshot(seq++));

    await loadCachedSnapshot({ fetcher });
    for (let i = 0; i < 5; i++) {
      const forced = await loadCachedSnapshot({ forceRefresh: true, fetcher });
      expect(forced.ledger).toBe(2001);
      expect(forced.meta?.status).toBe("live");
    }

    resetSnapshotCacheForTests();
    const fromKv = await loadCachedSnapshot({ forceRefresh: true, fetcher });
    expect(fromKv.ledger).toBe(2001);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent upstream loads into a single fetch", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetcher = vi.fn(async () => {
      await gate;
      return makeSnapshot(3001);
    });

    const pending = [
      loadCachedSnapshot({ forceRefresh: true, fetcher }),
      loadCachedSnapshot({ forceRefresh: true, fetcher }),
      loadCachedSnapshot({ fetcher }),
    ];
    release();
    const results = await Promise.all(pending);
    expect(results.map((r) => r.ledger)).toEqual([3001, 3001, 3001]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("falls back to stale KV snapshot with status cached when RPC fails", async () => {
    const kv = makeKv();
    globalThis.__GEOLEDGER_ENV__ = { GUARD_KV: kv };
    const stale = makeSnapshot(999);
    kv.store.set("protocol:snapshot:v2", JSON.stringify({ snapshot: stale, storedAt: Date.now() - SNAPSHOT_FRESH_TTL_MS - 5_000 }));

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

describe("client snapshot validation", () => {
  function storageWith(raw: string) {
    return { getItem: (k: string) => (k === SNAPSHOT_STORAGE_KEY ? raw : null) };
  }

  it("rejects structurally incomplete snapshots that would crash rendering", () => {
    const partial = { reserves: { lockedPureUg: "1" }, priceGuard: {}, fees: {}, escrow: {}, vault: {}, contracts: {} };
    expect(isValidSnapshot(partial)).toBe(false);
    expect(readStoredSnapshot(storageWith(JSON.stringify({ snapshot: partial, savedAt: Date.now() })))).toBeNull();

    const missingQuotes = { ...makeSnapshot(), priceGuard: { ...makeSnapshot().priceGuard, quotes: undefined } };
    expect(isValidSnapshot(missingQuotes)).toBe(false);
  });

  it("rejects non-object payloads, invalid timestamps, and future-dated entries", () => {
    for (const raw of ['null', '[]', '"text"', '42']) {
      expect(readStoredSnapshot(storageWith(raw))).toBeNull();
    }
    expect(readStoredSnapshot(storageWith(JSON.stringify({ snapshot: makeSnapshot(), savedAt: "now" })))).toBeNull();
    const now = 1_700_000_000_000;
    expect(readStoredSnapshot(storageWith(JSON.stringify({ snapshot: makeSnapshot(), savedAt: now + 3_600_000 })), now)).toBeNull();
  });

  it("does not pollute Object.prototype from stored __proto__ keys", () => {
    const raw = `{"savedAt":${Date.now()},"snapshot":${JSON.stringify(makeSnapshot())},"__proto__":{"polluted":true}}`;
    expect(readStoredSnapshot(storageWith(raw))?.snapshot.ledger).toBe(987654);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("accepts a complete snapshot", () => {
    expect(isValidSnapshot(makeSnapshot())).toBe(true);
  });
});

describe("DeFi health and mint rate-limit snapshot fields", () => {
  it("accepts snapshots carrying health and mintRateLimit", () => {
    const snap = makeSnapshot();
    expect(isValidSnapshot(snap)).toBe(true);
    expect(snap.health.healthy).toBe(true);
    expect(snap.mintRateLimit.remainingUg).toBe("500000000");
  });

  it("rejects cached snapshots missing the health oracle view", () => {
    const rest: Partial<Snapshot> = { ...makeSnapshot() };
    delete rest.health;
    expect(isValidSnapshot(rest)).toBe(false);
  });

  it("rejects malformed mint rate-limit values", () => {
    const snap = makeSnapshot();
    const broken = { ...snap, mintRateLimit: { ...snap.mintRateLimit, mintedInWindowUg: 500 } };
    expect(isValidSnapshot(broken)).toBe(false);
    const noPause = { ...snap, mintRateLimit: { ...snap.mintRateLimit, paused: "no" } };
    expect(isValidSnapshot(noPause)).toBe(false);
  });
});
