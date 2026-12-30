"use client";

import { ComplianceFlagBadge } from "./compliance-flag";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Fingerprint, LoaderCircle } from "lucide-react";
import { ACCOUNTS, explorer } from "@/lib/deployment";
import { formatGrams, shortId } from "@/lib/format";
import { useProtocolSnapshot } from "./protocol-provider";
import { TerminalProtocolSkeleton } from "./skeletons";
import {
  clearDemoWallet,
  connectKitWallet,
  createDemoWallet,
  disconnectKitWallet,
  restoreDemoWallet,
  signWithWallet,
  type ActiveWallet,
} from "@/lib/client/wallet";
import { sileo } from "sileo";
import { transactionToast } from "./transaction-toast";
import { postJson, requestJson } from "@/lib/client/request";
import { AppError, normalizeError } from "@/lib/errors";
import { validateAmount, validateRecipient } from "@/lib/validation";
import { WalletAddress } from "./wallet-address";
import { Turnstile, TURNSTILE_ENABLED, type TurnstileHandle } from "./turnstile";
import { useTheme } from "./theme-provider";
import { GradientASCII } from "./brand/GradientASCII";
import "./brand/GradientASCII.css";
import { StellarLogo } from "./brand/StellarLogo";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { UsdcLogo } from "./brand/UsdcLogo";
import { RedemptionRow, SettlementIcon } from "./redemptions";
import { Badge, ExplorerLink, Panel } from "./ui";
import { Pagination, usePagination } from "./pagination";
import { useI18n } from "./locale-provider";
import { fmt, translateFeeBucket, translateMessage, translateWalletLabel } from "@/lib/i18n";

interface HolderStatus {
  exists: boolean;
  hasTrustline: boolean;
  authorized: boolean;
  glgBalance: string;
  xlmBalance: string;
  redemptions: { id: number; amountUg: string; status: string; settlement: string }[];
}

interface StepLog {
  step: string;
  hash: string | null;
  detail: string;
}

interface TxResult {
  title: string;
  hash: string;
  feeBumpHash?: string | null;
  note?: string;
}

const EMPTY: readonly never[] = [];

function reverseRedemptions<T>(items: readonly T[]): readonly T[] {
  return [...items].reverse();
}

