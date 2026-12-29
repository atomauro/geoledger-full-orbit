import { StrKey } from "@stellar/stellar-sdk";
import { AppError } from "./errors";
import { formatGrams, gramsToUg } from "./format";

export const MAX_ACTION_UG = 5_000_000n;

export function isStellarAddress(value: string): boolean {
  return StrKey.isValidEd25519PublicKey(value);
}

/** Converts a Horizon balance to micrograms, retaining the six-decimal protocol precision. */
export function balanceToUg(balance: string): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(balance.trim());
  if (!match) return 0n;
  return BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0").slice(0, 6));
}

export function validateAmount(input: string, balance?: string, feeBps = 0): bigint {
  const amount = gramsToUg(input.trim());
  if (amount === null || amount <= 0n) {
    throw new AppError("Enter a positive amount in grams with up to 6 decimal places, for example 1 or 0.5.", { code: "INVALID_AMOUNT" });
  }
  if (amount > MAX_ACTION_UG) {
    throw new AppError("Each transaction supports up to 5 GLG. Enter a smaller amount.", { code: "INVALID_AMOUNT" });
  }
  if (balance !== undefined) {
    const available = balanceToUg(balance);
    const fee = (amount * BigInt(Math.max(0, Math.trunc(feeBps))) + 9_999n) / 10_000n;
    if (amount + fee > available) {
      throw new AppError(
        `Insufficient GLG balance. You have ${formatGrams(available, 3)} GLG available${fee > 0n ? " and transfers include a fee" : ""}. Enter a smaller amount.`,
        { code: "INSUFFICIENT_BALANCE" },
      );
    }
  }
  return amount;
}

export function validateRecipient(source: string, recipient: string): string {
  const address = recipient.trim();
  if (!isStellarAddress(address)) {
    throw new AppError("Enter a valid Stellar recipient address starting with G. Check the address for typing errors.", { code: "INVALID_ADDRESS" });
  }
  if (address === source) {
    throw new AppError("You cannot send GLG to your own wallet. Enter a different recipient address.", { code: "SELF_TRANSFER" });
  }
  return address;
}
