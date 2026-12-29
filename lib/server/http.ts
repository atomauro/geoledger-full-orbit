import { isDevelopment, runtimeEnv } from "./env";
import { allowedOrigins, checkOrigin } from "./origins";

export const MAX_BODY_BYTES = 32_768;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

export function fail(message: string, status: number, extra: Record<string, unknown> = {}) {
  return json({ ok: false, error: message, ...extra }, status);
}

/** Enforces same-origin browser access for state-changing API routes. */
export async function guardOrigin(request: Request): Promise<Response | null> {
  const env = await runtimeEnv();
  const result = checkOrigin(request.headers, allowedOrigins(env.ALLOWED_ORIGINS, isDevelopment()));
  return result.ok ? null : fail("Cross-origin requests are not allowed.", 403);
}

export async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) throw new HttpError("Expected a JSON body.", 415);
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) throw new HttpError("Request body is too large.", 413);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError("Request body is too large.", 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError("Invalid JSON body.", 400);
  }
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function handleError(err: unknown): Response {
  if (err instanceof HttpError) return fail(err.message, err.status);
  const message = err instanceof Error ? err.message : "Unexpected error";
  console.error(JSON.stringify({ level: "error", message }));
  return fail(cleanChainError(message), 502);
}

/** Surfaces contract and network errors without leaking internals. */
export function cleanChainError(message: string): string {
  const contract = message.match(/Error\(Contract, #(\d+)\)/);
  if (contract) return `Contract rejected the call (error #${contract[1]}).`;
  if (/account not found|not found/i.test(message)) return "Account not found on Stellar Testnet. Run onboarding first.";
  if (/Simulation|HostError|tx_failed|Submission rejected/i.test(message)) return "The transaction failed on Stellar Testnet. Check your GLG balance and trustline.";
  return "Stellar Testnet request failed. Please try again.";
}
