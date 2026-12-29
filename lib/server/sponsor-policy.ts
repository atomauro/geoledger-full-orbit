import { Address, type xdr, FeeBumpTransaction, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { CONTRACTS, GLG_ISSUER, NETWORK_PASSPHRASE } from "@/lib/deployment";

export const SPONSORABLE_CALLS: Record<string, readonly string[]> = {
  [CONTRACTS.glgSacController]: ["transfer_p2p_with_fee"],
  [CONTRACTS.redemptionEscrow]: ["request_redemption", "cancel_expired_redemption"],
};

export const MAX_SPONSOR_FEE_STROOPS = 5_000_000; // 0.5 XLM ceiling paid by the sponsor per fee-bump.
export const FEE_BUMP_SURCHARGE_STROOPS = 10_000;
export const MAX_INNER_FEE_STROOPS = MAX_SPONSOR_FEE_STROOPS - FEE_BUMP_SURCHARGE_STROOPS;
export const MAX_XDR_LENGTH = 20_000;

export interface PolicyResult {
  ok: boolean;
  reason?: string;
  source?: string;
  kind?: "soroban" | "trustline";
  call?: string;
}

/** Allows fee sponsorship only for the demo's own contract calls and the GLG trustline. */
export function inspectSponsorable(tx: Transaction | FeeBumpTransaction): PolicyResult {
  if (tx instanceof FeeBumpTransaction) return { ok: false, reason: "Fee-bump envelopes cannot be sponsored again." };
  if (tx.operations.length !== 1) return { ok: false, reason: "Exactly one operation is allowed." };
  if (tx.signatures.length === 0) return { ok: false, reason: "Transaction is not signed." };
  if (Number(tx.fee) > MAX_INNER_FEE_STROOPS) return { ok: false, reason: "Transaction fee exceeds the sponsorship cap." };

  const op = tx.operations[0];
  if (op.source && op.source !== tx.source) return { ok: false, reason: "Operation source must match the transaction source." };

  if (op.type === "changeTrust") {
    const line = op.line;
    if (typeof line === "string" || !("code" in line) || line.code !== "GLG" || line.issuer !== GLG_ISSUER) {
      return { ok: false, reason: "Only the GLG trustline can be sponsored." };
    }
    return { ok: true, source: tx.source, kind: "trustline" };
  }

  if (op.type === "invokeHostFunction") {
    const fn = op.func;
    if (fn.type !== "hostFunctionTypeInvokeContract") return { ok: false, reason: "Only contract invocations are allowed." };
    const invoke = fn.invokeContract;
    const contract = contractIdOf(invoke.contractAddress);
    const method = invoke.functionName.toString();
    const allowed = SPONSORABLE_CALLS[contract];
    if (!allowed || !allowed.includes(method)) return { ok: false, reason: "This contract call is not eligible for sponsorship." };
    if (op.auth?.some((a) => (a.credentials as unknown as { type?: string }).type !== "sorobanCredentialsSourceAccount")) {
      return { ok: false, reason: "Only source-account authorization is accepted." };
    }
    return { ok: true, source: tx.source, kind: "soroban", call: method };
  }

  return { ok: false, reason: "Operation type is not eligible for sponsorship." };
}

function contractIdOf(address: xdr.ScAddress): string {
  try {
    return Address.fromScAddress(address).toString();
  } catch {
    return "";
  }
}

export function parseEnvelope(signedXdr: string): Transaction | FeeBumpTransaction | null {
  if (typeof signedXdr !== "string" || signedXdr.length === 0 || signedXdr.length > MAX_XDR_LENGTH) return null;
  try {
    return TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  } catch {
    return null;
  }
}
