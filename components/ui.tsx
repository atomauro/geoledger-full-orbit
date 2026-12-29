import type { LucideIcon } from "lucide-react";
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { StellarLogo } from "./brand/StellarLogo";

export type Tone = "gold" | "ok" | "warn" | "danger" | "info" | "neutral";

const toneChip: Record<Tone, string> = {
  ok: "border-emerald-500/25 bg-emerald-500/10 text-success",
  warn: "border-amber-500/25 bg-amber-500/10 text-warning",
  danger: "border-red-500/25 bg-red-500/10 text-danger",
  info: "border-sky-500/25 bg-sky-500/10 text-info",
  gold: "border-gold/30 bg-gold/10 text-gold",
  neutral: "border-border bg-secondary text-muted-foreground",
};

const toneIconWrap: Record<Tone, string> = {
  ok: "bg-emerald-500/10 text-success",
  warn: "bg-amber-500/10 text-warning",
  danger: "bg-red-500/10 text-danger",
  info: "bg-sky-500/10 text-info",
  gold: "bg-gold/10 text-gold",
  neutral: "bg-secondary text-muted-foreground",
};

const toneFill: Record<Tone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-sky-500",
  gold: "bg-gold",
  neutral: "bg-muted-foreground/50",
};

/** Card panel ported from gold-app's geo/ui Panel. */
export function Panel({
  children,
  className = "",
  title,
  eyebrow,
  description,
  icon: Icon,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <section className={`flex flex-col rounded-xl border border-border bg-card ${className}`}>
      {(title || eyebrow || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 md:px-5 md:pt-5">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold">
                <Icon className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              {eyebrow && (
                <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold">
                  <span aria-hidden className="h-px w-5 bg-gold/70" />
                  {eyebrow}
                </p>
              )}
              {title && <h2 className="text-base font-semibold leading-tight text-foreground md:text-lg">{title}</h2>}
              {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
            </div>
          </div>
          {action && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className="min-w-0 flex-1 p-4 md:p-5">{children}</div>
    </section>
  );
}

type BadgeTone = "gold" | "green" | "red" | "neutral" | "blue";

export function Badge({ children, tone = "gold", dot }: { children: ReactNode; tone?: BadgeTone; dot?: boolean }) {
  const map: Record<BadgeTone, Tone> = { gold: "gold", green: "ok", red: "danger", neutral: "neutral", blue: "info" };
  const t = map[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 max-w-full whitespace-normal rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneChip[t]}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${toneFill[t]}`} />}
      {children}
    </span>
  );
}

export function Pill({ tone = "neutral", icon: Icon, dot, className = "", children }: { tone?: Tone; icon?: LucideIcon; dot?: boolean; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 max-w-full whitespace-normal rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneChip[tone]} ${className}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${toneFill[tone]}`} />}
      {Icon && <Icon className="h-3 w-3" />}
      {children}
    </span>
  );
}

/** KPI tile ported from gold-app's Stat. */
export function Stat({
  label,
  value,
  unit,
  hint,
  icon: Icon,
  tone = "gold",
}: {
  label: string;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
}) {
  return (
    <div className="group min-w-0 rounded-xl border border-border bg-card p-3.5 transition-[border-color,box-shadow] duration-200 hover:border-gold/35 hover:shadow-[0_6px_24px_-12px_rgba(212,175,55,0.35)] md:p-5">
      <div className="flex items-start justify-between gap-2 md:gap-3">
        <p className="text-xs font-medium uppercase leading-snug tracking-wide text-muted-foreground md:text-xs">{label}</p>
        {Icon && (
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none md:h-9 md:w-9 ${toneIconWrap[tone]}`}>
            <Icon className="h-3.5 w-3.5 md:h-4 md:w-4" />
          </span>
        )}
      </div>
      <p className="mt-2 text-xl font-bold leading-tight tracking-tight text-foreground tabular-nums [overflow-wrap:anywhere] md:text-2xl">
        {value}
        {unit && <span className="ms-1.5 text-sm font-medium text-muted-foreground">{unit}</span>}
      </p>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function ExplorerLink({ href, children, className = "", branded = false }: { href: string; children: ReactNode; className?: string; branded?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 font-mono text-xs text-foreground underline-offset-4 transition-colors hover:text-gold hover:underline ${className}`}
    >
      {branded && <StellarLogo className="me-1 h-4 w-4" />}
      {children}
      <ExternalLink aria-hidden className="h-3 w-3 shrink-0" />
    </a>
  );
}

export function KeyValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/60 py-2.5 last:border-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-end text-sm text-foreground">{children}</dd>
    </div>
  );
}

export const GOLD = "var(--chart-gold)";

export const chartAxis = {
  tick: { fill: "var(--muted-foreground)", fontSize: 12 },
  axisLine: false,
  tickLine: false,
} as const;

export const chartTooltipStyle = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--pop-border)",
    borderRadius: 10,
    color: "var(--popover-foreground)",
    boxShadow: "var(--pop-shadow)",
    fontSize: 12,
  },
  labelStyle: { color: "var(--popover-foreground)", fontWeight: 600 },
  itemStyle: { color: "var(--popover-foreground)" },
  cursor: { fill: "rgba(212, 175, 55, 0.06)" },
} as const;
