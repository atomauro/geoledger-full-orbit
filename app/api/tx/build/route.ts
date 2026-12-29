import { z } from "zod";
import { ACCOUNTS } from "@/lib/deployment";
import { guardRequest, isPublicKey } from "@/lib/server/guard";
import { fail, guardOrigin, handleError, json, readJson } from "@/lib/server/http";
import { buildSorobanXdr, buildTrustlineXdr, MAX_DEMO_AMOUNT_UG } from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

const amount = z
  .string()
  .regex(/^\d{1,12}$/, "Amount must be an integer in micrograms.")
  .transform((v) => BigInt(v))
  .refine((v) => v > 0n && v <= MAX_DEMO_AMOUNT_UG, "Amount must be between 0.000001 and 5 GLG.");

const body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("trustline"), source: z.string().refine(isPublicKey) }),
  z.object({
    kind: z.literal("transfer"),
    source: z.string().refine(isPublicKey),
    destination: z.string().refine(isPublicKey).default(ACCOUNTS.demo_merchant),
    amountUg: amount,
  }),
  z.object({
    kind: z.literal("redemption"),
    source: z.string().refine(isPublicKey),
    amountUg: amount,
    settlement: z.enum(["physical", "usdc"]),
  }),
  z.object({
    kind: z.literal("cancel"),
    source: z.string().refine(isPublicKey),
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
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid build request.", 400);

    const guard = await guardRequest({ request, scope: "build", ipLimit: 40, windowSeconds: 600, requireTurnstile: false });
    if (guard.response) return guard.response;

    const req = parsed.data;
    if (req.kind === "transfer" && req.destination === req.source) return fail("Choose a different recipient.", 400);

    const xdr = req.kind === "trustline" ? await buildTrustlineXdr(req.source) : await buildSorobanXdr(req);
    return json({ ok: true, xdr, kind: req.kind });
  } catch (err) {
    return handleError(err);
  }
}
