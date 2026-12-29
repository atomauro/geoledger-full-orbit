import { scValToNative, type Transaction } from "@stellar/stellar-sdk";
import { CONTRACTS } from "@/lib/deployment";
import { AppError } from "@/lib/errors";
import { balanceToUg, MAX_ACTION_UG } from "@/lib/validation";
import { formatGrams } from "@/lib/format";
import { Address } from "@stellar/stellar-sdk";
import type { HolderStatus } from "./stellar";

export function checkFunds(status: HolderStatus, amountUg: bigint): void {
  if (!status.exists || !status.hasTrustline || !status.authorized) {
    throw new AppError("Initialize your account to create and authorize a GLG trustline before transacting.", { code: "VALIDATION_ERROR", status: 409 });
  }
  const available = balanceToUg(status.glgBalance);
  if (available < amountUg) {
    throw new AppError(
      `Insufficient GLG balance. You have ${formatGrams(available, 3)} GLG available. Enter a smaller amount.`,
      { code: "INSUFFICIENT_BALANCE", status: 422 },
    );
  }
}

export function checkRecipient(status: HolderStatus): void {
  if (!status.exists || !status.hasTrustline || !status.authorized) {
    throw new AppError("The recipient does not have an authorized GLG trustline. Choose another recipient or ask them to initialize their account.", {
      code: "INVALID_ADDRESS",
      status: 422,
    });
  }
}

/** Extracts user actions from an envelope that has already passed the sponsorship policy. */
export function sponsoredAction(tx: Transaction): { source: string; destination?: string; amountUg: bigint } | null {
  const op = tx.operations[0];
  if (!op || op.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") return null;
  const call = op.func.invokeContract;
  const contract = Address.fromScAddress(call.contractAddress).toString();
  const method = call.functionName.toString();
  const transfer = contract === CONTRACTS.glgSacController && method === "transfer_p2p_with_fee";
  const redemption = contract === CONTRACTS.redemptionEscrow && method === "request_redemption";
  if (!transfer && !redemption) return null;

  const args = call.args;
  const amountIndex = transfer ? 2 : 1;
  if (args.length <= amountIndex) throw new AppError("Invalid transaction arguments. Prepare a new transaction.", { code: "VALIDATION_ERROR", status: 400 });

  let source: unknown;
  let destination: unknown;
  let amount: unknown;
  try {
    source = scValToNative(args[0]);
    if (transfer) destination = scValToNative(args[1]);
    amount = scValToNative(args[amountIndex]);
  } catch {
    throw new AppError("Invalid transaction arguments. Prepare a new transaction.", { code: "VALIDATION_ERROR", status: 400 });
  }
  if (source !== tx.source || (transfer && typeof destination !== "string")) {
    throw new AppError("Transaction accounts do not match the signing wallet. Prepare a new transaction.", { code: "VALIDATION_ERROR", status: 400 });
  }
  if (typeof amount !== "bigint" || amount <= 0n || amount > MAX_ACTION_UG) {
    throw new AppError("Amount must be between 0.000001 and 5 GLG.", { code: "INVALID_AMOUNT", status: 400 });
  }
  return { source: tx.source, amountUg: amount, ...(transfer ? { destination: destination as string } : {}) };
}
