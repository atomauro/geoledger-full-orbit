import { AppError, isTimeoutError, TIMEOUT_MESSAGE, type ErrorCode } from "@/lib/errors";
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
  constructor(
    message: string,
    readonly status: number,
    readonly code?: ErrorCode,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function handleError(err: unknown): Response {
  if (err instanceof HttpError) return fail(err.message, err.status, { ...(err.code ? { code: err.code } : {}), ...err.extra });
  if (err instanceof AppError) {
    return json(
      { ok: false, error: err.message, code: err.code, ...(err.hash ? { hash: err.hash } : {}), ...(err.retryAfter !== undefined ? { retryAfter: err.retryAfter } : {}) },
      err.status ?? 400,
      err.retryAfter !== undefined ? { "Retry-After": String(err.retryAfter) } : {},
    );
  }
  if (isTimeoutError(err)) return fail(TIMEOUT_MESSAGE, 504, { code: "TIMEOUT" });

  const upstream = err && typeof err === "object" && "response" in err
    ? (err as { response?: { status?: number; headers?: Record<string, unknown> } }).response
    : undefined;
  if (upstream?.status === 429) {
    return json(
        { ok: false, error: "Stellar Testnet is receiving too many requests. Try again in 30 seconds.", code: "RATE_LIMITED", retryAfter: 30 },
        429,
        { "Retry-After": "30" },
      );
  }

  const message = err instanceof Error ? err.message : "Unexpected error";
  console.error(JSON.stringify({ level: "error", message }));
  const cleaned = cleanChainError(message);
  if (/Insufficient GLG/.test(cleaned)) return fail(cleaned, 422, { code: "INSUFFICIENT_BALANCE" });
  if (/different recipient/.test(cleaned)) return fail(cleaned, 422, { code: "SELF_TRANSFER" });
  return fail(cleaned, 502);
}

/** Surfaces contract and network errors without leaking internals. */
export function cleanChainError(message: string): string {
  if (/insufficient.{0,20}(balance|funds)|balance is not sufficient|underfunded|op_underfunded/i.test(message)) {
    return "Insufficient GLG balance. Lower the amount, including any transfer fee, and try again.";
  }
  if (/InvalidSelfTransfer/.test(message)) return "Choose a different recipient. You cannot send GLG to your own wallet.";
  const contract = message.match(/Error\(Contract, #(\d+)\)/);
  if (contract) return `Contract rejected the call (error #${contract[1]}). Check the protocol status and try again.`;
  if (/account not found|not found/i.test(message)) return "Account not found on Stellar Testnet. Initialize your account, then try again.";
  if (/Friendbot/i.test(message)) return "Testnet funding is temporarily unavailable. Wait a moment and try initializing your account again.";
  if (/Simulation|HostError|tx_failed|Submission rejected/i.test(message)) {
    return "The transaction failed on Stellar Testnet. Check your GLG balance, the recipient's trustline, and the price guard before trying again.";
  }
  return "Stellar Testnet request failed. Please try again.";
}
