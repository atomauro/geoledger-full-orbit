import { z } from "zod";
import { ACCOUNTS } from "@/lib/deployment";
import { guardRequest, isPublicKey } from "@/lib/server/guard";
import { fail, guardOrigin, handleError, json, readJson } from "@/lib/server/http";
import { buildSorobanXdr, buildTrustlineXdr, holderStatus, MAX_DEMO_AMOUNT_UG } from "@/lib/server/stellar";
import { checkFunds, checkRecipient } from "@/lib/server/account-validation";
import { validateRecipient } from "@/lib/validation";

export const dynamic = "force-dynamic";

const amount = z
  .string()
  .regex(/^\d{1,12}$/, "Amount must be an integer in micrograms.")
  .transform((v) => BigInt(v))
  .refine((v) => v > 0n && v <= MAX_DEMO_AMOUNT_UG, "Amount must be between 0.000001 and 5 GLG.");

const body = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("trustline"), source: z.string().refine(isPublicKey, "Enter a valid Stellar public address starting with G.") }),
  z.strictObject({
    kind: z.literal("transfer"),
    source: z.string().refine(isPublicKey, "Enter a valid Stellar public address starting with G."),
    destination: z.string().refine(isPublicKey, "Enter a valid Stellar public address starting with G.").default(ACCOUNTS.demo_merchant),
    amountUg: amount,
  }),
  z.strictObject({
    kind: z.literal("redemption"),
    source: z.string().refine(isPublicKey, "Enter a valid Stellar public address starting with G."),
    amountUg: amount,
    settlement: z.enum(["physical", "usdc"]),
  }),
  z.strictObject({
    kind: z.literal("cancel"),
    source: z.string().refine(isPublicKey, "Enter a valid Stellar public address starting with G."),
    redemptionId: z.string().regex(/^\d{1,12}$/).transform((v) => BigInt(v)),
  }),
]);

export async function POST(request: Request) {
  const originBlock = await guardOrigin(request);
  if (originBlock) return originBlock;
  try {
    const raw = (await readJson(request)) as Record<string, unknown>;
    if (raw && raw.kind === "transfer" && raw.destination === undefined) raw.destination = ACCOUNTS.demo_merchant;
    const parsed = body.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      const code = field === "source" || field === "destination" ? "INVALID_ADDRESS" : field === "amountUg" ? "INVALID_AMOUNT" : "VALIDATION_ERROR";
      return fail(issue?.message ?? "Invalid build request.", 400, { code });
    }

    const guard = await guardRequest({ request, scope: "build", ipLimit: 40, windowSeconds: 600, requireTurnstile: false });
    if (guard.response) return guard.response;

    const req = parsed.data;
    if (req.kind === "transfer" || req.kind === "redemption") {
      if (req.kind === "transfer") validateRecipient(req.source, req.destination);
      checkFunds(await holderStatus(req.source), req.amountUg);
      if (req.kind === "transfer") checkRecipient(await holderStatus(req.destination));
    }

    const xdr = req.kind === "trustline" ? await buildTrustlineXdr(req.source) : await buildSorobanXdr(req);
    return json({ ok: true, xdr, kind: req.kind });
  } catch (err) {
    return handleError(err);
  }
}
