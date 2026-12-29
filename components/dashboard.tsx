"use client";

import { ComplianceFlagBadge } from "./compliance-flag";

import Image from "next/image";
import Link from "next/link";
import { useProtocolSnapshot } from "./protocol-provider";
import { DashboardSkeleton } from "./skeletons";
import { formatRelativeTime } from "@/lib/client/snapshot-store";
import {
  Activity,
  ArrowRight,
  Check,
  Boxes,
  Coins,
  FileCheck2,
  Gauge,
  Landmark,
  ExternalLink,
  Lock,
  MapPin,
  Receipt,
  RefreshCw,
  Scale,
  ShieldCheck,
  Split,
  Vault,
} from "lucide-react";
import { CONTRACTS, explorer, PILOT_PARCEL, TRACEABILITY, TRANSACTIONS } from "@/lib/deployment";
import { formatGrams, formatTimestamp, formatUsdE7, shortId } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot-types";
import { useTheme } from "./theme-provider";
import { GradientASCII } from "./brand/GradientASCII";
import "./brand/GradientASCII.css";
import { FeeDonut, FEE_COLORS, OracleChart, SolvencyChart } from "./charts";
import { StellarLogo } from "./brand/StellarLogo";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { UsdcLogo } from "./brand/UsdcLogo";
import { RedemptionRow, RedemptionStatus, SettlementIcon } from "./redemptions";
import { Badge, ExplorerLink, KeyValue, Panel, Pill, Stat } from "./ui";
import { ProtocolRails } from "./protocol-positioning";
import { useI18n } from "./locale-provider";
import { fmt, translateFeeBucket, translateGuardState, translateNetwork, translateParcelState, translateSettlement, translateStep } from "@/lib/i18n";

export function Dashboard() {
  const { m, locale } = useI18n();
  const { data, status, isRefreshing, lastSyncedAt, error, refresh } = useProtocolSnapshot();
  const showCachedBanner = Boolean(data && (status === "degraded" || (status === "cached" && (error || data.meta?.status === "cached"))));

  return (
    <div className="space-y-6">
      <Hero data={data} />
      {showCachedBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warning">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
            <span>
              {fmt(m.dashboard.cachedBanner, { synced: lastSyncedAt ? fmt(m.dashboard.syncedAgo, { time: formatRelativeTime(lastSyncedAt, undefined, locale) }) : "" })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-background/70 px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:border-gold/50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            {isRefreshing ? m.common.syncing : m.dashboard.retryNow}
          </button>
        </div>
      )}
      {!data && (isRefreshing || status === "syncing") && <DashboardSkeleton />}
      {!data && !isRefreshing && error && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-gold/30 bg-card p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold text-foreground">{m.dashboard.reconnectingTitle}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {m.dashboard.reconnectingBody}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-semibold text-gold transition-colors hover:bg-gold/20"
          >
            <RefreshCw className="h-4 w-4" />
            {m.dashboard.retryConnection}
          </button>
        </div>
      )}
      {data && (
        <>
          <ReserveStats data={data} />
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
            <SolvencyPanel data={data} className="lg:col-span-2" />
            <VaultCard data={data} />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <PriceGuard data={data} className="lg:col-span-3" />
            <FeeSplit data={data} className="lg:col-span-2" />
          </div>
          <EscrowLedger data={data} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ContractsCard data={data} />
            <TransactionsCard data={data} />
          </div>
        </>
      )}
    </div>
  );
}

