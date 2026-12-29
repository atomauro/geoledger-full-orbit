"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { explorer } from "@/lib/deployment";
import { formatGrams, formatTimestamp, formatUsdE7, shortId } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot-types";
import { Badge, ExplorerLink, KeyValue, Panel } from "./ui";

const REFRESH_MS = 15_000;

const FEE_COLORS: Record<string, string> = {
  holders: "#f1d48a",
  velocity: "#d4af5a",
  producers: "#b8923f",
  merchants: "#9a7830",
  operations: "#6f5622",
};

function stepLabel(step: string): string {
  return step.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function Dashboard() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/protocol/snapshot", { cache: "no-store" });
      if (!res.ok) throw new Error("Snapshot unavailable");
      setData((await res.json()) as Snapshot);
      setError(null);
    } catch {
      setError("Live protocol data is temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
    const id = setInterval(() => void load(), REFRESH_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  return (
    <div className="space-y-6">
      <Hero data={data} />
      {error && <p className="rounded-lg border border-rose/30 bg-rose/10 px-4 py-3 text-sm text-rose">{error}</p>}
      {loading && !data && <SkeletonGrid />}
      {data && (
        <>
          <ReserveStats data={data} />
          <div className="grid gap-6 lg:grid-cols-5">
            <PriceGuard data={data} className="lg:col-span-3" />
            <VaultCard data={data} className="lg:col-span-2" />
          </div>
          <FeeSplit data={data} />
          <EscrowLedger data={data} />
          <div className="grid gap-6 lg:grid-cols-2">
            <ContractsCard data={data} />
            <TransactionsCard data={data} />
          </div>
        </>
      )}
    </div>
  );
}

function Hero({ data }: { data: Snapshot | null }) {
  return (
    <section className="panel relative overflow-hidden p-6 sm:p-10">
      <div className="grid-bg pointer-events-none absolute inset-0" />
      <div className="relative grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">● Live on-chain telemetry</Badge>
            <Badge>{data?.network ?? "Stellar Testnet (Protocol 30)"}</Badge>
            {data?.ledger && <Badge tone="neutral">Ledger #{data.ledger.toLocaleString("en-US")}</Badge>}
          </div>
          <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
            Institutional gold, <span className="gold-text">settled on Stellar.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
            GLG is a gram-denominated gold asset whose supply is capped by locked, RFID-traced bullion. Reserve governance,
            a multi-oracle price guard, programmable fee splits, and a timelocked redemption escrow all run as Soroban
            contracts you can inspect and transact with.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/demo" className="rounded-full bg-gradient-to-r from-gold-bright to-gold px-6 py-3 text-sm font-semibold text-black transition hover:brightness-110">
              Open the Judge Playground →
            </Link>
            <Link href="/docs" className="rounded-full border border-gold/30 px-6 py-3 text-sm font-semibold text-gold-bright transition hover:bg-gold/10">
              Protocol docs
            </Link>
          </div>
        </div>
        <div className="rounded-2xl border border-gold/20 bg-black/30 p-5">
          <p className="text-[11px] uppercase tracking-[0.22em] text-gold">Try it in 10 seconds</p>
          <ol className="mt-3 space-y-2.5 text-sm text-ivory/90">
            {[
              "Create a Passkey demo wallet or connect Freighter, LOBSTR, xBull, or Albedo.",
              "Get onboarded: Friendbot XLM, GLG trustline, issuer authorization, 10 GLG.",
              "Send a sponsored P2P transfer and watch the 5-way fee split update.",
              "Open a redemption escrow for physical delivery or USDC settlement.",
            ].map((text, i) => (
              <li key={text} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-gold/40 text-xs text-gold-bright">{i + 1}</span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading protocol data">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="panel h-32 animate-pulse" />
      ))}
    </div>
  );
}

function ReserveStats({ data }: { data: Snapshot }) {
  const r = data.reserves;
  const stats = [
    { label: "Locked pure gold", value: formatGrams(r.lockedPureUg), unit: "g", hint: `${r.parcelCount} vaulted parcel · RFID traced` },
    { label: "External PoR enforcement", value: formatGrams(r.externalAuditedPorUg, 0), unit: "g audited", hint: r.enforceExternalPor ? "Enforced on-chain" : "Not enforced" },
    { label: "Circulating GLG", value: formatGrams(r.circulatingUg, 2), unit: "GLG", hint: r.paused ? "Protocol paused" : "Net supply minted on Stellar" },
    { label: "Solvency ratio", value: r.solvencyRatio, unit: "", hint: "Locked pure gold ÷ circulating GLG" },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="panel p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-muted">{s.label}</p>
          <p className="mt-3 font-display text-4xl font-semibold text-ivory">
            <span className="gold-text">{s.value}</span>
            {s.unit && <span className="ml-1.5 font-sans text-sm text-muted">{s.unit}</span>}
          </p>
          <p className="mt-2 text-xs text-muted">{s.hint}</p>
        </div>
      ))}
    </div>
  );
}

