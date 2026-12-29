/** Minimal KV interface so the app type-checks without the Workers type package. */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface Counter {
  count: number;
  resetAt: number;
}

const memory = new Map<string, Counter>();

export interface GuardStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, ttlSeconds: number): Promise<void>;
}

const memoryStore: GuardStore = {
  async get(key) {
    const entry = memory.get(key);
    if (!entry) return null;
    if (entry.resetAt < Date.now()) {
      memory.delete(key);
      return null;
    }
    return String(entry.count);
  },
  async put(key, value, ttlSeconds) {
    memory.set(key, { count: Number(value), resetAt: Date.now() + ttlSeconds * 1000 });
  },
};

export function kvStore(kv?: KVLike): GuardStore {
  if (!kv) return memoryStore;
  return {
    get: (key) => kv.get(key),
    // KV enforces a minimum TTL of 60 seconds.
    put: (key, value, ttl) => kv.put(key, value, { expirationTtl: Math.max(60, ttl) }),
  };
}

export interface LimitResult {
  ok: boolean;
  remaining: number;
  retryAfter: number;
}

/** Fixed-window counter. Good enough to throttle faucet and sponsor abuse. */
export async function hitLimit(store: GuardStore, key: string, limit: number, windowSeconds: number): Promise<LimitResult> {
  const now = Math.floor(Date.now() / 1000);
  const windowId = Math.floor(now / windowSeconds);
  const fullKey = `rl:${key}:${windowId}`;
  const current = Number((await store.get(fullKey)) ?? "0");
  const retryAfter = (windowId + 1) * windowSeconds - now;
  if (current >= limit) return { ok: false, remaining: 0, retryAfter };
  await store.put(fullKey, String(current + 1), windowSeconds);
  return { ok: true, remaining: limit - current - 1, retryAfter };
}

export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}
