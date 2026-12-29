import { AppError, parseRetryAfter, rateLimitMessage, TIMEOUT_MESSAGE, type ErrorCode } from "@/lib/errors";

interface ResponseError {
  error?: string;
  code?: ErrorCode;
  retryAfter?: unknown;
  hash?: string;
  status?: string;
}

export async function requestJson<T>(url: string, init: RequestInit = {}, timeoutMs = 90_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const mutation = Boolean(init.method && init.method !== "GET");
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    let data: (T & ResponseError) | null = null;
    try {
      data = (await res.json()) as T & ResponseError;
    } catch (err) {
      if (controller.signal.aborted) throw err;
    }
    if (!res.ok) {
      const retryAfter = parseRetryAfter(res.headers.get("Retry-After")) ?? parseRetryAfter(data?.retryAfter);
      if (res.status === 429) {
        throw new AppError(rateLimitMessage(retryAfter), { code: "RATE_LIMITED", status: 429, retryAfter: retryAfter ?? 30 });
      }
      const timeout = res.status === 408 || res.status === 504 || data?.code === "TIMEOUT";
      const uncertain = Boolean(data?.code === "TRANSACTION_PENDING" || (url.startsWith("/api/sponsor") && (timeout || res.status >= 500) && data?.code !== "TRANSACTION_FAILED"));
      throw new AppError(
        data?.error || (timeout ? TIMEOUT_MESSAGE : `Request failed (${res.status}). Please try again.`),
        { code: data?.code ?? (timeout ? "TIMEOUT" : "UNKNOWN"), status: res.status, retryAfter, hash: data?.hash, uncertain },
      );
    }
    if (data === null || typeof data !== "object") {
      throw new AppError(
        mutation ? "The server returned an unexpected response. Refresh your account before trying again." : "The server returned an unexpected response. Please try again.",
        { code: "NETWORK_ERROR", uncertain: mutation },
      );
    }
    return data;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      throw new AppError(TIMEOUT_MESSAGE, { code: "TIMEOUT", status: 504, uncertain: mutation });
    }
    throw new AppError(
      mutation
        ? "The connection was interrupted. Check your internet connection and refresh your account before trying again."
        : "Unable to connect. Check your internet connection and try again.",
      { code: "NETWORK_ERROR", uncertain: mutation },
    );
  } finally {
    clearTimeout(timer);
  }
}

export function postJson<T>(url: string, body: unknown): Promise<T> {
  return requestJson<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
