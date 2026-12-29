"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, CheckCircle2, Clock, Cpu, Database, ExternalLink, Gauge, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { CONTRACTS, explorer } from "@/lib/deployment";
import { formatGrams } from "@/lib/format";
import { formatExactClock, formatRelativeTime, type ConnectionStatus } from "@/lib/client/snapshot-store";
import { StellarLogo } from "@/components/brand/StellarLogo";
import type { Messages } from "@/lib/i18n";
import { useProtocolSnapshot } from "@/components/protocol-provider";
import { useI18n } from "@/components/locale-provider";
import { fmt } from "@/lib/i18n";

interface StatusVisual {
  label: ConnectionStatus;
  pillClass: string;
  dotClass: string;
  pingClass: string;
}

const STATUS_VISUALS: Record<ConnectionStatus, StatusVisual> = {
  live: {
    label: "live",
    pillClass: "border-emerald-500/30 bg-emerald-500/10 text-success",
    dotClass: "bg-emerald-500",
    pingClass: "bg-emerald-400",
  },
  syncing: {
    label: "syncing",
    pillClass: "border-gold/35 bg-gold/10 text-gold",
    dotClass: "bg-gold",
    pingClass: "bg-gold",
  },
  cached: {
    label: "cached",
    pillClass: "border-amber-500/35 bg-amber-500/10 text-warning",
    dotClass: "bg-amber-500",
    pingClass: "bg-amber-400",
  },
  degraded: {
    label: "degraded",
    pillClass: "border-red-500/35 bg-red-500/10 text-danger",
    dotClass: "bg-red-500",
    pingClass: "bg-red-400",
  },
};

const CONTRACT_LINKS = [
  { label: "ReserveGovernor", id: CONTRACTS.reserveGovernor },
  { label: "GlgSacController", id: CONTRACTS.glgSacController },
  { label: "RedemptionEscrow", id: CONTRACTS.redemptionEscrow },
  { label: "GLG SAC", id: CONTRACTS.glgSac },
] as const;

type SubsystemTone = "ok" | "warn" | "danger";

function subsystemDot(tone: SubsystemTone): string {
  if (tone === "ok") return "bg-emerald-500";
  if (tone === "warn") return "bg-amber-500";
  return "bg-red-500";
}

function subsystemLabel(tone: SubsystemTone, m: Messages): { text: string; className: string } {
  if (tone === "ok") return { text: m.status.healthy, className: "text-success" };
  if (tone === "warn") return { text: m.status.cachedShort, className: "text-warning" };
  return { text: m.status.degradedShort, className: "text-danger" };
}

