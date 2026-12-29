import { describe, expect, it } from "vitest";
import {
  Account, Asset, Contract, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal,
} from "@stellar/stellar-sdk";
import { CONTRACTS, GLG_ISSUER } from "@/lib/deployment";
import {
  inspectSponsorable, MAX_INNER_FEE_STROOPS, MAX_SPONSOR_FEE_STROOPS, FEE_BUMP_SURCHARGE_STROOPS, MAX_XDR_LENGTH, parseEnvelope,
} from "@/lib/server/sponsor-policy";
import { checkFunds, checkRecipient, sponsoredAction } from "@/lib/server/account-validation";

const user = Keypair.random();
const recipient = Keypair.random();

function transaction(ops: ReturnType<typeof Operation.changeTrust>[], fee = "100", passphrase = Networks.TESTNET) {
  const builder = new TransactionBuilder(new Account(user.publicKey(), "1"), { fee, networkPassphrase: passphrase });
  for (const op of ops) builder.addOperation(op);
  const tx = builder.setTimeout(60).build();
  tx.sign(user);
  return tx;
}

const trust = (source?: string) => Operation.changeTrust({ asset: new Asset("GLG", GLG_ISSUER), ...(source ? { source } : {}) });

function call(contract: string, method: string, args = [
  nativeToScVal(user.publicKey(), { type: "address" }),
  nativeToScVal(recipient.publicKey(), { type: "address" }),
  nativeToScVal(1_000_000n, { type: "i128" }),
]) {
  return new Contract(contract).call(method, ...args);
}

const holder = { exists: true, xlmBalance: "100", hasTrustline: true, authorized: true, glgBalance: "10.0000000" };

describe("additional sponsorship guards", () => {
  it("rejects transactions with no operations or multiple operations", () => {
    const empty = transaction([trust()]);
    Object.defineProperty(empty, "operations", { value: [] });
    expect(inspectSponsorable(empty).ok).toBe(false);
    expect(inspectSponsorable(transaction([trust(), trust()])).reason).toMatch(/Exactly one/);
  });

  it("enforces the fee ceiling", () => {
    expect(inspectSponsorable(transaction([trust()], String(MAX_INNER_FEE_STROOPS))).ok).toBe(true);
    expect(inspectSponsorable(transaction([trust()], String(MAX_INNER_FEE_STROOPS + 1))).reason).toMatch(/fee exceeds/);
  });

  it("rejects operations from a different source account", () => {
    expect(inspectSponsorable(transaction([trust(recipient.publicKey())])).reason).toMatch(/source must match/);
  });

  it("rejects GLG issued by another account", () => {
    const tx = transaction([Operation.changeTrust({ asset: new Asset("GLG", recipient.publicKey()) })]);
    expect(inspectSponsorable(tx).ok).toBe(false);
  });

  it("rejects calls to unrelated contracts", () => {
    expect(inspectSponsorable(transaction([call(CONTRACTS.reserveGovernor, "transfer_p2p_with_fee")])).ok).toBe(false);
  });

  it.each(["request_redemption", "cancel_expired_redemption"])("allows redemption operation %s", (method) => {
    expect(inspectSponsorable(transaction([call(CONTRACTS.redemptionEscrow, method)]))).toMatchObject({ ok: true, call: method });
  });

  it("rejects unauthorized redemption contract methods", () => {
    expect(inspectSponsorable(transaction([call(CONTRACTS.redemptionEscrow, "fulfill_redemption")])).ok).toBe(false);
  });

  it("rejects fee-bump envelopes", () => {
    const tx = transaction([trust()]);
    const sponsor = Keypair.random();
    const bump: FeeBumpTransaction = TransactionBuilder.buildFeeBumpTransaction(sponsor, "1000", tx, Networks.TESTNET);
    bump.sign(sponsor);
    expect(inspectSponsorable(parseEnvelope(bump.toXDR())!)).toMatchObject({ ok: false });
  });

  it("rejects oversized and non-string envelopes", () => {
    expect(parseEnvelope("A".repeat(MAX_XDR_LENGTH + 1))).toBeNull();
    expect(parseEnvelope(undefined as unknown as string)).toBeNull();
  });
});

describe("account and signed transaction checks", () => {
  it("extracts transfer and redemption details", () => {
    expect(sponsoredAction(transaction([call(CONTRACTS.glgSacController, "transfer_p2p_with_fee")]))).toEqual({
      source: user.publicKey(), destination: recipient.publicKey(), amountUg: 1_000_000n,
    });
    const redeem = call(CONTRACTS.redemptionEscrow, "request_redemption", [
      nativeToScVal(user.publicKey(), { type: "address" }),
      nativeToScVal(2_000_000n, { type: "i128" }),
    ]);
    expect(sponsoredAction(transaction([redeem]))).toEqual({ source: user.publicKey(), amountUg: 2_000_000n });
    expect(sponsoredAction(transaction([trust()]))).toBeNull();
  });

  it.each([0n, -1n, 5_000_001n])("rejects signed transfer amounts outside the allowed range: %s", (amount) => {
    const tx = transaction([call(CONTRACTS.glgSacController, "transfer_p2p_with_fee", [
      nativeToScVal(user.publicKey(), { type: "address" }),
      nativeToScVal(recipient.publicKey(), { type: "address" }),
      nativeToScVal(amount, { type: "i128" }),
    ])]);
    expect(() => sponsoredAction(tx)).toThrowError(expect.objectContaining({ code: "INVALID_AMOUNT" }));
  });

  it("rejects mismatched signing accounts and missing arguments", () => {
    const mismatch = call(CONTRACTS.glgSacController, "transfer_p2p_with_fee", [
      nativeToScVal(recipient.publicKey(), { type: "address" }),
      nativeToScVal(user.publicKey(), { type: "address" }),
      nativeToScVal(1n, { type: "i128" }),
    ]);
    expect(() => sponsoredAction(transaction([mismatch]))).toThrowError(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    expect(() => sponsoredAction(transaction([call(CONTRACTS.glgSacController, "transfer_p2p_with_fee", [])]))).toThrowError(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("checks balances and account authorization", () => {
    expect(() => checkFunds(holder, 10_000_000n)).not.toThrow();
    expect(() => checkFunds(holder, 10_000_001n)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
    expect(() => checkFunds({ ...holder, exists: false }, 1n)).toThrowError(expect.objectContaining({ status: 409 }));
    expect(() => checkFunds({ ...holder, hasTrustline: false }, 1n)).toThrow();
    expect(() => checkFunds({ ...holder, authorized: false }, 1n)).toThrow();
    expect(() => checkRecipient(holder)).not.toThrow();
    expect(() => checkRecipient({ ...holder, authorized: false })).toThrowError(expect.objectContaining({ code: "INVALID_ADDRESS" }));
  });
});

describe("sponsor fee cap", () => {
  it("keeps the fee-bump total paid by the sponsor within 0.5 XLM", () => {
    expect(MAX_INNER_FEE_STROOPS + FEE_BUMP_SURCHARGE_STROOPS).toBe(MAX_SPONSOR_FEE_STROOPS);
    expect(MAX_SPONSOR_FEE_STROOPS).toBe(5_000_000);
  });
});
