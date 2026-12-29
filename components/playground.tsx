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

export function Playground() {
  const { theme } = useTheme();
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
      setError(`Please wait ${seconds} ${seconds === 1 ? "second" : "seconds"} before trying again.`);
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
        title: normalized.code === "SIGNATURE_REJECTED" ? "Request cancelled" : normalized.uncertain ? "Check transaction status" : "Action could not be completed",
        description: message,
        duration: 7000,
      });
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  const connect = (mode: "passkey" | "kit") =>
    run(mode, async () => {
      const next = mode === "kit" ? await connectKitWallet() : await createDemoWallet(true);
      setHolder(null);
      setCompletedOnboarding(0);
      setWallet(next);
      setSteps([]);
      sileo.success({ title: "Wallet connected", description: "Initialize your account to receive GLG." });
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
      sileo.info({ title: "Wallet disconnected", description: "Connect a wallet whenever you want to continue." });
    });

  const ready = Boolean(holder?.hasTrustline && holder.authorized && Number(holder.glgBalance) > 0);

  const onboard = () =>
    run("onboard", async () => {
      if (!wallet) return;
      const verificationToken = tokenState.current.onboarding;
      if (TURNSTILE_ENABLED && !verificationToken) {
        throw new AppError("Complete the security check before initializing your account.", { code: "TURNSTILE_REQUIRED" });
      }
      type OnboardResponse = { next: "sign_trustline" | "ready"; trustlineXdr?: string; steps: StepLog[]; message: string; granted?: boolean };
      try {
        setOnboardingPhase(!holder?.exists ? 0 : !holder.hasTrustline ? 1 : !holder.authorized ? 2 : 3);
        let res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address, turnstileToken: verificationToken ?? undefined });
        onboardingWidget.current?.reset();
        setSteps((prev) => [...prev, ...res.steps]);

        if (res.next === "sign_trustline" && res.trustlineXdr) {
          setCompletedOnboarding(1);
          setOnboardingPhase(1);
          sileo.info({ title: "Approve your GLG trustline", description: "Confirm the request in your wallet to continue." });
          const signed = await signWithWallet(wallet, res.trustlineXdr);
          const submitted = await postJson<{ hash: string; feeBumpHash?: string }>("/api/sponsor", { signedXdr: signed });
          setSteps((prev) => [...prev, { step: "holder_change_trust_glg", hash: submitted.hash, detail: "You signed the GLG trustline; network fees were sponsored." }]);
          setCompletedOnboarding(2);
          setOnboardingPhase(2);
          sileo.info({ title: "Trustline signed", description: "The issuer is authorizing your account and delivering your GLG." });
          res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address });
          setSteps((prev) => [...prev, ...res.steps]);
        }
        await refreshAfterTransaction(wallet.address);
        if (res.granted === false) {
          sileo.warning({ title: "Allocation limit reached", description: res.message });
        } else {
          sileo.success({ title: "Account initialized", description: res.message || "Your account is ready to send and redeem GLG." });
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
      sileo.warning({ title: "Transaction confirmed", description: "The balance display could not refresh. Refresh the page to see the latest state." });
    }
  }

  const signAndSponsor = async (unsignedXdr: string) => {
    if (!wallet) throw new Error("Connect a wallet first.");
    const signedXdr = await signWithWallet(wallet, unsignedXdr);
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
      const ug = validateAmount(transferAmount, holder?.glgBalance);
      if (TURNSTILE_ENABLED && !tokenState.current.sponsor) {
        throw new AppError("Complete the security check in Transaction protection before sending GLG.", { code: "TURNSTILE_REQUIRED" });
      }
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "transfer", source: wallet.address, destination: recipient, amountUg: ug.toString() });
      const result = await signAndSponsor(built.xdr);
      transactionToast("Transfer confirmed", `${transferAmount.trim()} GLG sent with a sponsored network fee.`, result.hash);
      setResults((prev) => [{ title: `P2P transfer of ${transferAmount.trim()} GLG`, hash: result.hash, feeBumpHash: result.feeBumpHash, note: "Fee-bump sponsored · 5-way fee split applied" }, ...prev]);
      await refreshAfterTransaction(wallet.address);
    });

  const redeem = () =>
    run("redeem", async () => {
      if (!wallet) return;
      const ug = validateAmount(redeemAmount, holder?.glgBalance);
      if (TURNSTILE_ENABLED && !tokenState.current.sponsor) {
        throw new AppError("Complete the security check in Transaction protection before opening a redemption.", { code: "TURNSTILE_REQUIRED" });
      }
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "redemption", source: wallet.address, amountUg: ug.toString(), settlement });
      const result = await signAndSponsor(built.xdr);
      transactionToast("Redemption opened", `${redeemAmount.trim()} GLG locked in escrow for ${settlement === "physical" ? "physical delivery" : "USDC settlement"}.`, result.hash);
      setResults((prev) => [
        {
          title: `Redemption #${result.returnValue ?? "?"} opened · ${redeemAmount.trim()} GLG`,
          hash: result.hash,
          feeBumpHash: result.feeBumpHash,
          note: settlement === "physical" ? "Physical delivery" : "USDC settlement",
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
      return err instanceof Error ? err.message : "Check this value.";
    }
  };
  const transferError = validationMessage(() => validateAmount(transferAmount, ready ? holder?.glgBalance : undefined));
  const recipientError = wallet ? validationMessage(() => validateRecipient(wallet.address, destination)) : null;
  const redeemError = validationMessage(() => validateAmount(redeemAmount, ready ? holder?.glgBalance : undefined));

  const onboardingSteps = [
    { title: "Fund Account", description: "Friendbot sends Testnet XLM", done: Boolean(holder?.exists) || completedOnboarding >= 1 },
    { title: "Sign GLG Trustline", description: "Approve the GLG asset in your wallet", done: Boolean(holder?.hasTrustline) || completedOnboarding >= 2 },
    { title: "Compliance Approval", description: "Issuer authorizes your trustline (AUTH_REQUIRED)", done: Boolean(holder?.authorized) },
    { title: "Receive 10 GLG", description: "Treasury delivers your Testnet allocation", done: Number(holder?.glgBalance ?? 0) > 0 },
  ];
  const activeOnboarding = onboardingPhase ?? onboardingSteps.findIndex((step) => !step.done);
  const completedCount = onboardingSteps.filter((step) => step.done).length;
  const onboardingButton = busy === "onboard"
    ? ["Funding your account…", "Confirm the trustline in your wallet…", "Authorizing and delivering your GLG…", "Delivering your GLG…"][onboardingPhase ?? 0]
    : "Initialize Account";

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
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-hero-overlay/95 via-hero-overlay/75 to-hero-overlay/40" />
        <div className="relative z-10">
          <div className="flex flex-wrap gap-2">
            <Badge><StellarLogo className="h-[18px] w-[18px]" />Stellar Testnet (Protocol 30)</Badge>
            <Badge tone="green">Real user-signed transactions</Badge>
            <Badge tone="blue">Fee-bump sponsored</Badge>
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-5xl">Gold Terminal</h1>
          <p className="mt-3 max-w-3xl text-text-soft">
            Connect a wallet, get onboarded with authorized GLG, then sign real Soroban transactions. Network fees are paid by a
            Testnet fee-bump sponsor, so you never need XLM beyond account activation.
          </p>
        </div>
      </section>

      <ol aria-label="Terminal steps" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["connect-wallet", "Connect", "Create a passkey account or connect your existing wallet.", Boolean(wallet)],
          ["initialize-account", "Initialize account", "Set up your account and receive your Testnet GLG allocation.", ready],
          ["transfer-gold", "Send GLG", "Sign a peer-to-peer transfer. The sponsor pays the network fee.", false],
          ["redeem-gold", "Redeem gold", "Choose physical delivery or USDC settlement for your redemption.", false],
        ].map(([id, title, body, done], i) => (
          <li key={String(id)} className="min-w-0">
            <a href={`#${String(id)}`} className="flex h-full flex-col gap-2.5 rounded-2xl border border-border/80 bg-card/70 p-3.5 transition-colors hover:border-gold/40 sm:flex-row sm:gap-3 sm:p-4">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "border border-emerald-400/30 bg-emerald-500/15 text-success-soft" : "gold-gradient-btn text-black"}`}>
                {done ? <Check aria-label="Completed" className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{String(title)}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {i === 3 ? <>Choose physical delivery or <UsdcLogo className="mx-0.5 h-[18px] w-[18px]" />USDC settlement for your redemption.</> : String(body)}
                </p>
              </div>
            </a>
          </li>
        ))}
      </ol>

      {error && (
        <div ref={errorRef} role="alert" className="scroll-mt-24 rounded-xl border border-rose/30 bg-rose/10 px-4 py-4 text-sm text-rose">
          <p className="font-semibold">
            {problem?.code === "SIGNATURE_REJECTED" ? "Request cancelled" : problem?.uncertain ? "Check the transaction status" : problem?.code === "RATE_LIMITED" ? "Please wait before trying again" : "Unable to complete this action"}
          </p>
          <p className="mt-1 leading-relaxed text-foreground">{error}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {retry && (
              <button type="button" disabled={busy !== null || retryAt > now} onClick={retry} className="min-h-11 rounded-lg border border-rose/40 bg-background/60 px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50">
                {retryAt > now ? `Try again in ${Math.ceil((retryAt - now) / 1000)}s` : problem?.uncertain ? "Refresh account status" : "Try again"}
              </button>
            )}
            {problem?.hash && <ExplorerLink href={explorer.tx(problem.hash)} branded>View on Explorer</ExplorerLink>}
            <button type="button" onClick={() => { setError(null); setProblem(null); setRetry(null); }} className="min-h-11 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Dismiss</button>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div id="connect-wallet" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow="Step 1" title="Connect a wallet" description="Create an account in seconds or use the wallet you already have." action={wallet ? <Badge tone="green">Connected</Badge> : undefined}>
          {!wallet ? (
            <div className="space-y-3">
              <button onClick={() => connect("passkey")} disabled={busy !== null} className="flex w-full items-center gap-3.5 rounded-xl gold-gradient-btn px-4 py-4 text-left font-semibold text-black transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-gold-bright disabled:opacity-60 sm:px-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/10">
                  {busy === "passkey" ? <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" /> : <Fingerprint aria-hidden className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug">{busy === "passkey" ? "Creating wallet…" : "Create Instant Passkey Account"}</span>
                  <span className="mt-1 block text-sm font-normal leading-relaxed text-black/80">No wallet required. Use your device passkey or continue without one on Testnet.</span>
                </span>
                <ArrowRight aria-hidden className="hidden h-4 w-4 shrink-0 sm:block" />
              </button>
              <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground" aria-hidden="true">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>
              <button onClick={() => connect("kit")} disabled={busy !== null} className="flex w-full items-center gap-3.5 rounded-xl border border-gold/30 px-4 py-4 text-left font-semibold text-gold-bright transition hover:bg-gold/10 focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-60 sm:px-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-foreground">
                  {busy === "kit" ? <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" /> : <StellarLogo className="h-6 w-6" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug">{busy === "kit" ? "Opening wallet selector…" : "Connect with Stellar Wallets Kit"}</span>
                  <span className="mt-1 block text-sm font-normal leading-relaxed text-muted-foreground">Freighter, LOBSTR, xBull, or Albedo on Testnet</span>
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
                      {wallet.label}
                    </Badge>
                  </div>
                  <button type="button" onClick={disconnect} disabled={busy !== null} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-50">Disconnect</button>
                </div>
                <WalletAddress key={wallet.address} address={wallet.address} />
                {holder ? (
                  <dl className="mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-xl border border-border bg-background/40">
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground"><GlgTokenLogo className="h-5 w-5" />GLG</dt>
                      <dd className="max-w-full text-lg font-semibold leading-tight text-gold-bright tabular-nums [overflow-wrap:anywhere]">{Number(holder.glgBalance).toLocaleString("en-US", { maximumFractionDigits: 4 })}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground"><StellarLogo className="h-5 w-5 text-foreground" />XLM</dt>
                      <dd className="max-w-full text-lg font-semibold leading-tight text-foreground tabular-nums [overflow-wrap:anywhere]">{Number(holder.xlmBalance).toLocaleString("en-US", { maximumFractionDigits: 2 })}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col items-center justify-center gap-2 px-1.5 py-3.5 text-center">
                      <dt className="text-xs font-medium text-muted-foreground">Trustline</dt>
                      <dd>
                        <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-full border px-2 py-1 text-xs font-semibold ${holder.hasTrustline && holder.authorized ? "border-emerald-400/30 bg-emerald-500/10 text-success-soft" : "border-amber-400/30 bg-amber-400/10 text-warning-soft"}`}>
                          {holder.hasTrustline && holder.authorized ? "Authorized" : "Pending"}
                        </span>
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p role="status" className="mt-3 rounded-xl border border-border px-3 py-4 text-center text-sm text-muted-foreground">Loading account balances…</p>
                )}
              </div>
              {wallet.kind !== "kit" && (
                <p className="text-xs leading-relaxed text-muted-foreground">Testnet key stays in this browser tab and is cleared when the tab closes.</p>
              )}
            </div>
          )}
        </Panel>
        </div>

        <div id="initialize-account" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel
          eyebrow="Step 2"
          title="Initialize Account"
          description="One action completes all four steps. You only need to approve the GLG trustline."
          action={ready ? <Badge tone="green">Ready</Badge> : <Badge tone="neutral">{completedCount} of 4 complete</Badge>}
        >
          <ol className="space-y-2.5" aria-label="Account initialization progress">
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
                      {(i === 1 || i === 3) && <GlgTokenLogo className="mr-2 h-5 w-5" />}
                      {step.title}
                      <span className="sr-only">{step.done ? " — completed" : active ? " — current step" : " — upcoming"}</span>
                    </span>
                    <span className="block text-sm leading-relaxed text-muted-foreground">
                      {i === 2 ? <>Issuer authorizes your trustline (<ComplianceFlagBadge flag="AUTH_REQUIRED" className="text-xs" />)</> : step.description}
                    </span>
                  </span>
                  {active && (
                    <span className="hidden shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold-bright sm:inline-flex">
                      {busy === "onboard" ? "In progress" : "Next"}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <div className={ready ? "hidden" : "mt-4"}>
            {!ready && wallet && <p className="mb-2 text-sm text-muted-foreground">Complete the security check before initializing your account.</p>}
            <Turnstile ref={onboardingWidget} action="onboarding" onToken={(t) => setTokens((p) => ({ ...p, onboarding: t }))} />
          </div>
          {ready ? (
            <div className="mt-4 space-y-3">
              <p role="status" className="flex items-center gap-2 text-sm font-medium text-success-soft">
                <Check aria-hidden className="h-4 w-4 shrink-0" />
                Your account is ready. You can now send or redeem GLG.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <a href="#transfer-gold" className="gold-gradient-btn flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition hover:brightness-110">Continue to send GLG <ArrowRight aria-hidden className="h-4 w-4" /></a>
                <a href="#redeem-gold" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gold/30 px-4 py-3 text-sm font-semibold text-gold-bright transition hover:bg-gold/10">Redeem gold <ArrowRight aria-hidden className="h-4 w-4" /></a>
              </div>
              <button onClick={() => void (wallet && refreshHolder(wallet.address).catch(() => setError("Unable to refresh your account. Please try again.")))} disabled={busy !== null} className="w-full py-1 text-center text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">Refresh account status</button>
            </div>
          ) : !wallet ? (
            <div className="mt-4">
              <a href="#connect-wallet" onClick={() => document.querySelector<HTMLButtonElement>("#connect-wallet button")?.focus({ preventScroll: true })} className="gold-gradient-btn flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center text-base font-semibold transition hover:brightness-110">
                Initialize Account
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
              </a>
              <p className="mt-2 text-center text-sm text-muted-foreground">Connect a wallet to get your 10 GLG.</p>
            </div>
          ) : (
            <>
              <button onClick={onboard} disabled={busy !== null} className="gold-gradient-btn mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center font-semibold text-black transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-gold-bright disabled:cursor-not-allowed disabled:opacity-60">
                <span aria-live="polite">{onboardingButton}</span>
                {busy === "onboard" ? <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin" /> : <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />}
              </button>
              <p className="mt-2 text-center text-sm text-muted-foreground">Network fees are sponsored, so you won&apos;t pay any transaction fees.</p>
            </>
          )}
          {steps.length > 0 && (
            <ul className="mt-4 space-y-3 border-t border-border pt-4" aria-label="Account setup activity">
              {steps.map((s, i) => (
                <li key={`${s.step}-${i}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
                  <span className="flex min-w-0 items-start gap-2 text-muted-foreground"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success-soft" />{s.detail}</span>
                  {s.hash && <ExplorerLink href={explorer.tx(s.hash)}>{shortId(s.hash, 6, 6)}</ExplorerLink>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div id="transfer-gold" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow="Step 3" title="Managed P2P Transfer">
          <p className="text-sm leading-relaxed text-muted">
            Calls <code className="break-words font-mono text-gold-bright">transfer_p2p_with_fee</code> on GlgSacController. The transfer fee is routed to the fee pool and split 20/10/10/10/50.
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="transfer-amount">Amount to receive (GLG, max 5)</label>
          <div className="relative mt-1.5">
          <input id="transfer-amount" aria-invalid={Boolean(transferError)} aria-describedby="transfer-amount-error" inputMode="decimal" value={transferAmount} onChange={(e) => setTransferAmount(e.target.value)} className="w-full rounded-xl border hairline bg-input-surface py-3 pl-4 pr-24 font-mono text-base text-foreground outline-none focus:border-gold/60" />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1.5 text-sm font-semibold text-gold-bright"><GlgTokenLogo className="h-6 w-6" />GLG</span>
          </div>
          {transferError && <p id="transfer-amount-error" className="mt-2 text-sm text-rose">{transferError}</p>}
          <label className="mt-3 block text-xs uppercase tracking-wider text-muted" htmlFor="destination">Recipient (authorized GLG holder)</label>
          <input id="destination" autoComplete="off" aria-invalid={Boolean(recipientError)} aria-describedby="destination-help" value={destination} onChange={(e) => setDestination(e.target.value)} spellCheck={false} className="mt-1.5 w-full rounded-xl border hairline bg-input-surface px-4 py-3 font-mono text-sm text-foreground outline-none focus:border-gold/60" />
          <p id="destination-help" className={recipientError ? "mt-2 text-sm text-rose" : "mt-2 text-sm text-muted"}>
            {recipientError ?? "Defaults to the merchant settlement account. Transfers include a small fee paid in GLG, unless the transfer is fee-exempt."}
          </p>
          <button onClick={transfer} disabled={!ready || busy !== null} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "transfer" ? "Waiting for signature and confirmation…" : "Sign & send sponsored transfer"}
          </button>
          {!ready && <p className="mt-3 text-sm text-muted-foreground">Connect a wallet and initialize your account to enable this action.</p>}
        </Panel>
        </div>

        <div id="redeem-gold" className="min-w-0 scroll-mt-24 [&>section]:h-full">
        <Panel eyebrow="Step 4" title="Open Redemption Escrow">
          <p className="text-sm text-muted">
            Calls <code className="font-mono text-gold-bright">request_redemption</code> on RedemptionEscrow. Your GLG is locked in escrow until the vault fulfills it or the timelock refunds you.
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="redeem-amount">Amount to redeem (GLG, max 5)</label>
          <div className="relative mt-1.5">
          <input id="redeem-amount" aria-invalid={Boolean(redeemError)} aria-describedby="redeem-amount-error" inputMode="decimal" value={redeemAmount} onChange={(e) => setRedeemAmount(e.target.value)} className="w-full rounded-xl border hairline bg-input-surface py-3 pl-4 pr-24 font-mono text-base text-foreground outline-none focus:border-gold/60" />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1.5 text-sm font-semibold text-gold-bright"><GlgTokenLogo className="h-6 w-6" />GLG</span>
          </div>
          {redeemError && <p id="redeem-amount-error" className="mt-2 text-sm text-rose">{redeemError}</p>}
          <fieldset className="mt-3">
            <legend className="text-xs uppercase tracking-wider text-muted">Settlement</legend>
            <div className="mt-1.5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
              {(["physical", "usdc"] as const).map((mode) => (
                <button key={mode} type="button" onClick={() => setSettlement(mode)} aria-pressed={settlement === mode} className={`flex min-h-16 items-center gap-2.5 rounded-xl border px-3 py-3 text-left transition focus-visible:ring-2 focus-visible:ring-gold ${settlement === mode ? "border-gold/60 bg-gold/15 text-gold-bright" : "border-border text-muted hover:border-subtle-line hover:text-foreground"}`}>
                  <SettlementIcon settlement={mode === "physical" ? "Physical delivery" : "USDC settlement"} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-snug">{mode === "physical" ? "Physical delivery" : "USDC settlement"}</span>
                    <span className={`mt-1 block text-xs leading-snug ${settlement === mode ? "text-foreground/80" : "text-muted-foreground"}`}>{mode === "physical" ? "Receive physical gold" : "Receive digital dollars"}</span>
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <button onClick={redeem} disabled={!ready || busy !== null} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "redeem" ? "Waiting for signature and confirmation…" : "Sign & open redemption"}
          </button>
          {!ready && <p className="mt-3 text-sm text-muted-foreground">Connect a wallet and initialize your account to enable this action.</p>}
        </Panel>
        </div>
      </div>

      <Panel eyebrow="Security" title="Transaction protection">
        <Turnstile ref={sponsorWidget} action="sponsor" onToken={(t) => setTokens((p) => ({ ...p, sponsor: t }))} />
        <p className="mt-2 text-sm text-muted">Complete this security check before sending GLG or opening a redemption. It protects your sponsored transactions from automated requests.</p>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Your activity" title="Submitted Transactions">
          {results.length === 0 ? (
            <div className="flex h-full flex-col justify-center gap-5 py-2">
              <div className="flex flex-col items-center text-center">
                <span className="relative mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-gold/35 bg-gold/5 shadow-[inset_0_0_0_1px_rgba(184,148,58,0.08)]">
                  <StellarLogo className="h-7 w-7 text-gold" />
                  <GlgTokenLogo className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-full ring-2 ring-card" />
                </span>
                <p className="font-display text-lg font-semibold text-foreground">Ready for signed Testnet activity</p>
                <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">Every transaction you sign appears here immediately with a verifiable Explorer link.</p>
              </div>
              <ol className="space-y-2">
                {[
                  { n: "1", title: "GLG Trustline & Authorization", detail: "AUTH_REQUIRED issuer approval + 10 GLG allocation" },
                  { n: "2", title: "Sponsored P2P Transfer", detail: "Fee-bump sponsored (0 XLM gas) + 5-way fee split" },
                  { n: "3", title: "Redemption Escrow", detail: "Physical delivery or USDC settlement with 7-day timelock" },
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
            <ul className="space-y-3">
              {results.map((r) => (
                <li key={r.hash} className="rounded-xl border hairline bg-surface-subtle p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-sm text-foreground"><GlgTokenLogo className="h-6 w-6" />{r.title}</span>
                    <Badge tone="green">Confirmed</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 text-xs">
                    <ExplorerLink href={explorer.tx(r.hash)}>Transaction {shortId(r.hash, 8, 6)}</ExplorerLink>
                    {r.feeBumpHash && r.feeBumpHash !== r.hash && <ExplorerLink href={explorer.tx(r.feeBumpHash)}>Fee-bump {shortId(r.feeBumpHash, 8, 6)}</ExplorerLink>}
                  </div>
                  {r.note && <p className="mt-1 flex items-center gap-2 text-sm text-muted">{r.note.includes("USDC") && <UsdcLogo className="h-5 w-5" />}{r.note}</p>}
                </li>
              ))}
            </ul>
          )}
          {holder && holder.redemptions.length > 0 && (
            <div className="mt-4 border-t hairline pt-4">
              <p className="text-xs uppercase tracking-wider text-muted">Your redemptions</p>
              <ul className="mt-3 space-y-2">
                {holder.redemptions.map((r) => <RedemptionRow key={r.id} redemption={r} />)}
              </ul>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Live protocol state" title="Fee Pool & Escrow" action={<Link href="/" className="text-xs text-gold-bright hover:underline">Full dashboard →</Link>}>
          {snapshot ? (
            <div className="space-y-4">
              <div>
                <p className="flex items-center gap-2 font-display text-4xl font-semibold"><GlgTokenLogo className="h-8 w-8" /><span className="gold-text">{formatGrams(snapshot.fees.totalCollectedUg)} g</span></p>
                <p className="text-sm text-muted">total fees collected</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                {snapshot.fees.buckets.map((b) => (
                  <div key={b.key} className="rounded-lg border hairline p-2 text-center">
                    <p className="min-w-0 break-words text-[11px] font-medium uppercase tracking-wide text-text-secondary sm:text-xs">{b.label}</p>
                    <p className="font-display text-lg text-foreground">{b.shareBps / 100}%</p>
                    <p className="font-mono text-xs text-gold-bright">{formatGrams(b.amountUg)}</p>
                  </div>
                ))}
              </div>
              <div className="border-t border-border pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-foreground">Latest redemptions</h3>
                  <span className="text-sm text-muted-foreground">{snapshot.escrow.pendingCount} open</span>
                </div>
                {snapshot.escrow.redemptions.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {[...snapshot.escrow.redemptions].reverse().slice(0, 5).map((r) => <RedemptionRow key={r.id} redemption={r} />)}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">No redemptions yet. Open a redemption to see it here.</p>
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
