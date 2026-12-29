import { StrKey } from "@stellar/stellar-sdk";
import { isDevelopment, runtimeEnv, type RuntimeEnv } from "./env";
import { clientIp, hitLimit, kvStore } from "./rate-limit";
import { turnstileHostnames, verifyTurnstile } from "./turnstile";
import { fail, json } from "./http";
import { rateLimitMessage } from "@/lib/errors";

export interface GuardOptions {
  request: Request;
  scope: "onboarding" | "sponsor" | "build";
  turnstileToken?: unknown;
  ipLimit: number;
  windowSeconds: number;
  requireTurnstile: boolean;
}

export async function guardRequest(opts: GuardOptions): Promise<{ env: RuntimeEnv; response?: Response }> {
  const env = await runtimeEnv();
  const ip = clientIp(opts.request.headers);
  const store = kvStore(env.GUARD_KV);
  const limit = await hitLimit(store, `${opts.scope}:${ip}`, opts.ipLimit, opts.windowSeconds);
  if (!limit.ok) {
    return {
      env,
      response: json(
        { ok: false, error: rateLimitMessage(limit.retryAfter), code: "RATE_LIMITED", retryAfter: limit.retryAfter },
        429,
        { "Retry-After": String(limit.retryAfter) },
      ),
    };
  }
  if (opts.requireTurnstile) {
    const development = isDevelopment();
    const verdict = await verifyTurnstile({
      secret: env.TURNSTILE_SECRET_KEY,
      token: opts.turnstileToken,
      remoteIp: ip,
      expectedAction: opts.scope,
      hostnames: turnstileHostnames(env.TURNSTILE_HOSTNAMES, development),
      development,
    });
    if (!verdict.ok) return { env, response: fail(verdict.reason ?? "Complete the security check and try again.", 403, { code: "TURNSTILE_REQUIRED" }) };
  }
  return { env };
}

export function isPublicKey(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}

/** Returns an error response when the Turnstile token is missing or invalid. */
export async function checkTurnstile(env: RuntimeEnv, request: Request, token: unknown, action: string): Promise<Response | null> {
  const development = isDevelopment();
  const verdict = await verifyTurnstile({
    secret: env.TURNSTILE_SECRET_KEY,
    token,
    remoteIp: clientIp(request.headers),
    expectedAction: action,
    hostnames: turnstileHostnames(env.TURNSTILE_HOSTNAMES, development),
    development,
  });
  return verdict.ok ? null : fail(verdict.reason ?? "Complete the security check and try again.", 403, { code: "TURNSTILE_REQUIRED" });
}
