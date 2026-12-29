export interface TurnstileOutcome {
  ok: boolean;
  bypassed: boolean;
  reason?: string;
}

interface SiteverifyResponse {
  success: boolean;
  hostname?: string;
  action?: string;
  "error-codes"?: string[];
}

export interface TurnstileOptions {
  secret?: string;
  token: unknown;
  remoteIp?: string;
  expectedAction: string;
  hostnames: Set<string>;
  development: boolean;
}

export async function verifyTurnstile(opts: TurnstileOptions): Promise<TurnstileOutcome> {
  // Local development without a configured secret stays frictionless for judges.
  if (!opts.secret) {
    if (opts.development) return { ok: true, bypassed: true };
    return { ok: false, bypassed: false, reason: "Bot protection is not configured." };
  }
  const token = opts.token;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false, bypassed: false, reason: "Complete the security check, then try again." };
  }
  let result: SiteverifyResponse;
  try {
    const body = new URLSearchParams({ secret: opts.secret, response: token });
    if (opts.remoteIp && opts.remoteIp !== "local") body.set("remoteip", opts.remoteIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    result = (await res.json()) as SiteverifyResponse;
  } catch {
    return { ok: false, bypassed: false, reason: "Bot check unavailable. Try again shortly." };
  }
  if (!result.success) return {
    ok: false,
    bypassed: false,
    reason: result["error-codes"]?.includes("timeout-or-duplicate")
      ? "Your security check expired or was already used. Complete the new security check and try again."
      : "Security check failed. Complete the new security check and try again.",
  };
  if (result.action && result.action !== opts.expectedAction) {
    return { ok: false, bypassed: false, reason: "Bot check action mismatch." };
  }
  if (opts.hostnames.size > 0 && result.hostname && !opts.hostnames.has(result.hostname)) {
    return { ok: false, bypassed: false, reason: "Bot check hostname mismatch." };
  }
  return { ok: true, bypassed: false };
}

export function turnstileHostnames(configured: string | undefined, development: boolean): Set<string> {
  const base = (configured ?? "geoledger-full-orbit.mauro-henaog.workers.dev,orbit-geoledger.atomauro.com,geoledger-full-orbit.pages.dev")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(development ? [...base, "localhost", "127.0.0.1"] : base);
}