export function ConnectionStatusPopover() {
  const { m, locale } = useI18n();
  const { data, status, isRefreshing, clientLatencyMs, lastSyncedAt, refresh } = useProtocolSnapshot();
  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visual = STATUS_VISUALS[status];

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => setOpen(false), 180);
  };

  useEffect(() => {
    if (!open) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1_000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      clearInterval(tick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  const rpcTone: SubsystemTone =
    status === "degraded"
      ? "danger"
      : data?.meta?.rpcHealthy === false || status === "cached"
        ? "warn"
        : "ok";

  const horizonTone: SubsystemTone =
    status === "degraded"
      ? "danger"
      : data?.meta?.horizonHealthy === false
        ? "warn"
        : "ok";

  const apiTone: SubsystemTone = status === "degraded" ? "danger" : "ok";

  const ledgerNumber = data?.meta?.ledger ?? data?.ledger ?? null;
  const dataSourceLabel =
    status === "live"
      ? m.status.liveOnChain
      : data
        ? m.status.cachedSnapshot
        : status === "syncing"
          ? m.common.syncing
          : m.status.reconnecting;

  const relativeSynced = formatRelativeTime(lastSyncedAt, nowMs, locale);
  const statusLabel = m.status[status];
  const exactClock = formatExactClock(lastSyncedAt);

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={() => {
        cancelClose();
        setNowMs(Date.now());
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        onClick={() => {
          cancelClose();
          setNowMs(Date.now());
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={fmt(m.status.buttonLabel, { status: statusLabel })}
        className={`inline-flex h-9 items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-all duration-200 hover:shadow-[0_4px_16px_-6px_rgba(212,175,55,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold sm:text-sm ${visual.pillClass}`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {(status === "live" || status === "syncing") && (
            <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:animate-none ${visual.pingClass}`} />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${visual.dotClass}`} />
        </span>
        <StellarLogo className="h-5 w-5 shrink-0" />
        <span className="hidden sm:inline lg:hidden">Testnet</span>
        <span className="hidden lg:inline">{m.common.stellarTestnet}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={m.status.dialogLabel}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          className="fixed inset-x-3 top-[4.5rem] z-50 mx-auto w-auto max-w-[384px] overflow-hidden rounded-2xl border border-[var(--pop-border)] bg-popover/98 text-popover-foreground shadow-[var(--pop-shadow)] backdrop-blur-xl sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2.5 sm:w-[376px]"
        >
          {/* Top header */}
          <div className="border-b border-border/70 bg-gradient-to-br from-gold/[0.09] via-transparent to-transparent px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${visual.pillClass}`}>
                <span className="relative flex h-2 w-2">
                  {(status === "live" || status === "syncing") && (
                    <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:animate-none ${visual.pingClass}`} />
                  )}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${visual.dotClass}`} />
                </span>
                {statusLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 font-mono text-[11px] font-medium text-gold">
                Protocol 30 · Soroban
              </span>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <StellarLogo className="h-5 w-5 text-foreground" />
              <p className="text-sm font-semibold tracking-tight text-foreground">{m.common.stellarTestnet}</p>
              <span className="ms-auto font-mono text-[11px] text-muted-foreground">
                {fmt(m.status.contractsVerified, { n: data?.meta?.contractsCount ?? CONTRACT_LINKS.length })}
              </span>
            </div>
          </div>

          <div className="space-y-3.5 p-4">
            {/* Live telemetry 2x2 grid */}
            <div className="grid grid-cols-2 gap-2">
              <TelemetryCell
                icon={Clock}
                label={m.status.lastSynced}
                value={relativeSynced}
                sub={exactClock || m.status.awaitingSync}
              />
              <TelemetryCell
                icon={Activity}
                label={m.status.apiLatency}
                value={clientLatencyMs != null ? `${clientLatencyMs} ms` : "—"}
                sub={data?.meta?.latencyMs ? `RPC ${data.meta.latencyMs} ms` : m.status.roundTrip}
              />
              <TelemetryCell
                icon={Cpu}
                label={m.status.latestLedger}
                value={ledgerNumber != null ? `#${ledgerNumber.toLocaleString("en-US")}` : "Testnet RPC"}
                sub={m.common.stellarTestnet}
              />
              <TelemetryCell
                icon={Database}
                label={m.status.dataSource}
                value={dataSourceLabel}
                sub={status === "live" ? m.status.directRpc : m.status.staleRevalidate}
              />
            </div>

            {/* Subsystem health rows */}
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <Server className="h-3 w-3 text-gold" />
                {m.status.subsystemHealth}
              </p>
              <div className="divide-y divide-border/60 rounded-xl border border-border/80 bg-surface-subtle/80">
                {[
                  { name: "Soroban RPC", host: "soroban-testnet.stellar.org", tone: rpcTone },
                  { name: "Horizon API", host: "horizon-testnet.stellar.org", tone: horizonTone },
                  { name: "Protocol API", host: "Cloudflare Edge", tone: apiTone },
                ].map((sub) => {
                  const lbl = subsystemLabel(sub.tone, m);
                  return (
                    <div key={sub.name} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${subsystemDot(sub.tone)}`} />
                        <span className="font-medium text-foreground">{sub.name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-end">
                        <span className="hidden truncate font-mono text-[11px] text-muted-foreground min-[360px]:inline">
                          {sub.host}
                        </span>
                        <span className={`font-medium ${lbl.className}`}>{lbl.text}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* DeFi health and 24h mint cap */}
            {data?.health && data?.mintRateLimit && (
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  <Gauge className="h-3 w-3 text-gold" />
                  {m.status.defiHealth}
                </p>
                <div className="rounded-xl border border-border/80 bg-surface-subtle/80 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <span className={`h-2 w-2 rounded-full ${data.health.healthy && !data.mintRateLimit.paused ? "bg-success" : "bg-warning"}`} />
                      {m.status.protocolHealth}
                    </span>
                    <span className={`font-medium ${data.health.healthy && !data.mintRateLimit.paused ? "text-success" : "text-warning"}`}>
                      {data.mintRateLimit.paused ? m.status.paused : data.health.healthy ? m.status.healthy : m.status.degradedShort}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      {fmt(m.status.mintingState, {
                        mint: data.health.canMint && !data.mintRateLimit.paused ? m.status.open : m.status.halted,
                        redeem: data.health.canRedeem ? m.status.open : m.status.halted,
                      })}
                    </span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatGrams(data.mintRateLimit.mintedInWindowUg, 2)} / {formatGrams(data.mintRateLimit.maxDailyMintUg, 2)} g
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Verified On-Chain Contracts */}
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <ShieldCheck className="h-3 w-3 text-gold" />
                {m.status.verifiedContracts}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {CONTRACT_LINKS.map((item) => (
                  <a
                    key={item.label}
                    href={explorer.contract(item.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center justify-between gap-1.5 rounded-lg border border-border/80 bg-background/60 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-gold/45 hover:bg-gold/10 hover:text-gold"
                  >
                    <span className="truncate">{item.label}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground transition-colors group-hover:text-gold" />
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-surface-subtle/70 px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-gold" />
              {m.status.autoSync}
            </span>
            <button
              type="button"
              onClick={() => void refresh(true)}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold/35 bg-gold/10 px-2.5 py-1 text-xs font-semibold text-gold transition-colors hover:bg-gold/20 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              {isRefreshing ? m.common.syncing : m.status.refreshNow}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TelemetryCell({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Clock;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-surface-subtle/80 px-3 py-2">
      <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
        <Icon className="h-3 w-3 text-gold" />
        {label}
      </p>
      <p className="mt-1 truncate font-mono text-sm font-semibold tabular-nums text-foreground">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}
