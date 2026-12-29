"use client";

import { formatGrams } from "@/lib/format";
import { UsdcLogo } from "./brand/UsdcLogo";
import { GlgTokenLogo } from "./brand/GlgTokenLogo";
import { useI18n } from "./locale-provider";
import { translateRedemptionStatus, translateSettlement } from "@/lib/i18n";

export function SettlementIcon({ settlement, size = "md" }: { settlement: string; size?: "sm" | "md" }) {
  const usdc = settlement.toLowerCase().includes("usdc");
  const dimensions = size === "sm" ? "h-6 w-6" : "h-10 w-10";
  if (usdc) return <UsdcLogo className={`${dimensions}`} />;
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/15 text-gold-bright ${dimensions}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" className={size === "sm" ? "h-4 w-4" : "h-6 w-6"}>
        <path d="m8.5 4-2 6h11l-2-6h-7Z" fill="currentColor" fillOpacity=".18" />
        <path d="M4.5 13 2 20h9l-2-7h-4.5ZM15 13l-2 7h9l-2.5-7H15Z" fill="currentColor" fillOpacity=".18" />
      </svg>
    </span>
  );
}

export function RedemptionStatus({ status }: { status: string }) {
  const { m, locale } = useI18n();
  const tone =
    status === "Pending" || status === "Open"
      ? "border-amber-400/30 bg-amber-400/10 text-warning-soft"
      : status === "Fulfilled"
        ? "border-emerald-400/30 bg-emerald-400/10 text-success-soft"
        : "border-zinc-500/30 bg-zinc-500/10 text-text-secondary";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {status === "Pending" || status === "Open" ? m.redemptions.open : translateRedemptionStatus(locale, status)}
    </span>
  );
}

export function RedemptionRow({ redemption: r }: { redemption: { id: number; amountUg: string; status: string; settlement: string } }) {
  const { locale } = useI18n();
  return (
    <li className="flex items-center gap-3 rounded-xl border border-border/80 bg-background/40 p-3 transition-colors hover:border-border">
      {r.settlement.toLowerCase().includes("usdc") ? (
        <SettlementIcon settlement={r.settlement} />
      ) : (
        <GlgTokenLogo className="h-10 w-10" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="text-base font-semibold leading-tight text-foreground tabular-nums">{formatGrams(r.amountUg, 3)} g</span>
          <span className="font-mono text-xs text-muted-foreground">#{r.id}</span>
        </div>
        <p className={`mt-1 flex items-center gap-1.5 text-sm leading-snug ${r.settlement.toLowerCase().includes("usdc") ? "text-info-soft" : "text-gold-bright"}`}>
          {!r.settlement.toLowerCase().includes("usdc") && (
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
              <path d="m8.5 4-2 6h11l-2-6h-7ZM4.5 13 2 20h9l-2-7h-4.5ZM15 13l-2 7h9l-2.5-7H15Z" />
            </svg>
          )}
          <span>{translateSettlement(locale, r.settlement)}</span>
        </p>
      </div>
      <RedemptionStatus status={r.status} />
    </li>
  );
}
