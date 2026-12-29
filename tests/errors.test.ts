import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError, normalizeError, parseRetryAfter, rateLimitMessage, withTimeout } from "@/lib/errors";
import { postJson } from "@/lib/client/request";
import { handleError, HttpError, MAX_BODY_BYTES, readJson } from "@/lib/server/http";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function response(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

describe("client error normalization", () => {
  it.each([
    new Error("User rejected the request"),
    "User declined signing",
    new DOMException("The operation was cancelled", "NotAllowedError"),
    { code: 4001, message: "Request cancelled" },
    "The transaction was canceled",
  ])("explains cancelled wallet requests: %s", (err) => {
    expect(normalizeError(err)).toMatchObject({ code: "SIGNATURE_REJECTED" });
  });

  it.each([new DOMException("timeout", "TimeoutError"), new Error("ECONNABORTED"), new Error("Request timed out")])(
    "recognizes timeouts: %s",
    (err) => expect(normalizeError(err)).toMatchObject({ code: "TIMEOUT", status: 504 }),
  );

  it("recognizes insufficient funds and network failures", () => {
    expect(normalizeError(new Error("Insufficient balance")).code).toBe("INSUFFICIENT_BALANCE");
    expect(normalizeError(new TypeError("Failed to fetch")).code).toBe("NETWORK_ERROR");
  });

  it("preserves structured errors and handles unknown values", () => {
    const err = new AppError("Security check expired", { code: "TURNSTILE_REQUIRED" });
    expect(normalizeError(err)).toBe(err);
    expect(normalizeError(undefined).code).toBe("UNKNOWN");
  });
});

describe("retry-after values", () => {
  it("accepts seconds and HTTP dates", () => {
    const now = Date.parse("2026-12-29T08:00:00Z");
    expect(parseRetryAfter(12)).toBe(12);
    expect(parseRetryAfter("1.2")).toBe(2);
    expect(parseRetryAfter("Tue, 29 Dec 2026 08:00:30 GMT", now)).toBe(30);
    expect(parseRetryAfter("Tue, 29 Dec 2026 07:00:00 GMT", now)).toBe(0);
  });

  it.each([null, undefined, "", "-3", "invalid", NaN, Infinity, -1])("ignores invalid value %s", (value) => {
    expect(parseRetryAfter(value)).toBeUndefined();
  });

  it("writes readable waiting periods", () => {
    expect(rateLimitMessage()).toMatch(/wait a moment/);
    expect(rateLimitMessage(0)).toContain("1 second.");
    expect(rateLimitMessage(45)).toContain("45 seconds");
    expect(rateLimitMessage(60)).toContain("1 minute");
    expect(rateLimitMessage(121)).toContain("3 minutes");
  });
});

describe("API client", () => {
  it("returns successful JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ ok: true, hash: "abc" })));
    await expect(postJson("/api/tx/build", {})).resolves.toEqual({ ok: true, hash: "abc" });
  });

  it("preserves Turnstile errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ error: "Complete the new security check.", code: "TURNSTILE_REQUIRED" }, 403)));
    await expect(postJson("/api/onboarding", {})).rejects.toMatchObject({ code: "TURNSTILE_REQUIRED", status: 403 });
  });

  it("reads rate limits from headers and response bodies", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ retryAfter: 90 }, 429, { "Retry-After": "15" }))
      .mockResolvedValueOnce(response({ retryAfter: 120 }, 429))
      .mockResolvedValueOnce(new Response("limited", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(postJson("/api/tx/build", {})).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfter: 15 });
    await expect(postJson("/api/tx/build", {})).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfter: 120 });
    await expect(postJson("/api/tx/build", {})).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfter: 30 });
  });

  it("marks uncertain submissions and preserves their transaction hash", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ error: "Pending", code: "TRANSACTION_PENDING", hash: "abc" }, 504)));
    await expect(postJson("/api/sponsor", {})).rejects.toMatchObject({ uncertain: true, hash: "abc", code: "TRANSACTION_PENDING" });
  });

  it("allows retrying confirmed transaction failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ error: "Failed", code: "TRANSACTION_FAILED" }, 502)));
    await expect(postJson("/api/sponsor", {})).rejects.toMatchObject({ uncertain: false, code: "TRANSACTION_FAILED" });
  });

  it("handles malformed success responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>bad gateway</html>")));
    await expect(postJson("/api/onboarding", {})).rejects.toMatchObject({ code: "NETWORK_ERROR", uncertain: true });
  });

  it("aborts requests that exceed the client timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })));
    const pending = expect(postJson("/api/sponsor", {})).rejects.toMatchObject({ code: "TIMEOUT", uncertain: true });
    await vi.advanceTimersByTimeAsync(90_000);
    await pending;
  });

  it("reports interrupted connections", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(postJson("/api/tx/build", {})).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });
});

describe("server errors", () => {
  const req = (body: string, contentType = "application/json") =>
    new Request("https://orbit-geoledger.atomauro.com/api/tx/build", { method: "POST", headers: { "content-type": contentType }, body });

  it("rejects unsupported, malformed, and oversized request bodies", async () => {
    await expect(readJson(req("{}", "text/plain"))).rejects.toMatchObject({ status: 415 });
    await expect(readJson(req("{"))).rejects.toMatchObject({ status: 400 });
    await expect(readJson(req("x".repeat(MAX_BODY_BYTES + 1)))).rejects.toMatchObject({ status: 413 });
  });

  it("returns a gateway timeout without exposing upstream details", async () => {
    const res = handleError(new DOMException("internal upstream timeout", "TimeoutError"));
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ code: "TIMEOUT" });
  });

  it("maps upstream rate limits, insufficient funds, and self-transfers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(handleError({ response: { status: 429 } }).status).toBe(429);
    expect(await handleError(new Error("insufficient balance")).json()).toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    expect(await handleError(new Error("InvalidSelfTransfer")).json()).toMatchObject({ code: "SELF_TRANSFER" });
  });

  it("includes application error codes and hides unexpected errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await handleError(new HttpError("Unavailable", 503, "VALIDATION_ERROR")).json()).toMatchObject({ error: "Unavailable", code: "VALIDATION_ERROR" });
    expect(await handleError(new AppError("Too many", { code: "RATE_LIMITED", status: 429, retryAfter: 10 })).json()).toMatchObject({ retryAfter: 10 });
    expect(await handleError(new Error("private internal details")).json()).toMatchObject({ error: "Stellar Testnet request failed. Please try again." });
  });

  it("resolves timely operations and rejects operations that time out", async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve(42), 100)).resolves.toBe(42);
    const pending = expect(withTimeout(new Promise(() => undefined), 100)).rejects.toMatchObject({ code: "TIMEOUT" });
    await vi.advanceTimersByTimeAsync(100);
    await pending;
  });
});