function PriceGuard({ data, className }: { data: Snapshot; className?: string }) {
  const g = data.priceGuard;
  return (
    <Panel
      className={className}
      eyebrow="Multi-oracle price guard"
      title="XAU/USD Gold Price Guard"
      action={<Badge tone={g.breakerTripped ? "red" : "green"}>{g.breakerTripped ? "Circuit breaker tripped" : "Circuit breaker armed · healthy"}</Badge>}
    >
      <div className="grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <div>
          <p className="font-display text-5xl font-semibold gold-text">{formatUsdE7(g.medianPriceE7)}</p>
          <p className="mt-1 text-xs text-muted">Guarded median · USD per troy ounce</p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          <Metric label="Live oracles" value={`${g.freshOracles}/${g.registeredOracles}`} />
          <Metric label="Deviation" value={`${g.observedDeviationBps} bps`} />
          <Metric label="Max allowed" value={`${g.maxDeviationBps} bps`} />
        </dl>
      </div>
      <div className="mt-5 overflow-hidden rounded-xl border hairline">
        <table className="w-full text-sm">
          <thead className="bg-white/[0.03] text-left text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Oracle</th>
              <th className="px-4 py-2 text-right font-medium">Quote</th>
              <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Observed</th>
            </tr>
          </thead>
          <tbody>
            {g.quotes.map((q, i) => (
              <tr key={q.oracle} className="border-t hairline">
                <td className="px-4 py-2.5">
                  <span className="mr-2 text-muted">#{i + 1}</span>
                  <ExplorerLink href={explorer.account(q.oracle)}>{shortId(q.oracle)}</ExplorerLink>
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-ivory">{formatUsdE7(q.priceE7)}</td>
                <td className="hidden px-4 py-2.5 text-right text-xs text-muted sm:table-cell">{formatTimestamp(q.observedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        State: {g.state}. Minting and new redemptions halt if quotes lose quorum, go stale, or diverge beyond {g.maxDeviationBps} bps.
      </p>
    </Panel>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border hairline bg-white/[0.02] px-3 py-3">
      <dd className="font-display text-2xl font-semibold text-ivory">{value}</dd>
      <dt className="mt-0.5 text-[11px] uppercase tracking-wider text-muted">{label}</dt>
    </div>
  );
}

function VaultCard({ data, className }: { data: Snapshot; className?: string }) {
  const v = data.vault;
  const fineness = (v.finenessPer10k / 10).toFixed(1);
  return (
    <Panel className={className} eyebrow="Custody" title="Vault Custody & Traceability" action={<Badge tone="green">{v.state}</Badge>}>
      <div className="flex items-center gap-4 rounded-xl border border-gold/20 bg-gradient-to-br from-gold/10 to-transparent p-4">
        <div className="grid h-16 w-24 shrink-0 place-items-center rounded-md border border-gold/40 bg-gradient-to-br from-gold-bright via-gold to-gold-deep text-center font-display text-xs font-bold leading-tight text-black shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]">
          FINE GOLD
          <br />
          {fineness}‰
        </div>
        <div>
          <p className="font-display text-3xl font-semibold gold-text">{formatGrams(v.pureUg)} g</p>
          <p className="text-xs text-muted">Pure gold · gross {formatGrams(v.grossUg)} g at {fineness}‰</p>
        </div>
      </div>
      <dl className="mt-4">
        <KeyValue label="RFID hash"><span className="font-mono text-xs" title={v.rfidHash}>{shortId(v.rfidHash, 10, 8)}</span></KeyValue>
        <KeyValue label="Vault ID"><span className="font-mono text-xs" title={v.vaultId}>{shortId(v.vaultId, 10, 8)}</span></KeyValue>
        <KeyValue label="Evidence SHA-256"><span className="font-mono text-xs" title={v.evidenceSha256}>{shortId(v.evidenceSha256, 10, 8)}</span></KeyValue>
        <KeyValue label={`${v.traceability.jurisdiction} traceability root`}>
          <span className="font-mono text-xs" title={v.traceability.merkleRoot ?? ""}>{v.traceability.merkleRoot ? shortId(v.traceability.merkleRoot, 10, 8) : "—"}</span>
        </KeyValue>
        <KeyValue label="Daily root anchor">
          <ExplorerLink href={explorer.tx(v.traceability.anchorTx)}>{shortId(v.traceability.anchorTx, 8, 6)}</ExplorerLink>
        </KeyValue>
      </dl>
    </Panel>
  );
}

function FeeSplit({ data }: { data: Snapshot }) {
  const total = BigInt(data.fees.totalCollectedUg);
  return (
    <Panel
      eyebrow="Programmable economics"
      title="5-Way Programmable Fee Pool"
      action={<Badge>P2P transfer fee {(data.fees.transferFeeBps / 100).toFixed(2)}%</Badge>}
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
        <div className="lg:w-64">
          <p className="font-display text-5xl font-semibold gold-text">{formatGrams(total)}</p>
          <p className="mt-1 text-xs text-muted">grams collected in the fee pool · updates live after each transfer</p>
        </div>
        <div className="flex-1">
          <div className="flex h-4 w-full overflow-hidden rounded-full border hairline" role="img" aria-label="Fee split proportions">
            {data.fees.buckets.map((b) => (
              <div key={b.key} style={{ width: `${b.shareBps / 100}%`, background: FEE_COLORS[b.key] }} title={`${b.label} ${b.shareBps / 100}%`} />
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-5">
            {data.fees.buckets.map((b) => (
              <div key={b.key} className="rounded-xl border hairline bg-white/[0.02] p-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: FEE_COLORS[b.key] }} />
                  <span className="text-xs text-muted">{b.label}</span>
                </div>
                <p className="mt-2 font-display text-2xl font-semibold text-ivory">{b.shareBps / 100}%</p>
                <p className="font-mono text-xs text-gold-bright">{formatGrams(b.amountUg)} g</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted">
        Read from <ExplorerLink href={explorer.contract(data.contracts.glgSacController)}>GlgSacController</ExplorerLink> · fee pool account{" "}
        <ExplorerLink href={explorer.account(data.accounts.fee_pool)}>{shortId(data.accounts.fee_pool)}</ExplorerLink> holds {data.balances.fee_pool} GLG.
      </p>
    </Panel>
  );
}

function EscrowLedger({ data }: { data: Snapshot }) {
  const e = data.escrow;
  return (
    <Panel
      eyebrow="Redemption"
      title="Live Redemption Escrow Ledger"
      action={
        <div className="flex flex-wrap gap-2">
          <Badge tone="blue">{e.pendingCount} open</Badge>
          <Badge tone="green">{e.fulfilledCount} fulfilled</Badge>
          <Badge tone="neutral">{Math.round(e.timelockSecs / 86400)}-day timelock</Badge>
        </div>
      }
    >
      <div className="overflow-x-auto rounded-xl border hairline">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-white/[0.03] text-left text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">ID</th>
              <th className="px-4 py-2 font-medium">Holder</th>
              <th className="px-4 py-2 text-right font-medium">Amount</th>
              <th className="px-4 py-2 font-medium">Settlement</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Requested</th>
              <th className="px-4 py-2 font-medium">Receipt</th>
            </tr>
          </thead>
          <tbody>
            {e.redemptions.map((r) => (
              <tr key={r.id} className="border-t hairline">
                <td className="px-4 py-2.5 font-mono text-gold-bright">#{r.id}</td>
                <td className="px-4 py-2.5"><ExplorerLink href={explorer.account(r.user)}>{shortId(r.user)}</ExplorerLink></td>
                <td className="px-4 py-2.5 text-right font-mono">{formatGrams(r.amountUg, 3)} g</td>
                <td className="px-4 py-2.5">{r.settlement}</td>
                <td className="px-4 py-2.5">
                  <Badge tone={r.status === "Fulfilled" ? "green" : r.status === "Pending" ? "blue" : "neutral"}>{r.status === "Pending" ? "Open" : r.status}</Badge>
                </td>
                <td className="px-4 py-2.5 text-xs text-muted">{formatTimestamp(r.requestedAt)}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted">{r.receiptHash ? shortId(r.receiptHash, 8, 6) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        Escrowed now: {formatGrams(e.escrowBalanceUg, 3)} g. Holders reclaim 100% of escrowed GLG if the vault operator does not fulfill before the timelock expires.
        New redemptions opened in the <Link href="/demo" className="text-gold-bright hover:underline">Judge Playground</Link> appear here.
      </p>
    </Panel>
  );
}

function ContractsCard({ data }: { data: Snapshot }) {
  const rows = [
    { name: "Reserve Governor", id: data.contracts.reserveGovernor, hash: data.wasmHashes.reserveGovernor },
    { name: "GLG SAC Controller", id: data.contracts.glgSacController, hash: data.wasmHashes.glgSacController },
    { name: "Redemption Escrow", id: data.contracts.redemptionEscrow, hash: data.wasmHashes.redemptionEscrow },
    { name: "GLG Stellar Asset Contract", id: data.contracts.glgSac, hash: "" },
  ];
  return (
    <Panel eyebrow="Deployments" title="Contracts on Stellar Testnet">
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border hairline bg-white/[0.02] p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-ivory">{row.name}</span>
              <ExplorerLink href={explorer.contract(row.id)}>{shortId(row.id, 8, 6)}</ExplorerLink>
            </div>
            {row.hash && <p className="mt-1 truncate font-mono text-[11px] text-muted">WASM {row.hash}</p>}
          </li>
        ))}
        <li className="rounded-xl border hairline bg-white/[0.02] p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-ivory">GLG issuer · AUTH_REQUIRED</span>
            <ExplorerLink href={explorer.account(data.issuer)}>{shortId(data.issuer, 8, 6)}</ExplorerLink>
          </div>
        </li>
      </ul>
    </Panel>
  );
}

function TransactionsCard({ data }: { data: Snapshot }) {
  const recent = [...data.transactions].reverse();
  return (
    <Panel eyebrow="Verification" title="On-chain Transaction Log">
      <ul className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
        {recent.map((t) => (
          <li key={t.hash} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]">
            <span className="truncate text-sm text-ivory/90">{stepLabel(t.step)}</span>
            <ExplorerLink href={explorer.tx(t.hash)}>{shortId(t.hash, 8, 6)}</ExplorerLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
