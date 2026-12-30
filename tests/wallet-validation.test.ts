import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { clearDemoWallet, restoreDemoWallet } from "@/lib/client/wallet";
import { balanceToUg, validateAmount, validateRecipient } from "@/lib/validation";

const STORAGE_KEY = "geoledger.demo.wallet";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  clear() {
    this.data.clear();
  }
}

const storage = new MemoryStorage();

beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "sessionStorage", { value: storage, configurable: true });
});

afterEach(() => {
  storage.clear();
});

describe("demo wallet restore", () => {
  it("restores a valid passkey wallet and derives its public address", () => {
    const kp = Keypair.random();
    storage.setItem(STORAGE_KEY, JSON.stringify({ secret: kp.secret(), kind: "passkey", credentialId: "abc" }));
    expect(restoreDemoWallet()).toEqual({ kind: "passkey", address: kp.publicKey(), label: "Passkey account" });
  });

  it("restores a stored demo wallet as an instant passkey account", () => {
    const kp = Keypair.random();
    storage.setItem(STORAGE_KEY, JSON.stringify({ secret: kp.secret(), kind: "demo" }));
    expect(restoreDemoWallet()).toEqual({ kind: "demo", address: kp.publicKey(), label: "Instant Passkey Account" });
  });

  it("returns null when no wallet is stored", () => {
    expect(restoreDemoWallet()).toBeNull();
  });

  it.each([
    ["not-json", "{"],
    ["null", "null"],
    ["missing secret", JSON.stringify({ kind: "passkey" })],
    ["numeric secret", JSON.stringify({ secret: 12, kind: "demo" })],
    ["public key instead of seed", JSON.stringify({ secret: Keypair.random().publicKey(), kind: "demo" })],
    ["truncated seed", JSON.stringify({ secret: Keypair.random().secret().slice(0, 20), kind: "passkey" })],
    ["empty object", "{}"],
  ])("discards corrupted session storage: %s", (_label, raw) => {
    storage.setItem(STORAGE_KEY, raw);
    expect(restoreDemoWallet()).toBeNull();
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("clears the stored wallet on request", () => {
    const kp = Keypair.random();
    storage.setItem(STORAGE_KEY, JSON.stringify({ secret: kp.secret(), kind: "demo" }));
    clearDemoWallet();
    expect(restoreDemoWallet()).toBeNull();
  });
});

describe("terminal validation edge cases", () => {
  const source = Keypair.random().publicKey();
  const recipient = Keypair.random().publicKey();

  it.each(["-0", "-0.1", "0.0000000", "00.1.2", "1e-6", "NaN", "Infinity", "-Infinity", "٥", "1,5"])(
    "rejects non-positive or non-decimal amount %j",
    (input) => {
      expect(() => validateAmount(input)).toThrowError(expect.objectContaining({ code: "INVALID_AMOUNT" }));
    },
  );

  it("rejects an amount that exceeds the available balance after the fee", () => {
    expect(() => validateAmount("1", "1.002", 30)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
    expect(validateAmount("0.5", "0.5", 0)).toBe(500_000n);
  });

  it("rejects a self-transfer even when the recipient has surrounding whitespace", () => {
    expect(() => validateRecipient(source, `  ${source}  `)).toThrowError(expect.objectContaining({ code: "SELF_TRANSFER" }));
  });

  it.each([
    "G" + "B".repeat(10),
    recipient.slice(0, 20),
    "M" + recipient.slice(1),
    "C" + recipient.slice(1),
    recipient + "A",
    " " ,
  ])("rejects invalid Stellar G-address %j", (address) => {
    expect(() => validateRecipient(source, address)).toThrowError(expect.objectContaining({ code: "INVALID_ADDRESS" }));
  });

  it("accepts a distinct valid recipient", () => {
    expect(validateRecipient(source, recipient)).toBe(recipient);
  });

  it("treats malformed balances as zero so spending is rejected", () => {
    expect(balanceToUg("")).toBe(0n);
    expect(balanceToUg("abc")).toBe(0n);
    expect(() => validateAmount("0.000001", "abc")).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
  });
});
