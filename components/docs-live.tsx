"use client";

import { RefreshCw } from "lucide-react";
import { explorer } from "@/lib/deployment";
import { formatGrams, formatUsdE7, shortId } from "@/lib/format";
import { useProtocolSnapshot } from "./protocol-provider";
import { DocsTelemetrySkeleton } from "./skeletons";
import { FeeDonut, OracleChart, SolvencyChart } from "./charts";
import { ExplorerLink, Pill } from "./ui";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { StellarLogo } from "./brand/StellarLogo";
import { useI18n } from "./locale-provider";
import { fmt, translateFeeBucket } from "@/lib/i18n";

/** Live telemetry strip wired to the shared resilient protocol snapshot provider. */
export function DocsLiveTelemetry() {
  const { m, locale } = useI18n();
  const { data: snap, status, isRefreshing, refresh } = useProtocolSnapshot();

  return (
    <section className="rounded-2xl border border-gold/30 bg-gradient-to-br from-gold/[0.08] via-card to-card p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <StellarLogo className="h-5 w-5 text-foreground" />
            {m.common.stellarTestnet} · {status === "cached" ? m.docs.liveCached : m.docs.liveRpc}
            {snap?.ledger && <span className="font-mono">· {fmt(m.common.ledger, { n: snap.ledger.toLocaleString("en-US") })}</span>}
          </p>
          <h2 className="mt-1 text-lg font-bold text-foreground">{m.docs.liveTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {m.docs.liveDesc}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh(true)}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          {isRefreshing ? m.common.syncing : m.common.refresh}
        </button>
      </div>

      {!snap ? (
        <DocsTelemetrySkeleton />
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={m.charts.locked} value={`${formatGrams(snap.reserves.lockedPureUg, 1)} g`} hint={fmt(m.docs.tileLockedHint, { n: snap.reserves.parcelCount })} />
            <Tile label={m.docs.tileCirculating} value={<span className="inline-flex flex-wrap items-center gap-1.5"><GlgTokenLogo className="h-6 w-6" />{formatGrams(snap.reserves.circulatingUg, 2)} GLG</span>} hint={m.docs.tileCirculatingHint} />
            <Tile label={m.docs.tileSolvency} value={snap.reserves.solvencyRatio} hint={m.docs.tileSolvencyHint} tone="ok" />
            <Tile
              label={m.docs.tileGuard}
              value={formatUsdE7(snap.priceGuard.medianPriceE7)}
              hint={fmt(m.docs.tileGuardHint, { fresh: snap.priceGuard.freshOracles, registered: snap.priceGuard.registeredOracles, bps: snap.priceGuard.observedDeviationBps })}
            />
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            <ChartCard title={m.docs.chartSolvency} badge={status === "cached" ? m.status.cachedShort : m.common.live} cached={status === "cached"}>
              <SolvencyChart
                lockedUg={snap.reserves.lockedPureUg}
                circulatingUg={snap.reserves.circulatingUg}
                auditedUg={snap.reserves.externalAuditedPorUg}
                pendingEscrowUg={snap.escrow.escrowBalanceUg}
              />
            </ChartCard>
            <ChartCard title={m.docs.chartOracle} badge={status === "cached" ? m.status.cachedShort : m.common.live} cached={status === "cached"}>
              <OracleChart quotes={snap.priceGuard.quotes} medianE7={snap.priceGuard.medianPriceE7} maxDeviationBps={snap.priceGuard.maxDeviationBps} />
            </ChartCard>
            <ChartCard title={m.docs.chartFees} badge={status === "cached" ? m.status.cachedShort : m.common.live} cached={status === "cached"}>
              <FeeDonut buckets={snap.fees.buckets} totalLabel={formatGrams(snap.fees.totalCollectedUg)} />
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {snap.fees.buckets.map((b) => (
                  <span key={b.key}>{translateFeeBucket(locale, b.key, b.label)} {b.shareBps / 100}%</span>
                ))}
              </div>
            </ChartCard>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2">
            {[
              { label: m.docs.liveContracts[0], id: snap.contracts.glgSac, href: explorer.contract(snap.contracts.glgSac) },
              { label: m.docs.liveContracts[1], id: snap.contracts.reserveGovernor, href: explorer.contract(snap.contracts.reserveGovernor) },
              { label: m.docs.liveContracts[2], id: snap.contracts.glgSacController, href: explorer.contract(snap.contracts.glgSacController) },
              { label: m.docs.liveContracts[3], id: snap.contracts.redemptionEscrow, href: explorer.contract(snap.contracts.redemptionEscrow) },
              { label: m.docs.liveContracts[4], id: snap.issuer, href: explorer.account(snap.issuer) },
              { label: m.docs.liveContracts[5], id: snap.accounts.fee_pool, href: explorer.account(snap.accounts.fee_pool) },
            ].map((item) => (
              <div key={item.label} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border border-border/80 bg-background/40 px-3 py-2.5 text-sm">
                <span className="font-medium text-muted-foreground">{item.label}</span>
                <ExplorerLink href={item.href}>{shortId(item.id, 8, 6)}</ExplorerLink>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint: string; tone?: "ok" }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/40 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tone === "ok" ? "text-success" : "text-foreground"}`}>{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

function ChartCard({ title, badge, cached = false, children }: { title: string; badge?: string; cached?: boolean; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/40 p-3">
      <div className="mb-1 flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <Pill tone={cached ? "warn" : "gold"}>{badge}</Pill>
      </div>
      {children}
    </div>
  );
}
