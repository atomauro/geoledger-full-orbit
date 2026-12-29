import { z } from "zod";
import { ACCOUNTS } from "@/lib/deployment";
import { checkTurnstile, guardRequest, isPublicKey } from "@/lib/server/guard";
import { fail, guardOrigin, handleError, json, readJson } from "@/lib/server/http";
import { clientIp, hitLimit, kvStore } from "@/lib/server/rate-limit";
import {
  authorizeTrustline,
  buildTrustlineXdr,
  fundWithFriendbot,
  holderStatus,
  sendStarterGrant,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

const body = z.strictObject({
  address: z.string().refine(isPublicKey, "Invalid Stellar public key."),
  turnstileToken: z.string().max(2048).optional(),
});

const GRANTS_PER_IP_PER_DAY = 3;
const GRANTS_PER_DAY = 30;
const DAY = 86_400;

export async function POST(request: Request) {
  const originBlock = await guardOrigin(request);
  if (originBlock) return originBlock;

  try {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return fail("Invalid onboarding request.", 400);
    const { address } = parsed.data;

    const guard = await guardRequest({
      request,
      scope: "onboarding",
      ipLimit: 8,
      windowSeconds: 600,
      requireTurnstile: false,
    });
    if (guard.response) return guard.response;
    const env = guard.env;

    // One Turnstile check opens a short-lived session for this address, covering the follow-up
    // call made after the holder signs the trustline.
    const store = kvStore(env.GUARD_KV);
    const sessionKey = `onboard-session:${address}`;
    const ip = clientIp(request.headers);
    if ((await store.get(sessionKey)) !== ip) {
      const verdict = await checkTurnstile(env, request, parsed.data.turnstileToken, "onboarding");
      if (verdict) return verdict;
      await store.put(sessionKey, ip, 900);
    }
    if (!env.STELLAR_ISSUER_SECRET || !env.STELLAR_TREASURY_SECRET) {
      return fail("Onboarding is not configured on this deployment.", 503);
    }

    const steps: { step: string; hash: string | null; detail: string }[] = [];
    let status = await holderStatus(address);

    if (!status.exists) {
      const hash = await fundWithFriendbot(address);
      steps.push({ step: "friendbot", hash, detail: "Account funded with Testnet XLM via Friendbot." });
      status = await holderStatus(address);
    }

    if (!status.hasTrustline) {
      const trustlineXdr = await buildTrustlineXdr(address);
      return json({
        ok: true,
        next: "sign_trustline",
        address,
        status,
        trustlineXdr,
        steps,
        message: "Sign the GLG trustline with your wallet, then continue onboarding.",
      });
    }

    if (!status.authorized) {
      const hash = await authorizeTrustline(env.STELLAR_ISSUER_SECRET, address);
      steps.push({ step: "issuer_authorize_trustline", hash, detail: "Issuer authorized the GLG trustline (AUTH_REQUIRED)." });
      status = await holderStatus(address);
    }

    const grantKey = `grant:${address}`;
    const alreadyGranted = (await store.get(grantKey)) !== null;
    let granted = false;

    if (!alreadyGranted && Number(status.glgBalance) < 10) {
      const ip = clientIp(request.headers);
      const perIp = await hitLimit(store, `grant-ip:${ip}`, GRANTS_PER_IP_PER_DAY, DAY);
      const global = perIp.ok ? await hitLimit(store, "grant-global", GRANTS_PER_DAY, DAY) : perIp;
      if (!perIp.ok || !global.ok) {
        return json({
          ok: true,
          next: "ready",
          address,
          status,
          steps,
          granted: false,
          message: "The daily Testnet allocation limit was reached. You can still use GLG you already hold.",
        });
      }
      const hash = await sendStarterGrant(env.STELLAR_TREASURY_SECRET, address);
      await store.put(grantKey, "1", 30 * DAY);
      granted = true;
      steps.push({ step: "treasury_grant_10_glg", hash, detail: "Treasury transferred 10 Testnet GLG." });
      status = await holderStatus(address);
    }

    return json({
      ok: true,
      next: "ready",
      address,
      status,
      steps,
      granted,
      treasury: ACCOUNTS.treasury,
      message: granted ? "Onboarding complete. 10 GLG credited." : "Account is ready to transact.",
    });
  } catch (err) {
    return handleError(err);
  }
}
