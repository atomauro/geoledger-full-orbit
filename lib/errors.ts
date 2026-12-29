export type ErrorCode =
  | "SIGNATURE_REJECTED"
  | "TURNSTILE_REQUIRED"
  | "INSUFFICIENT_BALANCE"
  | "INVALID_ADDRESS"
  | "SELF_TRANSFER"
  | "INVALID_AMOUNT"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "TRANSACTION_PENDING"
  | "TRANSACTION_FAILED"
  | "NETWORK_ERROR"
  | "VALIDATION_ERROR"
  | "UNKNOWN";

export interface ErrorDetails {
  code?: ErrorCode;
  status?: number;
  retryAfter?: number;
  hash?: string;
  uncertain?: boolean;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status?: number;
  readonly retryAfter?: number;
  readonly hash?: string;
  readonly uncertain: boolean;

  constructor(message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = "AppError";
    this.code = details.code ?? "UNKNOWN";
    this.status = details.status;
    this.retryAfter = details.retryAfter;
    this.hash = details.hash;
    this.uncertain = Boolean(details.uncertain);
  }
}

export const TIMEOUT_MESSAGE = "Stellar Testnet is taking too long to respond. Refresh your account and check its recent transactions before trying again.";

export function parseRetryAfter(value: unknown, now = Date.now()): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.ceil(value) : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const text = value.trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.ceil(Number(text));
  if (/^[-+]?\d/.test(text)) return undefined;
  const date = Date.parse(text);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : undefined;
}

export function rateLimitMessage(seconds?: number): string {
  if (seconds === undefined) return "Too many requests. Please wait a moment and try again.";
  const wait = Math.max(1, Math.ceil(seconds));
  if (wait < 60) return `Too many requests. Try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`;
  const minutes = Math.ceil(wait / 60);
  return `Too many requests. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    return [e.name, e.code, e.message].filter((v) => typeof v === "string" || typeof v === "number").join(" ");
  }
  return "";
}

export function isTimeoutError(err: unknown): boolean {
  return /timeout|timed out|TimeoutError|AbortError|ETIMEDOUT|ECONNABORTED|signal is aborted|operation was aborted/i.test(errorText(err));
}

export function normalizeError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const text = errorText(err);
  if (/reject|declin|cancel|denied|dismiss|NotAllowedError|user closed|4001/i.test(text)) {
    return new AppError("Signature or wallet request was cancelled. Approve the request in your wallet when you are ready to try again.", { code: "SIGNATURE_REJECTED" });
  }
  if (isTimeoutError(err)) return new AppError(TIMEOUT_MESSAGE, { code: "TIMEOUT", status: 504 });
  if (/insufficient|not enough (glg|balance|funds)|underfunded/i.test(text)) {
    return new AppError("Insufficient GLG balance. Lower the amount, including any transfer fee, and try again.", { code: "INSUFFICIENT_BALANCE" });
  }
  if (/Failed to fetch|NetworkError|Network request failed|Load failed|ECONNRESET/i.test(text)) {
    return new AppError("Unable to connect. Check your internet connection and try again.", { code: "NETWORK_ERROR" });
  }
  if (err instanceof Error && err.message) return new AppError(err.message);
  return new AppError("Something went wrong. Please try again.");
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, message = TIMEOUT_MESSAGE): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AppError(message, { code: "TIMEOUT", status: 504 })), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
