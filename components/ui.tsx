import type { ReactNode } from "react";

export function Panel({ children, className = "", title, eyebrow, action }: { children: ReactNode; className?: string; title?: string; eyebrow?: string; action?: ReactNode }) {
  return (
    <section className={`panel p-5 sm:p-6 ${className}`}>
      {(title || eyebrow || action) && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            {eyebrow && <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-gold">{eyebrow}</p>}
            {title && <h2 className="mt-1 font-display text-2xl font-semibold text-ivory">{title}</h2>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ children, tone = "gold" }: { children: ReactNode; tone?: "gold" | "green" | "red" | "neutral" | "blue" }) {
  const tones = {
    gold: "border-gold/30 bg-gold/10 text-gold-bright",
    green: "border-emerald/30 bg-emerald/10 text-emerald",
    red: "border-rose/30 bg-rose/10 text-rose",
    neutral: "border-white/10 bg-white/5 text-muted",
    blue: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  };
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function ExplorerLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 font-mono text-xs text-gold-bright/90 underline-offset-4 hover:text-gold-bright hover:underline ${className}`}>
      {children}
      <span aria-hidden>↗</span>
    </a>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b hairline py-2.5 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-right text-sm text-ivory">{children}</dd>
    </div>
  );
}
