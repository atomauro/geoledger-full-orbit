import { z } from "zod";
import { isTimeoutError } from "@/lib/errors";
import { fail, handleError, json } from "@/lib/server/http";
import { isPublicKey } from "@/lib/server/guard";
import { holderStatus } from "@/lib/server/stellar";
import { simulateRead } from "@/lib/server/simulate";
import { CONTRACTS } from "@/lib/deployment";
import { nativeToScVal } from "@stellar/stellar-sdk";
import { bytesToHex, toBigInt } from "@/lib/format";

export const dynamic = "force-dynamic";

const query = z.object({ address: z.string().refine(isPublicKey) });

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address");
  const parsed = query.safeParse({ address });
  if (!parsed.success) return fail("Enter a valid Stellar public address starting with G.", 400, { code: "INVALID_ADDRESS" });
  try {
    const [status, redemptions] = await Promise.all([
      holderStatus(parsed.data.address),
      simulateRead<Record<string, unknown>[]>(CONTRACTS.redemptionEscrow, "list_user_redemptions", [
        nativeToScVal(parsed.data.address, { type: "address" }),
      ]).catch(() => []),
    ]);
    const statusNames = ["Pending", "Fulfilled", "Cancelled"];
    return json({
      ok: true,
      address: parsed.data.address,
      ...status,
      redemptions: (redemptions ?? []).map((r) => ({
        id: Number(r.id),
        amountUg: toBigInt(r.amount_ug).toString(),
        status: statusNames[Number(r.status)] ?? "Unknown",
        settlement: Number(r.settlement_mode) === 0 ? "Physical delivery" : "USDC settlement",
        expiresAt: Number(r.expires_at),
        vaultId: bytesToHex(r.vault_id),
      })),
    });
  } catch (err) {
    if (isTimeoutError(err)) return handleError(err);
    return fail("Unable to load the account from Stellar Testnet. Refresh your account and try again.", 502);
  }
}
