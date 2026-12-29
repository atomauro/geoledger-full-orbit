"use client";

import { Activity, ArrowLeftRight, Gauge, Landmark, ShieldCheck, Timer } from "lucide-react";
import { explorer } from "@/lib/deployment";
import { formatGrams } from "@/lib/format";
import { useProtocolSnapshot } from "./protocol-provider";
import { useI18n } from "./locale-provider";
import { fmt } from "@/lib/i18n";
import { ExplorerLink, Pill } from "./ui";

const guaranteeIcons = [ArrowLeftRight, Activity, Gauge, Landmark] as const;

function StatusChip({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/50 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${ok ? "text-success" : "text-warning"}`}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? "bg-success" : "bg-warning"}`} />
        {value}
      </p>
    </div>
  );
}

/** Live DeFi composability and downstream risk shield, fed by the shared protocol snapshot. */
export function DefiRiskShield() {
  const { m } = useI18n();
  const { data: snap, status } = useProtocolSnapshot();
  const health = snap?.health;
  const limit = snap?.mintRateLimit;

  const minted = limit ? BigInt(limit.mintedInWindowUg) : 0n;
  const cap = limit ? BigInt(limit.maxDailyMintUg) : 0n;
  const pct = cap > 0n ? Number((minted * 10_000n) / cap) / 100 : 0;
  const mintOpen = Boolean(health?.canMint) && !limit?.paused;

  return (
    <section
      id="defi-risk-shield"
      className="overflow-hidden rounded-2xl border border-gold/30 bg-gradient-to-br from-gold/[0.07] via-card to-card p-5 sm:p-6 md:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold">
            <ShieldCheck className="h-4 w-4" />
            {m.defi.eyebrow}
          </p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {m.defi.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {m.defi.body}
          </p>
        </div>
        <Pill tone={status === "cached" ? "warn" : "gold"}>{status === "cached" ? m.status.cachedShort : m.status.liveOnChain}</Pill>
      </div>

      <div className="mt-6 rounded-2xl border border-border/80 bg-background/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            <Activity className="h-4 w-4 text-gold" />
            {m.defi.oracleTitle}
            <code className="rounded-md border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
              get_protocol_health
            </code>
          </h3>
          {snap && <ExplorerLink href={explorer.contract(snap.contracts.reserveGovernor)}>ReserveGovernor</ExplorerLink>}
        </div>

        {!health || !limit ? (
          <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-6" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-[62px] animate-pulse rounded-xl border border-border/60 bg-muted/30" />
            ))}
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-6">
              <StatusChip label={m.defi.protocolHealth} value={health.healthy ? m.defi.healthy : m.defi.degraded} ok={health.healthy} />
              <StatusChip label={m.defi.minting} value={mintOpen ? m.defi.open : m.defi.halted} ok={mintOpen} />
              <StatusChip label={m.defi.redemptions} value={health.canRedeem ? m.defi.open : m.defi.halted} ok={health.canRedeem} />
              <StatusChip
                label={m.defi.circuitBreaker}
                value={health.breakerTripped ? m.defi.tripped : m.defi.armed}
                ok={!health.breakerTripped}
              />
              <StatusChip label={m.defi.externalPor} value={health.porFresh ? m.defi.fresh : m.defi.stale} ok={health.porFresh} />
              <StatusChip label={m.defi.emergencyPause} value={limit.paused ? m.defi.active : m.defi.inactive} ok={!limit.paused} />
            </div>

            <div className="mt-4 rounded-xl border border-border/80 bg-background/50 p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Timer className="h-3.5 w-3.5 text-gold" />
                  {m.defi.mintCap}
                </p>
                <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatGrams(limit.mintedInWindowUg, 2)} / {formatGrams(limit.maxDailyMintUg, 2)} g
                </p>
              </div>
              <div
                className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-gold/15"
                role="progressbar"
                aria-label={m.defi.capUsed}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r rtl:bg-gradient-to-l from-gold-dark via-gold to-gold-bright transition-[width] duration-500"
                  style={{ width: `${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {fmt(m.defi.remaining, { amount: formatGrams(limit.remainingUg, 2), hours: Math.round(limit.windowSeconds / 3600) })} <code className="font-mono">GlgSacController</code>
              </p>
            </div>
          </>
        )}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {m.defi.guarantees.map(({ title, body }, i) => {
          const Icon = guaranteeIcons[i] ?? ShieldCheck;
          return (
          <article key={title} className="rounded-2xl border border-border/80 bg-background/40 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold">
                <Icon className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {fmt(m.defi.guarantee, { n: i + 1 })}
                </p>
                <h3 className="mt-0.5 text-sm font-semibold text-foreground sm:text-base">{title}</h3>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{body}</p>
          </article>
          );
        })}
      </div>
    </section>
  );
}
