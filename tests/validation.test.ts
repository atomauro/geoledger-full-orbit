import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { bytesToHex, formatGrams, formatRatio, formatUsdE7, gramsToUg, shortId, toBigInt } from "@/lib/format";
import { balanceToUg, validateAmount, validateRecipient } from "@/lib/validation";

const alice = Keypair.random().publicKey();
const bob = Keypair.random().publicKey();

describe("amount validation", () => {
  it.each([
    ["0.000001", 1n],
    ["0.5", 500_000n],
    [" 2 ", 2_000_000n],
    ["5", 5_000_000n],
    ["5.000000", 5_000_000n],
  ])("accepts %s", (input, expected) => {
    expect(validateAmount(input)).toBe(expected);
  });

  it.each(["", " ", "0", "0.000000", "-1", "+1", "1e2", "NaN", "Infinity", ".5", "1.", "0.0000001", "5.000001", "1,000", "１"])(
    "rejects %j",
    (input) => expect(() => validateAmount(input)).toThrowError(expect.objectContaining({ code: "INVALID_AMOUNT" })),
  );

  it("allows spending an exact balance", () => {
    expect(validateAmount("2", "2.0000000")).toBe(2_000_000n);
  });

  it("rejects amounts above the available balance", () => {
    expect(() => validateAmount("2.000001", "2", 0)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
  });

  it("includes rounded-up transfer fees when provided", () => {
    expect(validateAmount("1", "1.003", 30)).toBe(1_000_000n);
    expect(() => validateAmount("1", "1.002999", 30)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
    expect(() => validateAmount("0.000001", "0.000001", 1)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_BALANCE" }));
  });

  it.each([
    ["0", 0n],
    ["10.0000000", 10_000_000n],
    ["1.2345678", 1_234_567n],
    ["unavailable", 0n],
    ["-1", 0n],
  ])("converts balance %s", (input, expected) => {
    expect(balanceToUg(input)).toBe(expected);
  });
});

describe("recipient validation", () => {
  it("accepts another valid account and trims surrounding whitespace", () => {
    expect(validateRecipient(alice, ` ${bob} 
`)).toBe(bob);
  });

  it("rejects self-transfers", () => {
    expect(() => validateRecipient(alice, alice)).toThrowError(expect.objectContaining({ code: "SELF_TRANSFER" }));
  });

  it.each(["", "alice", "G" + "A".repeat(55), alice.slice(0, -1), alice.toLowerCase(), Keypair.random().secret()])(
    "rejects invalid or non-public address %#",
    (address) => expect(() => validateRecipient(alice, address)).toThrowError(expect.objectContaining({ code: "INVALID_ADDRESS" })),
  );
});

describe("formatting edge cases", () => {
  it("formats negative, zero, and grouped amounts", () => {
    expect(formatGrams(-1_500_000n, 3)).toBe("-1.500");
    expect(formatGrams(0)).toBe("0.000000");
    expect(formatGrams(1_000_000_000_000n, 2)).toBe("1,000,000.00");
    expect(formatGrams(9, 0)).toBe("0");
  });

  it("parses only integer big integer values", () => {
    expect(toBigInt("-4")).toBe(-4n);
    expect(toBigInt("4.2")).toBe(0n);
    expect(toBigInt(2.9)).toBe(2n);
  });

  it("rejects excessive or non-decimal gram input", () => {
    expect(gramsToUg("1.2.3")).toBeNull();
    expect(gramsToUg("0x10")).toBeNull();
    expect(gramsToUg("000001")).toBe(1_000_000n);
  });

  it("handles empty identifiers and invalid ratios", () => {
    expect(shortId("")).toBe("");
    expect(shortId("abcdefghijkl", 6, 6)).toBe("abcdefghijkl");
    expect(formatRatio(1n, 0n)).toBe("n/a");
    expect(formatUsdE7("15000000")).toBe("$1.50");
    expect(bytesToHex(new Uint8Array())).toBe("");
    expect(bytesToHex({ 0: 255, 1: 1 })).toBe("ff01");
  });
});
