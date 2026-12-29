import { Transaction } from "@stellar/stellar-sdk";
import { validateRecipient } from "@/lib/validation";
import { z } from "zod";
import { checkTurnstile, guardRequest } from "@/lib/server/guard";
import { fail, guardOrigin, handleError, json, readJson } from "@/lib/server/http";
import { inspectSponsorable, MAX_XDR_LENGTH, parseEnvelope } from "@/lib/server/sponsor-policy";
import { clientIp, kvStore } from "@/lib/server/rate-limit";
import { holderStatus, sponsorAndSubmit } from "@/lib/server/stellar";
import { checkFunds, checkRecipient, sponsoredAction } from "@/lib/server/account-validation";

export const dynamic = "force-dynamic";

const body = z.strictObject({
  signedXdr: z.string().min(1).max(MAX_XDR_LENGTH),
  turnstileToken: z.string().max(2048).optional(),
});

export async function POST(request: Request) {
  const originBlock = await guardOrigin(request);
  if (originBlock) return originBlock;
  try {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return fail("Invalid sponsorship request.", 400);

    const guard = await guardRequest({
      request,
      scope: "sponsor",
      turnstileToken: parsed.data.turnstileToken,
      ipLimit: 20,
      windowSeconds: 600,
      requireTurnstile: false,
    });
    if (guard.response) return guard.response;
    const envelope = parseEnvelope(parsed.data.signedXdr);
    if (!envelope) return fail("Invalid transaction envelope. Prepare and sign a new transaction.", 400, { code: "VALIDATION_ERROR" });
    const policy = inspectSponsorable(envelope);
    if (!policy.ok) return fail(policy.reason ?? "Transaction is not eligible for sponsorship.", 422);

    // Trustline setup is covered by the onboarding session; other calls need a fresh Turnstile token.
    const store = kvStore(guard.env.GUARD_KV);
    const onboardingSession = policy.kind === "trustline" && (await store.get(`onboard-session:${policy.source}`)) === clientIp(request.headers);
    if (!onboardingSession) {
      const verdict = await checkTurnstile(guard.env, request, parsed.data.turnstileToken, "sponsor");
      if (verdict) return verdict;
    }

    if (!guard.env.STELLAR_SPONSOR_SECRET) return fail("Fee sponsorship is not configured on this deployment.", 503);

    const action = sponsoredAction(envelope as Transaction);
    if (action) {
      checkFunds(await holderStatus(action.source), action.amountUg);
      if (action.destination) {
        validateRecipient(action.source, action.destination);
        checkRecipient(await holderStatus(action.destination));
      }
    }

    const result = await sponsorAndSubmit(envelope as Transaction, guard.env.STELLAR_SPONSOR_SECRET);
    if (result.status === "PENDING") {
      return fail("Your transaction was submitted, but confirmation is still pending. Check Stellar Expert before submitting another transaction.", 504, {
        code: "TRANSACTION_PENDING",
        hash: result.hash,
        status: result.status,
      });
    }
    if (result.status !== "SUCCESS") {
      return fail("The transaction failed on Stellar Testnet. Check your GLG balance and trustline, then try again.", 502, { code: "TRANSACTION_FAILED", hash: result.hash, status: result.status });
    }
    return json({
      ok: true,
      hash: result.hash,
      feeBumpHash: result.feeBumpHash,
      status: result.status,
      kind: policy.kind,
      call: policy.call ?? null,
      returnValue: result.returnValue ?? null,
      explorer: `https://stellar.expert/explorer/testnet/tx/${result.hash}`,
      feeBumpExplorer: result.feeBumpHash ? `https://stellar.expert/explorer/testnet/tx/${result.feeBumpHash}` : null,
    });
  } catch (err) {
    return handleError(err);
  }
}
