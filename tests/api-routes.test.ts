import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  build: vi.fn(),
  holder: vi.fn(),
  trustline: vi.fn(),
}));

vi.mock("@/lib/server/guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/guard")>()),
  guardRequest: mocks.guard,
}));
vi.mock("@/lib/server/http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/http")>()),
  guardOrigin: async () => null,
}));
vi.mock("@/lib/server/stellar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/stellar")>()),
  buildSorobanXdr: mocks.build,
  buildTrustlineXdr: mocks.trustline,
  holderStatus: mocks.holder,
}));

import { POST } from "@/app/api/tx/build/route";
import { AppError } from "@/lib/errors";

const alice = Keypair.random().publicKey();
const bob = Keypair.random().publicKey();
const holder = { exists: true, xlmBalance: "100", hasTrustline: true, authorized: true, glgBalance: "3.0000000" };

function request(body: unknown) {
  return new Request("https://orbit-geoledger.atomauro.com/api/tx/build", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const transfer = { kind: "transfer", source: alice, destination: bob, amountUg: "1000000" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({ env: {} });
  mocks.holder.mockResolvedValue(holder);
  mocks.build.mockResolvedValue("unsigned-xdr");
  mocks.trustline.mockResolvedValue("trustline-xdr");
});

afterEach(() => vi.restoreAllMocks());

describe("transaction building API", () => {
  it("builds a valid transfer", async () => {
    const res = await POST(request(transfer));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, xdr: "unsigned-xdr" });
  });

  it("rejects invalid addresses and self-transfers before building", async () => {
    expect(await (await POST(request({ ...transfer, destination: "invalid" }))).json()).toMatchObject({ code: "INVALID_ADDRESS" });
    expect(await (await POST(request({ ...transfer, destination: alice }))).json()).toMatchObject({ code: "SELF_TRANSFER" });
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it.each(["0", "-1", "1.5", "5000001", "abc", 10])("rejects invalid amount %j", async (amountUg) => {
    const res = await POST(request({ ...transfer, amountUg }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "INVALID_AMOUNT" });
  });

  it("rejects insufficient funds for transfers and redemptions", async () => {
    for (const body of [
      { ...transfer, amountUg: "4000000" },
      { kind: "redemption", source: alice, amountUg: "4000000", settlement: "usdc" },
    ]) {
      const res = await POST(request(body));
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    }
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("rejects unauthorized recipients", async () => {
    mocks.holder.mockImplementation(async (address: string) => address === bob ? { ...holder, authorized: false } : holder);
    const res = await POST(request(transfer));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "INVALID_ADDRESS" });
  });

  it("returns rate-limit responses without building", async () => {
    mocks.guard.mockResolvedValue({ env: {}, response: Response.json({ code: "RATE_LIMITED" }, { status: 429 }) });
    expect((await POST(request(transfer))).status).toBe(429);
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("returns a structured timeout when Stellar does not respond", async () => {
    mocks.build.mockRejectedValue(new AppError("Timed out", { code: "TIMEOUT", status: 504 }));
    const res = await POST(request(transfer));
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ code: "TIMEOUT" });
  });

  it("allows initializing a trustline for an account without GLG", async () => {
    const res = await POST(request({ kind: "trustline", source: alice }));
    expect(res.status).toBe(200);
    expect(mocks.trustline).toHaveBeenCalledWith(alice);
  });
});

describe("strict request schemas", () => {
  it("rejects unexpected fields instead of ignoring them", async () => {
    const res = await POST(request({ ...transfer, feeBump: true }));
    expect(res.status).toBe(400);
    expect(mocks.build).not.toHaveBeenCalled();
  });
});