function Hero({ data }: { data: Snapshot | null }) {
  const { theme } = useTheme();
  const { m, locale } = useI18n();
  return (
    <section className="relative overflow-hidden rounded-2xl border border-gold/25 bg-hero">
      <GradientASCII
        shape="horizon"
        autoMorph
        clickEffect="wave"
        theme={theme}
        scale={1.14}
        softness={0.56}
        flow={0.64}
        density={0.92}
        opacity={0.9}
        flicker={0.14}
        depth={0.26}
        cellSize={14}
        radius={0.15}
        mouseInteraction
        className="absolute inset-0 z-0 h-full w-full"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r rtl:bg-gradient-to-l from-hero-overlay/95 via-hero-overlay/70 to-hero-overlay/35" />
      <div className="pointer-events-none relative z-10 grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.35fr_1fr] lg:items-center lg:p-10">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="ok" dot>{m.dashboard.heroPill}</Pill>
            <Pill tone="gold"><StellarLogo className="h-[18px] w-[18px]" />{translateNetwork(locale, data?.network)}</Pill>
            {data?.ledger && <Pill tone="neutral">{fmt(m.common.ledger, { n: data.ledger.toLocaleString("en-US") })}</Pill>}
          </div>
          <h1 className="mt-4 max-w-2xl text-3xl font-bold leading-[1.08] tracking-tight text-foreground sm:text-5xl">
            {m.dashboard.heroTitleBefore}<span className="gold-text">{m.dashboard.heroTitleAccent}</span>{m.dashboard.heroTitleAfter}
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-text-soft sm:text-base">
            <span className="mb-3 flex items-center gap-2 font-medium text-gold-bright"><GlgTokenLogo className="h-6 w-6" />{m.dashboard.heroTokenLine}</span>{m.dashboard.heroBody}
          </p>
          <div className="pointer-events-auto mt-5 flex flex-wrap gap-3">
            <Link href="/terminal" className="gold-gradient-btn inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-opacity hover:opacity-90">
              {m.dashboard.openTerminal}
              <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
            </Link>
            <Link href="/docs" className="inline-flex h-10 items-center rounded-full border border-gold/35 bg-input-surface/80 px-5 text-sm font-medium text-gold-bright backdrop-blur-md transition-colors hover:bg-gold/10">
              {m.dashboard.protocolDocs}
            </Link>
          </div>
          <p className="mt-4 text-sm text-text-soft">{m.dashboard.heroHint}</p>
        </div>
        <div className="rounded-2xl border border-gold/25 bg-hero-card p-5 backdrop-blur-md">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-gold">{m.dashboard.tryIt}</p>
          <ol className="mt-3 space-y-3 text-sm text-text-soft">
            {m.dashboard.trySteps.map((text, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-gold/40 bg-gold/10 text-sm font-semibold text-gold">{i + 1}</span>
                <span>
                  {text.includes("{usdc}") ? (
                    <>
                      {text.split("{usdc}")[0]}
                      <UsdcLogo className="mx-0.5 h-[18px] w-[18px]" />
                      USDC
                      {text.split("{usdc}")[1]}
                    </>
                  ) : (
                    text
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <ProtocolRails />
    </section>
  );
}

function ReserveStats({ data }: { data: Snapshot }) {
  const { m } = useI18n();
  const r = data.reserves;
  return (
    <div className="geo-stagger grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
      <Stat label={m.dashboard.statLocked} value={formatGrams(r.lockedPureUg)} unit="g" hint={fmt(m.dashboard.statLockedHint, { n: r.parcelCount })} icon={Lock} />
      <Stat label={m.dashboard.statExternalPor} value={formatGrams(r.externalAuditedPorUg, 0)} unit={m.dashboard.unitAudited} hint={r.enforceExternalPor ? m.dashboard.porCeilingActive : m.dashboard.porCeilingDisabled} icon={FileCheck2} tone="info" />
      <Stat label={m.dashboard.statCirculating} value={formatGrams(r.circulatingUg, 2)} unit={<span className="inline-flex items-center gap-1.5"><GlgTokenLogo className="h-5 w-5" />GLG</span>} hint={r.paused ? m.dashboard.protocolPaused : m.dashboard.netSupply} icon={Coins} />
      <Stat label={m.dashboard.statSolvency} value={r.solvencyRatio} hint={m.dashboard.solvencyHint} icon={ShieldCheck} tone="ok" />
    </div>
  );
}

function SolvencyPanel({ data, className }: { data: Snapshot; className?: string }) {
  const { m } = useI18n();
  const r = data.reserves;
  const capacityUg = BigInt(r.lockedPureUg) - BigInt(r.circulatingUg) - BigInt(data.escrow.escrowBalanceUg);
  const availableMintUg = capacityUg > 0n ? capacityUg : 0n;
  return (
    <Panel
      className={className}
      icon={Scale}
      title={m.dashboard.solvencyTitle}
      description={m.dashboard.solvencyDesc}
      action={<Pill tone={r.paused ? "danger" : "ok"} icon={ShieldCheck}>{r.paused ? m.dashboard.paused : fmt(m.dashboard.solvent, { ratio: r.solvencyRatio })}</Pill>}
    >
      <SolvencyChart lockedUg={r.lockedPureUg} circulatingUg={r.circulatingUg} auditedUg={r.externalAuditedPorUg} pendingEscrowUg={data.escrow.escrowBalanceUg} />
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        <Legend color="var(--chart-gold)" label={m.charts.locked} />
        <Legend color="var(--chart-audit)" label={m.charts.audited} />
        <Legend color="var(--chart-blue)" label={m.charts.circulating} />
        <Legend color="var(--chart-violet)" label={m.charts.escrow} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label={m.charts.locked} value={formatGrams(r.lockedPureUg) + " g"} />
        <Metric label={m.charts.audited} value={formatGrams(r.externalAuditedPorUg, 0) + " g"} />
        <Metric label={m.charts.circulating} value={formatGrams(r.circulatingUg, 2) + " GLG"} />
        <Metric label={m.dashboard.availableMint} value={formatGrams(availableMintUg, 2) + " GLG"} />
      </dl>
    </Panel>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

function PriceGuard({ data, className }: { data: Snapshot; className?: string }) {
  const { m, locale } = useI18n();
  const g = data.priceGuard;
  const spread = g.quotes.length ? Math.max(...g.quotes.map((q) => Number(q.priceE7))) - Math.min(...g.quotes.map((q) => Number(q.priceE7))) : 0;
  return (
    <Panel
      className={className}
      icon={Gauge}
      eyebrow={m.dashboard.guardEyebrow}
      title={m.dashboard.guardTitle}
      action={<Badge tone={g.breakerTripped ? "red" : "green"} dot>{g.breakerTripped ? m.dashboard.breakerTripped : m.dashboard.breakerArmed}</Badge>}
    >
      <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
        <div>
          <p className="text-4xl font-bold tracking-tight gold-text tabular-nums">{formatUsdE7(g.medianPriceE7)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{m.dashboard.guardedMedian}</p>
        </div>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label={m.dashboard.quorum} value={`${g.freshOracles}/${g.registeredOracles}`} />
          <Metric label={m.dashboard.deviation} value={`${g.observedDeviationBps} bps`} />
          <Metric label={m.dashboard.maxAllowed} value={`${g.maxDeviationBps} bps`} />
          <Metric label={m.dashboard.spread} value={`$${(spread / 1e7).toFixed(2)}`} />
        </dl>
      </div>
      <div className="mt-4">
        <OracleChart quotes={g.quotes} medianE7={g.medianPriceE7} maxDeviationBps={g.maxDeviationBps} />
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border border-border/80">
        <table className="w-full text-sm">
          <thead className="bg-secondary/60 text-start text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">{m.dashboard.oracle}</th>
              <th className="px-4 py-2 text-end font-medium">{m.dashboard.quote}</th>
              <th className="hidden px-4 py-2 text-end font-medium sm:table-cell">{m.dashboard.observed}</th>
            </tr>
          </thead>
          <tbody>
            {g.quotes.map((q, i) => (
              <tr key={q.oracle} className="border-t border-border/60">
                <td className="px-4 py-2.5">
                  <span className="me-2 text-muted-foreground">#{i + 1}</span>
                  <ExplorerLink href={explorer.account(q.oracle)}>{shortId(q.oracle)}</ExplorerLink>
                </td>
                <td className="px-4 py-2.5 text-end font-mono text-foreground">{formatUsdE7(q.priceE7)}</td>
                <td className="hidden px-4 py-2.5 text-end text-xs text-muted-foreground sm:table-cell">{formatTimestamp(q.observedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        {fmt(m.dashboard.guardState, { state: translateGuardState(locale, g.state), bps: g.maxDeviationBps })}
      </p>
    </Panel>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/40 px-3 py-2.5 text-center">
      <dd className="text-lg font-bold text-foreground tabular-nums">{value}</dd>
      <dt className="mt-0.5 text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
    </div>
  );
}

const completedCustodySteps: Record<string, string> = Object.fromEntries(
  Object.entries({
    Scanned: "governor_register_scan_pilot_parcel",
    Assigned: "governor_confirm_assignment",
    Locked: "governor_lock_pilot_parcel",
  }).flatMap(([label, step]) => {
    const tx = TRANSACTIONS.find((t) => t.step === step);
    return tx ? [[label, tx.hash]] : [];
  }),
);

function VaultCard({ data, className }: { data: Snapshot; className?: string }) {
  const { m, locale } = useI18n();
  const v = data.vault;
  const fineness = (v.finenessPer10k / 10).toFixed(1);
  return (
    <Panel className={className} icon={Vault} eyebrow={m.dashboard.custodyEyebrow} title={m.dashboard.vaultTitle} action={<Badge tone="green">{translateParcelState(locale, v.state)}</Badge>}>
      <div className="relative overflow-hidden rounded-xl border border-gold/25 bg-surface-subtle">
        <Image src="/london-gold-vault-secure-storage-bars.jpg" alt={m.dashboard.vaultAlt} width={800} height={450} unoptimized className="h-36 w-full object-cover" />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gold/20 p-3">
          <div>
            <p className="text-2xl font-bold gold-text tabular-nums">{formatGrams(v.pureUg)} g</p>
            <p className="text-sm text-text-secondary">{fmt(m.dashboard.pureGoldLine, { gross: formatGrams(v.grossUg), fineness })}</p>
          </div>
          <span className="max-w-full rounded-md border border-gold/40 bg-card px-2 py-1 font-mono text-xs font-semibold text-gold">
            {fmt(m.dashboard.fineness, { fineness })}
          </span>
        </div>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {m.dashboard.vaultBody}
      </p>

      <ol className="mt-4 space-y-1.5" aria-label={m.dashboard.lifecycle}>
        {(["Scanned", "Assigned", "Locked", "In redemption", "Delivered"] as const).map((s, i, steps) => {
          const label = translateParcelState(locale, s);
          const found = steps.indexOf((v.state === "Locked in vault" ? "Locked" : v.state) as (typeof steps)[number]);
          const current = found >= 0 ? found : 2;
          const active = i === current;
          const completed = i <= current;
          const tx = completed && v.rfidHash.replace(/^0x/, "") === PILOT_PARCEL.rfidHash ? completedCustodySteps[s] : undefined;
          const content = (
            <>
              <span className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className={["flex h-5 w-5 shrink-0 items-center justify-center rounded-full", completed ? "bg-primary text-primary-foreground" : "border border-border bg-secondary"].join(" ")}>
                  {completed ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                </span>
                <span className={active ? "font-semibold text-gold" : completed ? "font-medium text-foreground" : "text-muted-foreground"}>{label}</span>
              </span>
              {tx ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-gold">
                  {m.common.explorer}
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </span>
              ) : !completed ? (
                <span className="text-xs text-muted-foreground">{m.dashboard.notReached}</span>
              ) : null}
            </>
          );
          return (
            <li key={s} aria-current={active ? "step" : undefined}>
              {tx ? (
                <a
                  href={explorer.tx(tx)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={fmt(m.dashboard.viewTx, { step: label })}
                  title={label + ": " + tx}
                  className={["flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm transition-colors hover:border-gold/50 hover:bg-gold/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold", active ? "border-gold/40 bg-gold/10" : "border-border/80 bg-background/40"].join(" ")}
                >
                  {content}
                </a>
              ) : (
                <div className="flex min-h-9 items-center justify-between gap-3 rounded-lg border border-dashed border-border/80 px-3 py-2 text-sm">{content}</div>
              )}
            </li>
          );
        })}
      </ol>

      <dl className="mt-3">
        <KeyValue label={m.dashboard.rfidHash}><span className="font-mono text-xs" title={v.rfidHash}>{shortId(v.rfidHash, 10, 8)}</span></KeyValue>
        <KeyValue label={m.dashboard.vaultId}><span className="font-mono text-xs" title={v.vaultId}>{shortId(v.vaultId, 10, 8)}</span></KeyValue>
        <KeyValue label={m.dashboard.evidence}><span className="font-mono text-xs" title={v.evidenceSha256}>{shortId(v.evidenceSha256, 10, 8)}</span></KeyValue>
        <KeyValue label={<span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-gold" /> {m.dashboard.traceRoot}</span>}>
          <span className="font-mono text-xs" title={v.traceability.merkleRoot ?? ""}>{v.traceability.merkleRoot ? shortId(v.traceability.merkleRoot, 10, 8) : "—"}</span>
        </KeyValue>
        <KeyValue label={m.dashboard.dailyAnchor}>
          <ExplorerLink href={explorer.tx(TRACEABILITY.anchorTx)} branded>{shortId(TRACEABILITY.anchorTx, 8, 6)}</ExplorerLink>
        </KeyValue>
        <KeyValue label={m.dashboard.reserveGovernor}>
          <ExplorerLink href={explorer.contract(CONTRACTS.reserveGovernor)} branded>ReserveGovernor</ExplorerLink>
        </KeyValue>
      </dl>
    </Panel>
  );
}

function FeeSplit({ data, className }: { data: Snapshot; className?: string }) {
  const { m, locale } = useI18n();
  const total = BigInt(data.fees.totalCollectedUg);
  return (
    <Panel
      className={className}
      icon={Split}
      eyebrow={m.dashboard.feesEyebrow}
      title={m.dashboard.feesTitle}
      action={<Badge>{fmt(m.dashboard.p2pFee, { pct: (data.fees.transferFeeBps / 100).toFixed(2) })}</Badge>}
    >
      <FeeDonut buckets={data.fees.buckets} totalLabel={formatGrams(total)} />
      <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full border border-border/80" role="img" aria-label={m.dashboard.feeProportions}>
        {data.fees.buckets.map((b) => (
          <div key={b.key} style={{ width: `${b.shareBps / 100}%`, background: FEE_COLORS[b.key] }} title={`${translateFeeBucket(locale, b.key, b.label)} ${b.shareBps / 100}%`} />
        ))}
      </div>
      <ul className="mt-4 space-y-2">
        {data.fees.buckets.map((b) => (
          <li key={b.key} className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/40 px-3 py-2 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: FEE_COLORS[b.key] }} />
              {translateFeeBucket(locale, b.key, b.label)}
            </span>
            <span className="flex items-center gap-3">
              <span className="font-semibold text-foreground tabular-nums">{b.shareBps / 100}%</span>
              <span className="w-24 text-end font-mono text-xs text-gold">{formatGrams(b.amountUg)} g</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        {m.dashboard.feesFooterBefore}<ExplorerLink href={explorer.contract(data.contracts.glgSacController)}>GlgSacController</ExplorerLink>{m.dashboard.feesFooterMid}{" "}
        <ExplorerLink href={explorer.account(data.accounts.fee_pool)}>{shortId(data.accounts.fee_pool)}</ExplorerLink>{m.dashboard.feesFooterHolds}<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-foreground"><GlgTokenLogo className="h-5 w-5" />{data.balances.fee_pool} GLG</span>.
      </p>
    </Panel>
  );
}

function EscrowLedger({ data }: { data: Snapshot }) {
  const { m, locale } = useI18n();
  const e = data.escrow;
  return (
    <Panel
      icon={Landmark}
      eyebrow={m.dashboard.redemptionEyebrow}
      title={m.dashboard.escrowTitle}
      description={fmt(m.dashboard.escrowDesc, { locked: formatGrams(e.escrowBalanceUg), fulfilled: formatGrams(e.fulfilledUg) })}
      action={
        <div className="flex flex-wrap gap-2">
          <Badge tone="blue">{fmt(m.dashboard.openCount, { n: e.pendingCount })}</Badge>
          <Badge tone="green">{fmt(m.dashboard.fulfilledCount, { n: e.fulfilledCount })}</Badge>
          <Badge tone="neutral">{fmt(m.dashboard.timelockDays, { n: Math.round(e.timelockSecs / 86400) })}</Badge>
        </div>
      }
    >
      <ul className="space-y-2 md:hidden" aria-label={m.dashboard.escrowLedgerLabel}>
        {e.redemptions.map((r) => <RedemptionRow key={r.id} redemption={r} />)}
      </ul>
      {e.redemptions.length === 0 && <p className="text-sm text-muted-foreground md:hidden">{m.dashboard.noRedemptions}</p>}
      <div className="hidden overflow-x-auto rounded-xl border border-border/80 md:block">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-secondary/60 text-start text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">{m.dashboard.colId}</th>
              <th className="px-4 py-2 font-medium">{m.dashboard.colHolder}</th>
              <th className="px-4 py-2 text-end font-medium">{m.dashboard.colAmount}</th>
              <th className="px-4 py-2 font-medium">{m.dashboard.colSettlement}</th>
              <th className="px-4 py-2 font-medium">{m.dashboard.colStatus}</th>
              <th className="px-4 py-2 font-medium">{m.dashboard.colRequested}</th>
              <th className="px-4 py-2 font-medium">{m.dashboard.colReceipt}</th>
            </tr>
          </thead>
          <tbody>
            {e.redemptions.map((r) => (
              <tr key={r.id} className="border-t border-border/60">
                <td className="px-4 py-2.5 font-mono text-gold">#{r.id}</td>
                <td className="px-4 py-2.5"><ExplorerLink href={explorer.account(r.user)}>{shortId(r.user)}</ExplorerLink></td>
                <td className="whitespace-nowrap px-4 py-2.5 text-end font-mono"><span className="inline-flex items-center justify-end gap-2"><GlgTokenLogo className="h-5 w-5" />{formatGrams(r.amountUg, 3)} g</span></td>
                <td className="px-4 py-2.5"><span className="inline-flex items-center gap-2.5 whitespace-nowrap"><SettlementIcon settlement={r.settlement} size="sm" />{translateSettlement(locale, r.settlement)}</span></td>
                <td className="px-4 py-2.5">
                  <RedemptionStatus status={r.status} />
                </td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatTimestamp(r.requestedAt)}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{r.receiptHash ? shortId(r.receiptHash, 8, 6) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function ContractsCard({ data }: { data: Snapshot }) {
  const { m } = useI18n();
  const rows = [
    { name: m.dashboard.contractNames.reserveGovernor, id: data.contracts.reserveGovernor, hash: data.wasmHashes.reserveGovernor },
    { name: m.dashboard.contractNames.controller, id: data.contracts.glgSacController, hash: data.wasmHashes.glgSacController },
    { name: m.dashboard.contractNames.escrow, id: data.contracts.redemptionEscrow, hash: data.wasmHashes.redemptionEscrow },
    { name: m.dashboard.contractNames.sac, id: data.contracts.glgSac, hash: "" },
  ];
  return (
    <Panel icon={Boxes} eyebrow={m.dashboard.deploymentsEyebrow} title={m.dashboard.contractsTitle} action={<span className="inline-flex items-center gap-2 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-foreground"><StellarLogo className="h-5 w-5" />{m.common.stellarTestnet}</span>}>
      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-border/80 bg-background/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="text-sm font-medium text-foreground">{row.name}</span>
              <ExplorerLink href={explorer.contract(row.id)}>{shortId(row.id, 8, 6)}</ExplorerLink>
            </div>
            {row.hash && <p className="mt-1 truncate font-mono text-xs text-muted-foreground">WASM {row.hash}</p>}
          </li>
        ))}
        <li className="rounded-xl border border-border/80 bg-background/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="inline-flex flex-wrap items-center gap-1.5 text-sm font-medium text-foreground">{m.dashboard.glgIssuer} <ComplianceFlagBadge flag="AUTH_REQUIRED" /></span>
            <ExplorerLink href={explorer.account(data.issuer)}>{shortId(data.issuer, 8, 6)}</ExplorerLink>
          </div>
        </li>
      </ul>
    </Panel>
  );
}

function TransactionsCard({ data }: { data: Snapshot }) {
  const { m, locale } = useI18n();
  const recent = [...data.transactions].reverse();
  return (
    <Panel icon={Receipt} eyebrow={m.dashboard.verificationEyebrow} title={m.dashboard.txLogTitle} action={<Pill tone="neutral" icon={Activity}>{fmt(m.dashboard.txCount, { n: recent.length })}</Pill>} description={<span className="inline-flex items-center gap-2"><StellarLogo className="h-5 w-5 text-foreground" />{m.dashboard.txLogDesc}</span>}>
      <ul className="scrollbar-thin max-h-[420px] space-y-1 overflow-y-auto pe-1">
        {recent.map((t) => (
          <li key={t.hash} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-secondary/60">
            <span className="truncate text-sm text-foreground/90">{translateStep(locale, t.step)}</span>
            <ExplorerLink href={explorer.tx(t.hash)}>{shortId(t.hash, 8, 6)}</ExplorerLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
