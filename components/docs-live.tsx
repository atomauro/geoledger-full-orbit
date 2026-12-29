"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { explorer } from "@/lib/deployment";
import { formatGrams, formatUsdE7, shortId } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot-types";
import { FeeDonut, OracleChart, SolvencyChart } from "./charts";
import { ExplorerLink, Pill } from "./ui";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { StellarLogo } from "./brand/StellarLogo";

/** Live telemetry strip ported from gold-app's TestnetTelemetryPanel, wired to /api/protocol/snapshot. */
export function DocsLiveTelemetry() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/protocol/snapshot", { cache: "no-store" });
      if (res.ok) setSnap((await res.json()) as Snapshot);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    queueMicrotask(() => void load());
  }, []);

  return (
    <section className="rounded-2xl border border-gold/30 bg-gradient-to-br from-gold/[0.08] via-card to-card p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <StellarLogo className="h-4 w-4 text-foreground" />
            Stellar Testnet · Live RPC
            {snap?.ledger && <span className="font-mono">· Ledger #{snap.ledger.toLocaleString("en-US")}</span>}
          </p>
          <h2 className="mt-1 text-lg font-bold text-foreground">Live Soroban Proof-of-Reserve &amp; GLG Supply</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Read directly from ReserveGovernor, GlgSacController, and RedemptionEscrow on Protocol 30.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {!snap ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-border bg-background/40" />
          ))}
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Locked pure gold" value={`${formatGrams(snap.reserves.lockedPureUg, 1)} g`} hint={`${snap.reserves.parcelCount} vaulted RFID parcel`} />
            <Tile label="Circulating GLG supply" value={<span className="inline-flex flex-wrap items-center gap-1.5"><GlgTokenLogo className="h-5 w-5" />{formatGrams(snap.reserves.circulatingUg, 2)} GLG</span>} hint="Net of redemption burns" />
            <Tile label="Solvency invariant" value={snap.reserves.solvencyRatio} hint="Locked pure gold ÷ circulating" tone="ok" />
            <Tile
              label="Price guard · XAU/USD"
              value={formatUsdE7(snap.priceGuard.medianPriceE7)}
              hint={`${snap.priceGuard.freshOracles}/${snap.priceGuard.registeredOracles} oracles · ${snap.priceGuard.observedDeviationBps} bps`}
            />
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            <ChartCard title="Reserves vs circulating GLG">
              <SolvencyChart
                lockedUg={snap.reserves.lockedPureUg}
                circulatingUg={snap.reserves.circulatingUg}
                auditedUg={snap.reserves.externalAuditedPorUg}
                pendingEscrowUg={snap.escrow.escrowBalanceUg}
              />
            </ChartCard>
            <ChartCard title="Oracle quorum & deviation band">
              <OracleChart quotes={snap.priceGuard.quotes} medianE7={snap.priceGuard.medianPriceE7} maxDeviationBps={snap.priceGuard.maxDeviationBps} />
            </ChartCard>
            <ChartCard title="Fee pool split 20/10/10/10/50">
              <FeeDonut buckets={snap.fees.buckets} totalLabel={formatGrams(snap.fees.totalCollectedUg)} />
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {snap.fees.buckets.map((b) => (
                  <span key={b.key}>{b.label} {b.shareBps / 100}%</span>
                ))}
              </div>
            </ChartCard>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2">
            {[
              { label: "GLG Asset SAC Contract", id: snap.contracts.glgSac, href: explorer.contract(snap.contracts.glgSac) },
              { label: "ReserveGovernor (Soroban)", id: snap.contracts.reserveGovernor, href: explorer.contract(snap.contracts.reserveGovernor) },
              { label: "GlgSacController (Soroban)", id: snap.contracts.glgSacController, href: explorer.contract(snap.contracts.glgSacController) },
              { label: "RedemptionEscrow (Soroban)", id: snap.contracts.redemptionEscrow, href: explorer.contract(snap.contracts.redemptionEscrow) },
              { label: "Classic GLG Issuer (home_domain set)", id: snap.issuer, href: explorer.account(snap.issuer) },
              { label: "Fee pool account", id: snap.accounts.fee_pool, href: explorer.account(snap.accounts.fee_pool) },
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
      <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tone === "ok" ? "text-emerald-400" : "text-foreground"}`}>{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/40 p-3">
      <div className="mb-1 flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <Pill tone="gold">Live</Pill>
      </div>
      {children}
    </div>
  );
}
