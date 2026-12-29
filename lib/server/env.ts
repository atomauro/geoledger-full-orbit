/** Minimal KV interface so the app type-checks without the Workers type package. */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface RuntimeEnv {
  GUARD_KV?: KVLike;
  STELLAR_ISSUER_SECRET?: string;
  STELLAR_TREASURY_SECRET?: string;
  STELLAR_SPONSOR_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_HOSTNAMES?: string;
  ALLOWED_ORIGINS?: string;
}

/** Reads Worker bindings when running on Cloudflare, otherwise falls back to process.env. */
declare global {
  // Set by the standalone Worker entry, where OpenNext's request context is unavailable.
  var __GEOLEDGER_ENV__: RuntimeEnv | undefined;
}

export async function runtimeEnv(): Promise<RuntimeEnv> {
  if (globalThis.__GEOLEDGER_ENV__) return { ...(process.env as RuntimeEnv), ...globalThis.__GEOLEDGER_ENV__ };
  try {
    const { env } = await getCloudflareContext({ async: true });
    return { ...(process.env as RuntimeEnv), ...(env as RuntimeEnv) };
  } catch {
    return process.env as RuntimeEnv;
  }
}

export function isDevelopment(): boolean {
  return process.env.NODE_ENV === "development";
}