export function Playground() {
  const { theme } = useTheme();
  const { m, locale } = useI18n();
  const t = m.terminal;
  const [wallet, setWallet] = useState<ActiveWallet | null>(null);
  const [holder, setHolder] = useState<HolderStatus | null>(null);
  const { data: snapshot, refresh: refreshProtocolSnapshot } = useProtocolSnapshot();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<AppError | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(0);
  const running = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) setRetryAt(0);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const [steps, setSteps] = useState<StepLog[]>([]);
  const [onboardingPhase, setOnboardingPhase] = useState<number | null>(null);
  const [txPhase, setTxPhase] = useState<"preparing" | "signing" | "submitting" | null>(null);
  const [completedOnboarding, setCompletedOnboarding] = useState(0);
  const [results, setResults] = useState<TxResult[]>([]);
  const [tokens, setTokens] = useState<{ onboarding: string | null; sponsor: string | null }>({ onboarding: null, sponsor: null });
  const tokenState = useRef(tokens);
  useEffect(() => {
    tokenState.current = tokens;
  }, [tokens]);
  const onboardingWidget = useRef<TurnstileHandle>(null);
  const sponsorWidget = useRef<TurnstileHandle>(null);

  const [transferAmount, setTransferAmount] = useState("1");
  const [destination, setDestination] = useState<string>(ACCOUNTS.demo_merchant);
  const [redeemAmount, setRedeemAmount] = useState("2");
  const [settlement, setSettlement] = useState<"physical" | "usdc">("physical");

  const refreshHolder = useCallback(async (address: string) => {
    const data = await requestJson<HolderStatus>(`/api/account?address=${encodeURIComponent(address)}`, { cache: "no-store" }, 30_000);
    setHolder(data);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    await refreshProtocolSnapshot(true);
  }, [refreshProtocolSnapshot]);

  const latestActions = useRef<Record<string, () => Promise<void>>>({});
  useEffect(() => {
    latestActions.current = {
      passkey: () => connect("passkey"),
      kit: () => connect("kit"),
      disconnect,
      onboard,
      transfer,
      redeem,
    };
  });

  useEffect(() => {
    queueMicrotask(() => {
      const restored = restoreDemoWallet();
      if (restored) setWallet(restored);
    });
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      if (wallet) void refreshHolder(wallet.address).catch((err) => {
        const normalized = normalizeError(err);
        setError(normalized.message);
        setProblem(normalized);
        setRetry(() => () => void refreshHolder(wallet.address).then(() => { setError(null); setProblem(null); }).catch((e) => setError(normalizeError(e).message)));
      });
      else setHolder(null);
    });
  }, [wallet, refreshHolder]);

  async function run(label: string, fn: () => Promise<void>) {
    if (running.current) return;
    if (retryAt > Date.now() && label !== "disconnect") {
      const seconds = Math.ceil((retryAt - Date.now()) / 1000);
      setError(fmt(t.waitSeconds, { n: seconds, unit: seconds === 1 ? t.second : t.seconds }));
      return;
    }
    running.current = true;
    setBusy(label);
    setError(null);
    setProblem(null);
    setRetry(null);
    try {
      await fn();
    } catch (err) {
      const normalized = normalizeError(err);
      const message = normalized.message;
      setError(message);
      setProblem(normalized);
      if (normalized.code === "RATE_LIMITED") {
        const current = Date.now();
        setNow(current);
        setRetryAt(current + (normalized.retryAfter ?? 30) * 1000);
      }
      if (label === "onboard") onboardingWidget.current?.reset();
      if (label === "transfer" || label === "redeem") sponsorWidget.current?.reset();
      if (normalized.uncertain) {
        setRetry(() => () => void run("refresh", async () => {
          if (wallet) await refreshHolder(wallet.address);
          await refreshSnapshot();
        }));
      } else {
        setRetry(() => () => {
          const latest = latestActions.current[label];
          if (latest) void latest();
          else void run(label, fn);
        });
      }
      sileo.error({
        title: normalized.code === "SIGNATURE_REJECTED" ? t.errCancelled : normalized.uncertain ? t.toastCheckStatus : t.toastFailed,
        description: translateMessage(locale, message),
        duration: 7000,
      });
    } finally {
      running.current = false;
      setBusy(null);
      setTxPhase(null);
    }
  }

  const connect = (mode: "passkey" | "kit") =>
    run(mode, async () => {
      const next = mode === "kit" ? await connectKitWallet() : await createDemoWallet(true);
      setHolder(null);
      setCompletedOnboarding(0);
      setWallet(next);
      setSteps([]);
      sileo.success({ title: t.walletConnected, description: t.walletConnectedDesc });
    });

  const disconnect = () =>
    run("disconnect", async () => {
      if (wallet?.kind === "kit") await disconnectKitWallet();
      else clearDemoWallet();
      setWallet(null);
      setHolder(null);
      setCompletedOnboarding(0);
      setResults([]);
      setSteps([]);
      sileo.info({ title: t.walletDisconnected, description: t.walletDisconnectedDesc });
    });

  const ready = Boolean(holder?.hasTrustline && holder.authorized && Number(holder.glgBalance) > 0);

  const onboard = () =>
    run("onboard", async () => {
      if (!wallet) return;
      const verificationToken = tokenState.current.onboarding;
      if (TURNSTILE_ENABLED && !verificationToken) {
        throw new AppError(t.securityBeforeInit, { code: "TURNSTILE_REQUIRED" });
      }
      type OnboardResponse = { next: "sign_trustline" | "ready"; trustlineXdr?: string; steps: StepLog[]; message: string; granted?: boolean };
      try {
        setOnboardingPhase(!holder?.exists ? 0 : !holder.hasTrustline ? 1 : !holder.authorized ? 2 : 3);
        let res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address, turnstileToken: verificationToken ?? undefined });
        onboardingWidget.current?.reset();
        const recorded = [...res.steps];
        setSteps((prev) => [...prev, ...res.steps]);

        if (res.next === "sign_trustline" && res.trustlineXdr) {
          setCompletedOnboarding(1);
          setOnboardingPhase(1);
          sileo.info({ title: t.approveTrustline, description: t.approveTrustlineDesc });
          const signed = await signWithWallet(wallet, res.trustlineXdr);
          const submitted = await postJson<{ hash: string; feeBumpHash?: string }>("/api/sponsor", { signedXdr: signed });
          recorded.push({ step: "holder_change_trust_glg", hash: submitted.hash, detail: t.trustlineSignedStep });
          setSteps((prev) => [...prev, { step: "holder_change_trust_glg", hash: submitted.hash, detail: t.trustlineSignedStep }]);
          setCompletedOnboarding(2);
          setOnboardingPhase(2);
          sileo.info({ title: t.trustlineSigned, description: t.trustlineSignedDesc });
          res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address });
          recorded.push(...res.steps);
          setSteps((prev) => [...prev, ...res.steps]);
        }
        await refreshAfterTransaction(wallet.address);
        if (res.granted === false) {
          sileo.warning({ title: t.allocationLimit, description: translateMessage(locale, res.message) });
        } else {
          const setupHash = [...recorded].reverse().find((step) => step.hash)?.hash;
          const setupDescription = res.message ? translateMessage(locale, res.message) : t.accountInitializedDesc;
          if (setupHash) transactionToast(t.accountInitialized, setupDescription, setupHash, m.common.viewOnExplorer);
          else sileo.success({ title: t.accountInitialized, description: setupDescription });
        }
      } catch (err) {
        await refreshHolder(wallet.address).catch(() => undefined);
        throw err;
      } finally {
        setOnboardingPhase(null);
      }
    });


  async function refreshAfterTransaction(address: string) {
    const updated = await Promise.allSettled([refreshHolder(address), refreshSnapshot()]);
    if (updated.some((r) => r.status === "rejected")) {
      sileo.warning({ title: t.txConfirmed, description: t.txConfirmedDesc });
    }
  }

  const signAndSponsor = async (unsignedXdr: string) => {
    if (!wallet) throw new Error(t.connectForGlg);
    setTxPhase("signing");
    const signedXdr = await signWithWallet(wallet, unsignedXdr);
    setTxPhase("submitting");
    const result = await postJson<{ hash: string; feeBumpHash?: string; returnValue?: string | null }>("/api/sponsor", {
      signedXdr,
      turnstileToken: tokenState.current.sponsor ?? undefined,
    });
    sponsorWidget.current?.reset();
    return result;
  };

  const transfer = () =>
    run("transfer", async () => {
      if (!wallet) return;
      const recipient = validateRecipient(wallet.address, destination);
      const feeBps = destination.trim() === ACCOUNTS.demo_merchant ? 0 : (snapshot?.fees.transferFeeBps ?? 30);
      const ug = validateAmount(transferAmount, holder?.glgBalance, feeBps);
      if (TURNSTILE_ENABLED && !tokenState.current.sponsor) {
        throw new AppError(translateMessage(locale, "Complete the security check in Transaction protection before sending GLG."), { code: "TURNSTILE_REQUIRED" });
      }
      setTxPhase("preparing");
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "transfer", source: wallet.address, destination: recipient, amountUg: ug.toString() });
      const result = await signAndSponsor(built.xdr);
      transactionToast(t.transferConfirmed, fmt(t.transferConfirmedDesc, { amount: transferAmount.trim() }), result.hash, m.common.viewOnExplorer);
      setResults((prev) => [{ title: fmt(t.transferResultTitle, { amount: transferAmount.trim() }), hash: result.hash, feeBumpHash: result.feeBumpHash, note: t.transferResultNote }, ...prev]);
      await refreshAfterTransaction(wallet.address);
    });

  const redeem = () =>
    run("redeem", async () => {
      if (!wallet) return;
      const ug = validateAmount(redeemAmount, holder?.glgBalance);
      if (TURNSTILE_ENABLED && !tokenState.current.sponsor) {
        throw new AppError(translateMessage(locale, "Complete the security check in Transaction protection before opening a redemption."), { code: "TURNSTILE_REQUIRED" });
      }
      setTxPhase("preparing");
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "redemption", source: wallet.address, amountUg: ug.toString(), settlement });
      const result = await signAndSponsor(built.xdr);
      transactionToast(t.redemptionOpened, fmt(settlement === "physical" ? t.redemptionOpenedPhysical : t.redemptionOpenedUsdc, { amount: redeemAmount.trim() }), result.hash, m.common.viewOnExplorer);
      setResults((prev) => [
        {
          title: fmt(t.redemptionResultTitle, { id: result.returnValue ?? "?", amount: redeemAmount.trim() }),
          hash: result.hash,
          feeBumpHash: result.feeBumpHash,
          note: settlement === "physical" ? t.physicalDelivery : t.usdcSettlement,
        },
        ...prev,
      ]);
      await refreshAfterTransaction(wallet.address);
    });

  const validationMessage = (validate: () => unknown): string | null => {
    try {
      validate();
      return null;
    } catch (err) {
      return err instanceof Error ? translateMessage(locale, err.message) : t.checkValue;
    }
  };
  const transferFeeBps = destination.trim() === ACCOUNTS.demo_merchant ? 0 : (snapshot?.fees.transferFeeBps ?? 30);
  const transferError = validationMessage(() => validateAmount(transferAmount, ready ? holder?.glgBalance : undefined, transferFeeBps));
  const recipientError = wallet ? validationMessage(() => validateRecipient(wallet.address, destination)) : null;
  const redeemError = validationMessage(() => validateAmount(redeemAmount, ready ? holder?.glgBalance : undefined));

  const onboardingSteps = [
    { title: t.onboarding[0].title, description: t.onboarding[0].description, done: Boolean(holder?.exists) || completedOnboarding >= 1 },
    { title: t.onboarding[1].title, description: t.onboarding[1].description, done: Boolean(holder?.hasTrustline) || completedOnboarding >= 2 },
    { title: t.onboarding[2].title, description: t.onboarding[2].description, done: Boolean(holder?.authorized) },
    { title: t.onboarding[3].title, description: t.onboarding[3].description, done: Number(holder?.glgBalance ?? 0) > 0 },
  ];
  const activeOnboarding = onboardingPhase ?? onboardingSteps.findIndex((step) => !step.done);
  const completedCount = onboardingSteps.filter((step) => step.done).length;
  const submitted = usePagination(results, undefined, results[0]?.hash);
  const setupActivity = usePagination(steps);
  const ownRedemptions = usePagination(holder?.redemptions ?? EMPTY);
  const protocolRedemptions = usePagination(snapshot?.escrow.redemptions ?? EMPTY, reverseRedemptions);

  const onboardingButton = busy === "onboard"
    ? t.busyPhases[onboardingPhase ?? 0]
    : t.initTitle;

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-gold/25 bg-hero p-6 sm:p-8">
        <GradientASCII
          shape="rise"
          autoMorph
          clickEffect="wave"
          theme={theme}
          scale={1.14}
          softness={0.56}
          flow={0.64}
          density={0.92}
          opacity={0.85}
          flicker={0.14}
          depth={0.26}
          cellSize={14}
          radius={0.15}
          mouseInteraction
          className="absolute inset-0 z-0 h-full w-full"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r rtl:bg-gradient-to-l from-hero-overlay/95 via-hero-overlay/75 to-hero-overlay/40" />
        <div className="relative z-10">
          <div className="flex flex-wrap gap-2">
            <Badge><StellarLogo className="h-[18px] w-[18px]" />{m.common.network}</Badge>
            <Badge tone="green">{t.badgeSigned}</Badge>
            <Badge tone="blue">{t.badgeSponsored}</Badge>
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
          <p className="mt-3 max-w-3xl text-text-soft">
            {t.subtitle}
          </p>
        </div>
      </section>

      <ol aria-label={t.stepsLabel} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["connect-wallet", t.steps[0].title, t.steps[0].body, Boolean(wallet)],
          ["initialize-account", t.steps[1].title, t.steps[1].body, ready],
          ["transfer-gold", t.steps[2].title, t.steps[2].body, false],
          ["redeem-gold", t.steps[3].title, t.steps[3].body, false],
        ].map(([id, title, body, done], i) => (
          <li key={String(id)} className="min-w-0">
            <a href={`#${String(id)}`} className="flex h-full flex-col gap-2.5 rounded-2xl border border-border/80 bg-card/70 p-3.5 transition-colors hover:border-gold/40 sm:flex-row sm:gap-3 sm:p-4">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "border border-emerald-400/30 bg-emerald-500/15 text-success-soft" : "gold-gradient-btn text-black"}`}>
                {done ? <Check aria-label={t.completed} className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{String(title)}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {i === 3 ? <>{String(body).split("{usdc}")[0]}<UsdcLogo className="mx-0.5 h-[18px] w-[18px]" />{String(body).split("{usdc}")[1]}</> : String(body)}
                </p>
              </div>
            </a>
          </li>
        ))}
      </ol>

      {error && (
        <div ref={errorRef} role="alert" className="scroll-mt-24 rounded-xl border border-rose/30 bg-rose/10 px-4 py-4 text-sm text-rose">
          <p className="font-semibold">
            {problem?.code === "SIGNATURE_REJECTED" ? t.errCancelled : problem?.uncertain ? t.errCheckStatus : problem?.code === "RATE_LIMITED" ? t.errRateLimited : t.errGeneric}
          </p>
          <p className="mt-1 leading-relaxed text-foreground">{translateMessage(locale, error)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {retry && (
              <button type="button" disabled={busy !== null || retryAt > now} onClick={retry} className="min-h-11 rounded-lg border border-rose/40 bg-background/60 px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50">
                {retryAt > now ? fmt(t.tryAgainIn, { n: Math.ceil((retryAt - now) / 1000) }) : problem?.uncertain ? t.refreshAccount : t.tryAgain}
              </button>
            )}
            {problem?.hash && <ExplorerLink href={explorer.tx(problem.hash)} branded>{m.common.viewOnExplorer}</ExplorerLink>}
            <button type="button" onClick={() => { setError(null); setProblem(null); setRetry(null); }} className="min-h-11 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground">{t.dismiss}</button>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div id="connect-wallet" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow={t.step1} title={t.connectTitle} description={t.connectDesc} action={wallet ? <Badge tone="green">{t.connected}</Badge> : undefined}>
          {!wallet ? (
            <div className="space-y-3">
              <button onClick={() => connect("passkey")} disabled={busy !== null} className="flex w-full items-center gap-3.5 rounded-xl gold-gradient-btn px-4 py-4 text-start font-semibold text-black transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-gold-bright disabled:opacity-60 sm:px-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/10">
                  {busy === "passkey" ? <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" /> : <Fingerprint aria-hidden className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug">{busy === "passkey" ? t.creatingWallet : t.createPasskey}</span>
                  <span className="mt-1 block text-sm font-normal leading-relaxed text-black/80">{t.passkeyHint}</span>
                </span>
                <ArrowRight aria-hidden className="hidden h-4 w-4 shrink-0 sm:block rtl:rotate-180" />
              </button>
              <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground" aria-hidden="true">
                <span className="h-px flex-1 bg-border" />
                {t.or}
                <span className="h-px flex-1 bg-border" />
              </div>
              <button onClick={() => connect("kit")} disabled={busy !== null} className="flex w-full items-center gap-3.5 rounded-xl border border-gold/30 px-4 py-4 text-start font-semibold text-gold-bright transition hover:bg-gold/10 focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-60 sm:px-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-foreground">
                  {busy === "kit" ? <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" /> : <StellarLogo className="h-6 w-6" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug">{busy === "kit" ? t.openingSelector : t.connectKit}</span>
                  <span className="mt-1 block text-sm font-normal leading-relaxed text-muted-foreground">{t.kitHint}</span>
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge tone={wallet.kind === "kit" ? "neutral" : "gold"}>
                      {wallet.kind === "kit" ? <StellarLogo className="h-[18px] w-[18px]" /> : <Fingerprint aria-hidden className="h-3.5 w-3.5" />}
                      {translateWalletLabel(locale, wallet.label)}
                    </Badge>
                  </div>
                  <button type="button" onClick={disconnect} disabled={busy !== null} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50">{t.disconnect}</button>
                </div>
                <WalletAddress key={wallet.address} address={wallet.address} />
                {holder ? (
                  <dl className="mt-3 grid grid-cols-3 divide-x divide-border rtl:divide-x-reverse overflow-hidden rounded-xl border border-border bg-background/40">
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground"><GlgTokenLogo className="h-5 w-5" />GLG</dt>
                      <dd className="max-w-full text-lg font-semibold leading-tight text-gold-bright tabular-nums [overflow-wrap:anywhere]">{Number(holder.glgBalance).toLocaleString("en-US", { maximumFractionDigits: 4 })}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground"><StellarLogo className="h-5 w-5 text-foreground" />XLM</dt>
                      <dd className="max-w-full text-lg font-semibold leading-tight text-foreground tabular-nums [overflow-wrap:anywhere]">{Number(holder.xlmBalance).toLocaleString("en-US", { maximumFractionDigits: 2 })}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="text-xs font-medium text-muted-foreground">{t.trustline}</dt>
                      <dd>
                        <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-full border px-2 py-1 text-xs font-semibold ${holder.hasTrustline && holder.authorized ? "border-emerald-400/30 bg-emerald-500/10 text-success-soft" : "border-amber-400/30 bg-amber-400/10 text-warning-soft"}`}>
                          {holder.hasTrustline && holder.authorized ? t.authorized : t.pending}
                        </span>
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p role="status" className="mt-3 rounded-xl border border-border px-3 py-4 text-center text-sm text-muted-foreground">{t.loadingBalances}</p>
                )}
              </div>
              {wallet.kind !== "kit" && (
                <p className="text-xs leading-relaxed text-muted-foreground">{t.keyNote}</p>
              )}
            </div>
          )}
        </Panel>
        </div>

        <div id="initialize-account" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel
          eyebrow={t.step2}
          title={t.initTitle}
          description={t.initDesc}
          action={ready ? <Badge tone="green">{t.ready}</Badge> : <Badge tone="neutral">{fmt(t.progressCount, { n: completedCount })}</Badge>}
        >
          <ol className="space-y-2.5" aria-label={t.initProgress}>
            {onboardingSteps.map((step, i) => {
              const active = !step.done && i === activeOnboarding;
              return (
                <li
                  key={step.title}
                  aria-current={active ? "step" : undefined}
                  className={`flex items-center gap-3.5 rounded-xl border px-3.5 py-4 transition-colors sm:px-4 ${
                    active ? "border-gold/45 bg-gold/[0.08]" : step.done ? "border-emerald-500/20 bg-emerald-500/[0.04]" : "border-border/80 bg-surface-subtle"
                  }`}
                >
                  <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${
                    step.done ? "border border-emerald-400/30 bg-emerald-500/15 text-success-soft"
                    : active ? "gold-gradient-btn"
                    : "border border-subtle-line bg-surface-subtle text-muted-foreground"
                  }`}>
                    {step.done ? <Check className="h-4 w-4" strokeWidth={2.5} />
                      : active && busy === "onboard" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : i + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
                    <span className={`text-base font-semibold leading-snug ${active ? "text-gold-bright" : "text-foreground"}`}>
                      {(i === 1 || i === 3) && <GlgTokenLogo className="me-2 h-5 w-5" />}
                      {step.title}
                      <span className="sr-only">{step.done ? t.srCompleted : active ? t.srCurrent : t.srUpcoming}</span>
                    </span>
                    <span className="block text-sm leading-relaxed text-muted-foreground">
                      {i === 2 ? <>{t.complianceBefore}<ComplianceFlagBadge flag="AUTH_REQUIRED" className="text-xs" />)</> : step.description}
                    </span>
                  </span>
                  {active && (
                    <span className="hidden shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold-bright sm:inline-flex">
                      {busy === "onboard" ? t.inProgress : t.next}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <div className={ready ? "hidden" : "mt-4"}>
            {!ready && wallet && <p className="mb-2 text-sm text-muted-foreground">{t.securityBeforeInit}</p>}
            <Turnstile ref={onboardingWidget} action="onboarding" onToken={(t) => setTokens((p) => ({ ...p, onboarding: t }))} />
          </div>
          {ready ? (
            <div className="mt-4 space-y-3">
              <p role="status" className="flex items-center gap-2 text-sm font-medium text-success-soft">
                <Check aria-hidden className="h-4 w-4 shrink-0" />
                {t.accountReady}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <a href="#transfer-gold" className="gold-gradient-btn flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition hover:brightness-110">{t.continueSend} <ArrowRight aria-hidden className="h-4 w-4 rtl:rotate-180" /></a>
                <a href="#redeem-gold" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gold/30 px-4 py-3 text-sm font-semibold text-gold-bright transition hover:bg-gold/10">{t.redeemGold} <ArrowRight aria-hidden className="h-4 w-4 rtl:rotate-180" /></a>
              </div>
              <button onClick={() => void (wallet && refreshHolder(wallet.address).catch(() => setError(t.refreshFailed)))} disabled={busy !== null} className="w-full py-1 text-center text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">{t.refreshAccount}</button>
            </div>
          ) : !wallet ? (
            <div className="mt-4">
              <a href="#connect-wallet" onClick={() => document.querySelector<HTMLButtonElement>("#connect-wallet button")?.focus({ preventScroll: true })} className="gold-gradient-btn flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center text-base font-semibold transition hover:brightness-110">
                {t.initTitle}
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0 rtl:rotate-180" />
              </a>
              <p className="mt-2 text-center text-sm text-muted-foreground">{t.connectForGlg}</p>
            </div>
          ) : (
            <>
              <button onClick={onboard} disabled={busy !== null || retryAt > now} className="gold-gradient-btn mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center font-semibold text-black transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-gold-bright disabled:cursor-not-allowed disabled:opacity-60">
                <span aria-live="polite">{onboardingButton}</span>
                {busy === "onboard" ? <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin" /> : <ArrowRight aria-hidden className="h-4 w-4 shrink-0 rtl:rotate-180" />}
              </button>
              <p className="mt-2 text-center text-sm text-muted-foreground">{t.feesSponsoredNote}</p>
            </>
          )}
          {steps.length > 0 && (
            <div className="mt-4 scroll-mt-28 border-t border-border pt-4">
              <ul className="space-y-3" aria-label={t.setupActivity}>
                {setupActivity.items.map((s, i) => (
                  <li key={`${s.step}-${i}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
                    <span className="flex min-w-0 items-start gap-2 text-muted-foreground"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success-soft" />{translateMessage(locale, s.detail)}</span>
                    {s.hash && <ExplorerLink href={explorer.tx(s.hash)}>{shortId(s.hash, 6, 6)}</ExplorerLink>}
                  </li>
                ))}
              </ul>
              <Pagination pagination={setupActivity} label={t.setupActivity} />
            </div>
          )}
        </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div id="transfer-gold" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow={t.step3} title={t.transferTitle}>
          <p className="text-sm leading-relaxed text-muted">
            {t.transferDescBefore}<code className="break-words font-mono text-gold-bright">transfer_p2p_with_fee</code>{t.transferDescAfter}
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="transfer-amount">{t.amountReceive}</label>
          <div className="relative mt-1.5">
          <input id="transfer-amount" aria-invalid={Boolean(transferError)} aria-describedby="transfer-amount-error" inputMode="decimal" value={transferAmount} onChange={(e) => setTransferAmount(e.target.value)} className="w-full rounded-xl border hairline bg-input-surface py-3 ps-4 pe-24 font-mono text-base text-foreground outline-none focus:border-gold/60" />
          <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center gap-1.5 text-sm font-semibold text-gold-bright"><GlgTokenLogo className="h-6 w-6" />GLG</span>
          </div>
          {transferError && <p id="transfer-amount-error" className="mt-2 text-sm text-rose">{transferError}</p>}
          <label className="mt-3 block text-xs uppercase tracking-wider text-muted" htmlFor="destination">{t.recipient}</label>
          <input id="destination" autoComplete="off" aria-invalid={Boolean(recipientError)} aria-describedby="destination-help" value={destination} onChange={(e) => setDestination(e.target.value)} spellCheck={false} className="mt-1.5 w-full rounded-xl border hairline bg-input-surface px-4 py-3 font-mono text-sm text-foreground outline-none focus:border-gold/60" />
          <p id="destination-help" className={recipientError ? "mt-2 text-sm text-rose" : "mt-2 text-sm text-muted"}>
            {recipientError ?? t.recipientHelp}
          </p>
          <button onClick={transfer} disabled={!ready || busy !== null || retryAt > now} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "transfer" ? (txPhase === "submitting" ? t.submittingTransaction : txPhase === "preparing" ? t.preparingTransaction : t.waitingSignature) : t.signTransfer}
          </button>
          {!ready && <p className="mt-3 text-sm text-muted-foreground">{t.enableAction}</p>}
        </Panel>
        </div>

        <div id="redeem-gold" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow={t.step4} title={t.redeemTitle}>
          <p className="text-sm text-muted">
            {t.redeemDescBefore}<code className="font-mono text-gold-bright">request_redemption</code>{t.redeemDescAfter}
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="redeem-amount">{t.amountRedeem}</label>
          <div className="relative mt-1.5">
          <input id="redeem-amount" aria-invalid={Boolean(redeemError)} aria-describedby="redeem-amount-error" inputMode="decimal" value={redeemAmount} onChange={(e) => setRedeemAmount(e.target.value)} className="w-full rounded-xl border hairline bg-input-surface py-3 ps-4 pe-24 font-mono text-base text-foreground outline-none focus:border-gold/60" />
          <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center gap-1.5 text-sm font-semibold text-gold-bright"><GlgTokenLogo className="h-6 w-6" />GLG</span>
          </div>
          {redeemError && <p id="redeem-amount-error" className="mt-2 text-sm text-rose">{redeemError}</p>}
          <fieldset className="mt-3">
            <legend className="text-xs uppercase tracking-wider text-muted">{t.settlement}</legend>
            <div className="mt-1.5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
              {(["physical", "usdc"] as const).map((mode) => (
                <button key={mode} type="button" onClick={() => setSettlement(mode)} aria-pressed={settlement === mode} className={`flex min-h-16 items-center gap-2.5 rounded-xl border px-3 py-3 text-start transition focus-visible:ring-2 focus-visible:ring-gold ${settlement === mode ? "border-gold/60 bg-gold/15 text-gold-bright" : "border-border text-muted hover:border-subtle-line hover:text-foreground"}`}>
                  <SettlementIcon settlement={mode === "physical" ? t.physicalDelivery : t.usdcSettlement} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-snug">{mode === "physical" ? t.physicalDelivery : t.usdcSettlement}</span>
                    <span className={`mt-1 block text-xs leading-snug ${settlement === mode ? "text-foreground/80" : "text-muted-foreground"}`}>{mode === "physical" ? t.receivePhysical : t.receiveDigital}</span>
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <button onClick={redeem} disabled={!ready || busy !== null || retryAt > now} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "redeem" ? (txPhase === "submitting" ? t.submittingTransaction : txPhase === "preparing" ? t.preparingTransaction : t.waitingSignature) : t.signRedeem}
          </button>
          {!ready && <p className="mt-3 text-sm text-muted-foreground">{t.enableAction}</p>}
        </Panel>
        </div>
      </div>

      <Panel eyebrow={t.securityEyebrow} title={t.protectionTitle}>
        <Turnstile ref={sponsorWidget} action="sponsor" onToken={(t) => setTokens((p) => ({ ...p, sponsor: t }))} />
        <p className="mt-2 text-sm text-muted">{t.protectionBody}</p>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow={t.activityEyebrow} title={t.submittedTitle}>
          {results.length === 0 ? (
            <div className="flex h-full flex-col justify-center gap-5 py-2">
              <div className="flex flex-col items-center text-center">
                <span className="relative mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-gold/35 bg-gold/5 shadow-[inset_0_0_0_1px_rgba(184,148,58,0.08)]">
                  <StellarLogo className="h-7 w-7 text-gold" />
                  <GlgTokenLogo className="absolute -bottom-0.5 -end-0.5 h-6 w-6 rounded-full ring-2 ring-card" />
                </span>
                <p className="font-display text-lg font-semibold text-foreground">{t.emptyTitle}</p>
                <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">{t.emptyBody}</p>
              </div>
              <ol className="space-y-2">
                {[
                  { n: "1", title: t.emptyItems[0].title, detail: t.emptyItems[0].detail },
                  { n: "2", title: t.emptyItems[1].title, detail: t.emptyItems[1].detail },
                  { n: "3", title: t.emptyItems[2].title, detail: t.emptyItems[2].detail },
                ].map((item) => (
                  <li key={item.n} className="flex items-start gap-3 rounded-xl border border-border/80 bg-surface-subtle px-3 py-2.5">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/10 font-mono text-[11px] font-semibold text-gold">{item.n}</span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-foreground">{item.title}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{item.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="min-w-0 scroll-mt-28">
              <ul className="space-y-3">
                {submitted.items.map((r) => (
                  <li key={r.hash} className="rounded-xl border hairline bg-surface-subtle p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-sm text-foreground"><GlgTokenLogo className="h-6 w-6" />{r.title}</span>
                      <Badge tone="green">{m.common.confirmed}</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs">
                      <ExplorerLink href={explorer.tx(r.hash)}>{fmt(m.common.transaction, { id: shortId(r.hash, 8, 6) })}</ExplorerLink>
                      {r.feeBumpHash && r.feeBumpHash !== r.hash && <ExplorerLink href={explorer.tx(r.feeBumpHash)}>{fmt(m.common.feeBump, { id: shortId(r.feeBumpHash, 8, 6) })}</ExplorerLink>}
                    </div>
                    {r.note && <p className="mt-1 flex items-center gap-2 text-sm text-muted">{r.note.includes("USDC") && <UsdcLogo className="h-5 w-5" />}{r.note}</p>}
                  </li>
                ))}
              </ul>
              <Pagination pagination={submitted} label={t.submittedTitle} />
            </div>
          )}
          {holder && holder.redemptions.length > 0 && (
            <div className="mt-4 scroll-mt-28 border-t hairline pt-4">
              <p className="text-xs uppercase tracking-wider text-muted">{t.yourRedemptions}</p>
              <ul className="mt-3 space-y-2">
                {ownRedemptions.items.map((r) => <RedemptionRow key={r.id} redemption={r} />)}
              </ul>
              <Pagination pagination={ownRedemptions} label={t.yourRedemptions} />
            </div>
          )}
        </Panel>

        <Panel eyebrow={t.liveEyebrow} title={t.feePoolTitle} action={<Link href="/" className="text-xs text-gold-bright hover:underline">{t.fullDashboard}</Link>}>
          {snapshot ? (
            <div className="space-y-4">
              <div>
                <p className="flex items-center gap-2 font-display text-4xl font-semibold"><GlgTokenLogo className="h-8 w-8" /><span className="gold-text">{formatGrams(snapshot.fees.totalCollectedUg)} g</span></p>
                <p className="text-sm text-muted">{t.totalFees}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                {snapshot.fees.buckets.map((b) => (
                  <div key={b.key} className="rounded-lg border hairline p-2 text-center">
                    <p className="min-w-0 break-words text-[11px] font-medium uppercase tracking-wide text-text-secondary sm:text-xs">{translateFeeBucket(locale, b.key, b.label)}</p>
                    <p className="font-display text-lg text-foreground">{b.shareBps / 100}%</p>
                    <p className="font-mono text-xs text-gold-bright">{formatGrams(b.amountUg)}</p>
                  </div>
                ))}
              </div>
              <div className="border-t border-border pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-foreground">{t.latestRedemptions}</h3>
                  <span className="text-sm text-muted-foreground">{fmt(m.dashboard.openCount, { n: snapshot.escrow.pendingCount })}</span>
                </div>
                {snapshot.escrow.redemptions.length > 0 ? (
                  <div className="mt-3 min-w-0 scroll-mt-28">
                    <ul className="space-y-2">
                      {protocolRedemptions.items.map((r) => <RedemptionRow key={r.id} redemption={r} />)}
                    </ul>
                    <Pagination pagination={protocolRedemptions} label={t.latestRedemptions} />
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">{t.noRedemptionsYet}</p>
                )}
              </div>
            </div>
          ) : (
            <TerminalProtocolSkeleton />
          )}
        </Panel>
      </div>
    </div>
  );
}
