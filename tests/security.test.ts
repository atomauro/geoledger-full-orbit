import { describe, expect, it } from "vitest";
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder, Contract, nativeToScVal } from "@stellar/stellar-sdk";
import { allowedOrigins, checkOrigin } from "@/lib/server/origins";
import { hitLimit, kvStore } from "@/lib/server/rate-limit";
import { inspectSponsorable, parseEnvelope } from "@/lib/server/sponsor-policy";
import { turnstileHostnames, verifyTurnstile } from "@/lib/server/turnstile";
import { CONTRACTS, GLG_ISSUER } from "@/lib/deployment";

function source() {
  return new Account(Keypair.random().publicKey(), "100");
}

function build(op: ReturnType<typeof Operation.changeTrust>, sign = true) {
  const kp = Keypair.random();
  const tx = new TransactionBuilder(new Account(kp.publicKey(), "100"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(op)
    .setTimeout(60)
    .build();
  if (sign) tx.sign(kp);
  return tx;
}

describe("origin checks", () => {
  const allowed = allowedOrigins(undefined, false);

  it("allows the production hosts and rejects others", () => {
    expect(allowed.has("https://orbit-geoledger.atomauro.com")).toBe(true);
    expect(checkOrigin(new Headers({ origin: "https://orbit-geoledger.atomauro.com" }), allowed).ok).toBe(true);
    expect(checkOrigin(new Headers({ origin: "https://evil.example" }), allowed).ok).toBe(false);
    expect(checkOrigin(new Headers({ origin: "http://localhost:3000" }), allowed).ok).toBe(false);
  });

  it("allows localhost only in development", () => {
    expect(checkOrigin(new Headers({ origin: "http://localhost:3000" }), allowedOrigins(undefined, true)).ok).toBe(true);
  });

  it("rejects cross-site requests without an Origin header", () => {
    expect(checkOrigin(new Headers({ "sec-fetch-site": "cross-site" }), allowed).ok).toBe(false);
    expect(checkOrigin(new Headers(), allowed).ok).toBe(true);
  });
});

describe("rate limiting", () => {
  it("blocks after the limit within a window", async () => {
    const store = kvStore();
    const key = "test-" + Math.random();
    expect((await hitLimit(store, key, 2, 60)).ok).toBe(true);
    expect((await hitLimit(store, key, 2, 60)).ok).toBe(true);
    expect((await hitLimit(store, key, 2, 60)).ok).toBe(false);
  });
});

describe("turnstile", () => {
  it("bypasses only in development without a secret", async () => {
    const base = { token: undefined, expectedAction: "sponsor", hostnames: new Set<string>() };
    expect((await verifyTurnstile({ ...base, development: true })).ok).toBe(true);
    expect((await verifyTurnstile({ ...base, development: false })).ok).toBe(false);
  });

  it("rejects missing tokens when a secret is configured", async () => {
    const result = await verifyTurnstile({ secret: "x", token: "", expectedAction: "sponsor", hostnames: new Set(), development: true });
    expect(result.ok).toBe(false);
  });

  it("excludes localhost from production hostnames", () => {
    expect(turnstileHostnames(undefined, false).has("localhost")).toBe(false);
    expect(turnstileHostnames(undefined, false).has("orbit-geoledger.atomauro.com")).toBe(true);
  });
});

describe("sponsorship policy", () => {
  it("allows a signed GLG trustline", () => {
    const tx = build(Operation.changeTrust({ asset: new Asset("GLG", GLG_ISSUER) }));
    expect(inspectSponsorable(tx).ok).toBe(true);
  });

  it("rejects trustlines for other assets", () => {
    const tx = build(Operation.changeTrust({ asset: new Asset("USDC", Keypair.random().publicKey()) }));
    expect(inspectSponsorable(tx).ok).toBe(false);
  });

  it("rejects unsigned transactions", () => {
    const tx = build(Operation.changeTrust({ asset: new Asset("GLG", GLG_ISSUER) }), false);
    expect(inspectSponsorable(tx).reason).toMatch(/not signed/);
  });

  it("rejects payments", () => {
    const tx = build(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: "1" }));
    expect(inspectSponsorable(tx).ok).toBe(false);
  });

  it("allows managed P2P transfers and rejects admin calls", () => {
    const user = Keypair.random();
    const call = (method: string) =>
      build(
        new Contract(CONTRACTS.glgSacController).call(
          method,
          nativeToScVal(user.publicKey(), { type: "address" }),
          nativeToScVal(Keypair.random().publicKey(), { type: "address" }),
          nativeToScVal(1_000_000n, { type: "i128" }),
        ),
      );
    const kp = Keypair.random();
    const signed = (method: string) => {
      const tx = new TransactionBuilder(new Account(kp.publicKey(), "5"), { fee: "1000", networkPassphrase: Networks.TESTNET })
        .addOperation(
          new Contract(CONTRACTS.glgSacController).call(
            method,
            nativeToScVal(kp.publicKey(), { type: "address" }),
            nativeToScVal(Keypair.random().publicKey(), { type: "address" }),
            nativeToScVal(1_000_000n, { type: "i128" }),
          ),
        )
        .setTimeout(60)
        .build();
      tx.sign(kp);
      return tx;
    };
    void call;
    void source;
    expect(inspectSponsorable(signed("transfer_p2p_with_fee"))).toMatchObject({ ok: true, call: "transfer_p2p_with_fee" });
    expect(inspectSponsorable(signed("mint")).ok).toBe(false);
  });

  it("rejects malformed envelopes", () => {
    expect(parseEnvelope("not-xdr")).toBeNull();
    expect(parseEnvelope("")).toBeNull();
  });
});
