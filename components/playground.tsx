"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNTS, explorer } from "@/lib/deployment";
import { formatGrams, gramsToUg, shortId } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot-types";
import {
  clearDemoWallet,
  connectKitWallet,
  createDemoWallet,
  disconnectKitWallet,
  restoreDemoWallet,
  signWithWallet,
  type ActiveWallet,
} from "@/lib/client/wallet";
import { Turnstile, TURNSTILE_ENABLED, type TurnstileHandle } from "./turnstile";
import { GradientASCII } from "./brand/GradientASCII";
import "./brand/GradientASCII.css";
import { BrandLogo } from "./site-chrome";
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

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

export function Playground() {
  const [wallet, setWallet] = useState<ActiveWallet | null>(null);
  const [holder, setHolder] = useState<HolderStatus | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<StepLog[]>([]);
  const [results, setResults] = useState<TxResult[]>([]);
  const [tokens, setTokens] = useState<{ onboarding: string | null; sponsor: string | null }>({ onboarding: null, sponsor: null });
  const onboardingWidget = useRef<TurnstileHandle>(null);
  const sponsorWidget = useRef<TurnstileHandle>(null);

  const [transferAmount, setTransferAmount] = useState("1");
  const [destination, setDestination] = useState<string>(ACCOUNTS.demo_merchant);
  const [redeemAmount, setRedeemAmount] = useState("2");
  const [settlement, setSettlement] = useState<"physical" | "usdc">("physical");

  const refreshHolder = useCallback(async (address: string) => {
    const res = await fetch(`/api/account?address=${address}`, { cache: "no-store" });
    if (res.ok) setHolder((await res.json()) as HolderStatus);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const res = await fetch("/api/protocol/snapshot", { cache: "no-store" });
    if (res.ok) setSnapshot((await res.json()) as Snapshot);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      const restored = restoreDemoWallet();
      if (restored) setWallet(restored);
      void refreshSnapshot();
    });
  }, [refreshSnapshot]);

  useEffect(() => {
    queueMicrotask(() => {
      if (wallet) void refreshHolder(wallet.address);
      else setHolder(null);
    });
  }, [wallet, refreshHolder]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  const connect = (mode: "passkey" | "kit") =>
    run(mode, async () => {
      const next = mode === "kit" ? await connectKitWallet() : await createDemoWallet(true);
      setWallet(next);
      setSteps([]);
    });

  const disconnect = () =>
    run("disconnect", async () => {
      if (wallet?.kind === "kit") await disconnectKitWallet();
      else clearDemoWallet();
      setWallet(null);
      setResults([]);
      setSteps([]);
    });

  const ready = Boolean(holder?.hasTrustline && holder.authorized && Number(holder.glgBalance) > 0);

  const onboard = () =>
    run("onboard", async () => {
      if (!wallet) return;
      if (TURNSTILE_ENABLED && !tokens.onboarding) throw new Error("Complete the bot check before onboarding.");
      type OnboardResponse = { next: "sign_trustline" | "ready"; trustlineXdr?: string; steps: StepLog[]; message: string };
      let res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address, turnstileToken: tokens.onboarding ?? undefined });
      onboardingWidget.current?.reset();
      setSteps((prev) => [...prev, ...res.steps]);

      if (res.next === "sign_trustline" && res.trustlineXdr) {
        const signed = await signWithWallet(wallet, res.trustlineXdr);
        const submitted = await postJson<{ hash: string; feeBumpHash?: string }>("/api/sponsor", { signedXdr: signed });
        setSteps((prev) => [...prev, { step: "holder_change_trust_glg", hash: submitted.hash, detail: "You signed the GLG trustline; network fees were sponsored." }]);
        res = await postJson<OnboardResponse>("/api/onboarding", { address: wallet.address });
        setSteps((prev) => [...prev, ...res.steps]);
      }
      await Promise.all([refreshHolder(wallet.address), refreshSnapshot()]);
    });

  const signAndSponsor = async (unsignedXdr: string) => {
    if (!wallet) throw new Error("Connect a wallet first.");
    const signedXdr = await signWithWallet(wallet, unsignedXdr);
    const result = await postJson<{ hash: string; feeBumpHash?: string; returnValue?: string | null }>("/api/sponsor", {
      signedXdr,
      turnstileToken: tokens.sponsor ?? undefined,
    });
    sponsorWidget.current?.reset();
    return result;
  };

  const transfer = () =>
    run("transfer", async () => {
      if (!wallet) return;
      if (TURNSTILE_ENABLED && !tokens.sponsor) throw new Error("Complete the bot check before submitting.");
      const ug = gramsToUg(transferAmount);
      if (!ug || ug <= 0n) throw new Error("Enter an amount in grams, for example 1 or 0.5.");
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "transfer", source: wallet.address, destination: destination.trim(), amountUg: ug.toString() });
      const result = await signAndSponsor(built.xdr);
      setResults((prev) => [{ title: `P2P transfer of ${transferAmount} GLG`, hash: result.hash, feeBumpHash: result.feeBumpHash, note: "Fee-bump sponsored · 5-way fee split applied" }, ...prev]);
      await Promise.all([refreshHolder(wallet.address), refreshSnapshot()]);
    });

  const redeem = () =>
    run("redeem", async () => {
      if (!wallet) return;
      if (TURNSTILE_ENABLED && !tokens.sponsor) throw new Error("Complete the bot check before submitting.");
      const ug = gramsToUg(redeemAmount);
      if (!ug || ug <= 0n) throw new Error("Enter an amount in grams, for example 2 or 0.5.");
      const built = await postJson<{ xdr: string }>("/api/tx/build", { kind: "redemption", source: wallet.address, amountUg: ug.toString(), settlement });
      const result = await signAndSponsor(built.xdr);
      setResults((prev) => [
        {
          title: `Redemption #${result.returnValue ?? "?"} opened · ${redeemAmount} GLG`,
          hash: result.hash,
          feeBumpHash: result.feeBumpHash,
          note: settlement === "physical" ? "Physical delivery" : "USDC settlement",
        },
        ...prev,
      ]);
      await Promise.all([refreshHolder(wallet.address), refreshSnapshot()]);
    });

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-gold/25 bg-[#080603] p-6 sm:p-8">
        <GradientASCII
          shape="rise"
          autoMorph
          clickEffect="wave"
          theme="dark"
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
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-[#060402]/95 via-[#060402]/75 to-[#060402]/40" />
        <div className="relative z-10">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/35 bg-[#120d05]/80 backdrop-blur-md">
              <BrandLogo size={28} />
            </span>
            <div>
              <p className="text-base font-semibold tracking-tight text-[#fff4cc]">
                Geo<span className="text-gold">Ledger</span>
              </p>
              <p className="font-mono text-xs uppercase tracking-widest text-gold/80">Gold Terminal · Protocol 30</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge>Stellar Testnet (Protocol 30)</Badge>
            <Badge tone="green">Real user-signed transactions</Badge>
            <Badge tone="blue">Fee-bump sponsored</Badge>
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-5xl">Gold Terminal</h1>
          <p className="mt-3 max-w-3xl text-white/85">
            Connect a wallet, get onboarded with authorized GLG, then sign real Soroban transactions. Network fees are paid by a
            Testnet fee-bump sponsor, so you never need XLM beyond account activation.
          </p>
        </div>
      </section>

      <nav aria-label="Terminal steps" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["1", "Connect", "Pick Freighter, LOBSTR, xBull, Albedo, or the instant Testnet wallet."],
          ["2", "Initialize account", "One click creates your account, trustline, and a Testnet GLG allocation."],
          ["3", "Send GLG", "Sign a peer-to-peer transfer. The sponsor pays the network fee."],
          ["4", "Redeem gold", "Lock GLG in the redemption escrow and see it on the ledger."],
        ].map(([n, title, body]) => (
          <div key={n} className="flex gap-3 rounded-2xl border border-border/80 bg-card/70 p-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full gold-gradient-btn text-sm font-bold text-black">{n}</span>
            <div>
              <p className="text-sm font-semibold text-foreground">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          </div>
        ))}
      </nav>

      {error && <p role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-4 py-3 text-sm text-rose">{error}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Panel eyebrow="Step 1" title="Connect a wallet">
          {!wallet ? (
            <div className="space-y-3">
              <button onClick={() => connect("passkey")} disabled={busy !== null} className="w-full rounded-xl gold-gradient-btn px-5 py-3.5 text-left font-semibold text-black transition hover:brightness-110 disabled:opacity-60">
                {busy === "passkey" ? "Creating wallet…" : "1-Click Instant Passkey Account"}
                <span className="mt-0.5 block text-sm font-normal text-black/70">WebAuthn passkey with automatic fallback to an ephemeral Testnet keypair</span>
              </button>
              <button onClick={() => connect("kit")} disabled={busy !== null} className="w-full rounded-xl border border-gold/30 px-5 py-3.5 text-left font-semibold text-gold-bright transition hover:bg-gold/10 disabled:opacity-60">
                {busy === "kit" ? "Opening wallet selector…" : "Connect with Stellar Wallets Kit"}
                <span className="mt-0.5 block text-sm font-normal text-muted">Freighter, LOBSTR, xBull, or Albedo on Testnet</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border hairline bg-white/[0.02] p-4">
                <div className="flex items-center justify-between gap-3">
                  <Badge tone={wallet.kind === "passkey" ? "gold" : "neutral"}>{wallet.label}</Badge>
                  <button onClick={disconnect} className="text-xs text-muted hover:text-ivory">Disconnect</button>
                </div>
                <div className="mt-3">
                  <ExplorerLink href={explorer.account(wallet.address)}>{shortId(wallet.address, 10, 8)}</ExplorerLink>
                </div>
                {holder && (
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <MiniStat label="GLG balance" value={Number(holder.glgBalance).toLocaleString("en-US", { maximumFractionDigits: 4 })} />
                    <MiniStat label="Trustline" value={!holder.hasTrustline ? "Missing" : holder.authorized ? "Authorized" : "Pending"} />
                    <MiniStat label="XLM" value={Number(holder.xlmBalance).toLocaleString("en-US", { maximumFractionDigits: 2 })} />
                  </dl>
                )}
              </div>
              {wallet.kind !== "kit" && (
                <p className="text-sm text-muted">
                  Passkey account keys are Testnet-only and kept in this tab&apos;s session storage. A passkey, when enrolled, confirms each signature.
                </p>
              )}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Step 2" title="Initialize Account" action={ready ? <Badge tone="green">Ready</Badge> : <Badge tone="neutral">Not onboarded</Badge>}>
          <ol className="grid gap-2 text-sm sm:grid-cols-2">
            {[
              ["Fund account", "Friendbot sends Testnet XLM", holder?.exists],
              ["GLG trustline", "You sign the trustline", holder?.hasTrustline],
              ["Issuer authorization", "AUTH_REQUIRED compliance check", holder?.authorized],
              ["Testnet allocation", "Treasury sends 10 GLG", Number(holder?.glgBalance ?? 0) > 0],
            ].map(([label, hint, done]) => (
              <li key={String(label)} className="flex items-start gap-3 rounded-xl border hairline bg-white/[0.02] p-3">
                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs ${done ? "bg-emerald/20 text-emerald" : "border border-white/15 text-muted"}`}>{done ? "✓" : ""}</span>
                <span>
                  <span className="block text-ivory">{label}</span>
                  <span className="block text-sm text-muted">{hint}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-4">
            <Turnstile ref={onboardingWidget} action="onboarding" onToken={(t) => setTokens((p) => ({ ...p, onboarding: t }))} />
          </div>
          <button onClick={onboard} disabled={!wallet || busy !== null} className="mt-3 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "onboard" ? "Initializing account on Testnet…" : ready ? "Refresh account status" : "Initialize account"}
          </button>
          {steps.length > 0 && (
            <ul className="mt-4 space-y-2">
              {steps.map((s, i) => (
                <li key={`${s.step}-${i}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted">{s.detail}</span>
                  {s.hash && <ExplorerLink href={explorer.tx(s.hash)}>{shortId(s.hash, 6, 6)}</ExplorerLink>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Step 3" title="Managed P2P Transfer">
          <p className="text-sm text-muted">
            Calls <code className="font-mono text-gold-bright">transfer_p2p_with_fee</code> on GlgSacController. The transfer fee is routed to the fee pool and split 20/10/10/10/50.
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="transfer-amount">Amount to receive (GLG, max 5)</label>
          <input id="transfer-amount" inputMode="decimal" value={transferAmount} onChange={(e) => setTransferAmount(e.target.value)} className="mt-1.5 w-full rounded-xl border hairline bg-black/30 px-4 py-2.5 font-mono text-ivory outline-none focus:border-gold/60" />
          <label className="mt-3 block text-xs uppercase tracking-wider text-muted" htmlFor="destination">Recipient (authorized GLG holder)</label>
          <input id="destination" value={destination} onChange={(e) => setDestination(e.target.value)} spellCheck={false} className="mt-1.5 w-full rounded-xl border hairline bg-black/30 px-4 py-2.5 font-mono text-xs text-ivory outline-none focus:border-gold/60" />
          <p className="mt-1 text-sm text-muted">Defaults to the merchant settlement account.</p>
          <button onClick={transfer} disabled={!ready || busy !== null} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "transfer" ? "Waiting for signature and confirmation…" : "Sign & send sponsored transfer"}
          </button>
        </Panel>

        <Panel eyebrow="Step 4" title="Open Redemption Escrow">
          <p className="text-sm text-muted">
            Calls <code className="font-mono text-gold-bright">request_redemption</code> on RedemptionEscrow. Your GLG is locked in escrow until the vault fulfills it or the timelock refunds you.
          </p>
          <label className="mt-4 block text-xs uppercase tracking-wider text-muted" htmlFor="redeem-amount">Amount to redeem (GLG, max 5)</label>
          <input id="redeem-amount" inputMode="decimal" value={redeemAmount} onChange={(e) => setRedeemAmount(e.target.value)} className="mt-1.5 w-full rounded-xl border hairline bg-black/30 px-4 py-2.5 font-mono text-ivory outline-none focus:border-gold/60" />
          <fieldset className="mt-3">
            <legend className="text-xs uppercase tracking-wider text-muted">Settlement</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {(["physical", "usdc"] as const).map((mode) => (
                <button key={mode} type="button" onClick={() => setSettlement(mode)} aria-pressed={settlement === mode} className={`rounded-xl border px-4 py-2.5 text-sm transition ${settlement === mode ? "border-gold/60 bg-gold/15 text-gold-bright" : "hairline text-muted hover:text-ivory"}`}>
                  {mode === "physical" ? "Physical delivery" : "USDC settlement"}
                </button>
              ))}
            </div>
          </fieldset>
          <button onClick={redeem} disabled={!ready || busy !== null} className="mt-4 w-full rounded-xl gold-gradient-btn px-5 py-3 font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {busy === "redeem" ? "Waiting for signature and confirmation…" : "Sign & open redemption"}
          </button>
        </Panel>
      </div>

      <Panel eyebrow="Anti-bot" title="Transaction protection">
        <Turnstile ref={sponsorWidget} action="sponsor" onToken={(t) => setTokens((p) => ({ ...p, sponsor: t }))} />
        <p className="mt-2 text-sm text-muted">Cloudflare Turnstile protects onboarding and fee sponsorship. Tokens are verified server-side and can be used once.</p>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Your activity" title="Submitted Transactions">
          {results.length === 0 ? (
            <p className="text-sm text-muted">Your confirmed Testnet transactions will appear here with Stellar Expert links.</p>
          ) : (
            <ul className="space-y-3">
              {results.map((r) => (
                <li key={r.hash} className="rounded-xl border hairline bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-ivory">{r.title}</span>
                    <Badge tone="green">Confirmed</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 text-xs">
                    <ExplorerLink href={explorer.tx(r.hash)}>Transaction {shortId(r.hash, 8, 6)}</ExplorerLink>
                    {r.feeBumpHash && r.feeBumpHash !== r.hash && <ExplorerLink href={explorer.tx(r.feeBumpHash)}>Fee-bump {shortId(r.feeBumpHash, 8, 6)}</ExplorerLink>}
                  </div>
                  {r.note && <p className="mt-1 text-sm text-muted">{r.note}</p>}
                </li>
              ))}
            </ul>
          )}
          {holder && holder.redemptions.length > 0 && (
            <div className="mt-4 border-t hairline pt-4">
              <p className="text-xs uppercase tracking-wider text-muted">Your redemptions</p>
              <ul className="mt-2 space-y-1 text-sm">
                {holder.redemptions.map((r) => (
                  <li key={r.id} className="flex justify-between">
                    <span>#{r.id} · {formatGrams(r.amountUg, 3)} g · {r.settlement}</span>
                    <span className="text-muted">{r.status === "Pending" ? "Open" : r.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Live protocol state" title="Fee Pool & Escrow" action={<Link href="/" className="text-xs text-gold-bright hover:underline">Full dashboard →</Link>}>
          {snapshot ? (
            <div className="space-y-4">
              <div>
                <p className="font-display text-4xl font-semibold gold-text">{formatGrams(snapshot.fees.totalCollectedUg)} g</p>
                <p className="text-sm text-muted">total fees collected</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {snapshot.fees.buckets.map((b) => (
                  <div key={b.key} className="rounded-lg border hairline p-2 text-center">
                    <p className="whitespace-nowrap text-sm text-zinc-300">{b.label}</p>
                    <p className="font-display text-lg text-ivory">{b.shareBps / 100}%</p>
                    <p className="font-mono text-xs text-gold-bright">{formatGrams(b.amountUg)}</p>
                  </div>
                ))}
              </div>
              <div className="border-t hairline pt-3">
                <p className="text-xs uppercase tracking-wider text-muted">Latest redemptions</p>
                <ul className="mt-2 space-y-1 text-sm">
                  {[...snapshot.escrow.redemptions].reverse().slice(0, 5).map((r) => (
                    <li key={r.id} className="flex justify-between gap-3">
                      <span>#{r.id} · {formatGrams(r.amountUg, 3)} g · {r.settlement}</span>
                      <span className={r.status === "Fulfilled" ? "text-emerald" : "text-sky-300"}>{r.status === "Pending" ? "Open" : r.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Loading live state…</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border hairline px-2 py-2">
      <dd className="text-sm font-semibold text-ivory">{value}</dd>
      <dt className="text-xs uppercase tracking-wider text-muted">{label}</dt>
    </div>
  );
}
