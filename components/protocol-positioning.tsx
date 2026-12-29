"use client";

import Link from "next/link";
import { ArrowRight, Gauge, Layers, Lock, Scale, ShieldCheck } from "lucide-react";
import { useI18n } from "@/components/locale-provider";

const SAC_FLAGS = ["AUTH_REQUIRED", "AUTH_REVOCABLE", "AUTH_CLAWBACK_ENABLED"] as const;

const railIcons = [Scale, ShieldCheck, Lock, Gauge] as const;

function FlagList() {
  return (
    <span className="mt-1.5 flex flex-wrap gap-1">
      {SAC_FLAGS.map((flag) => (
        <code key={flag} className="max-w-full rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] leading-4 text-text-soft [overflow-wrap:anywhere]">
          {flag}
        </code>
      ))}
    </span>
  );
}

export function ProtocolRails() {
  const { m } = useI18n();
  return (
    <div data-testid="protocol-rails" className="relative z-10 border-t border-gold/25 bg-card">
      <div className="flex flex-wrap min-[360px]:flex-nowrap items-center justify-between gap-x-2 sm:gap-x-4 gap-y-1 border-b border-border px-4 py-3 sm:px-8 lg:px-10">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] sm:tracking-[0.12em] text-foreground">
          <span aria-hidden className="h-px w-5 shrink-0 bg-gold/70" />
          {m.rails.heading}
          <span className="hidden font-normal normal-case tracking-normal text-muted-foreground sm:inline">
            {m.rails.headingSub}
          </span>
        </h2>
        <Link href="/docs#architecture-comparison" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-gold underline-offset-4 hover:underline">
          <span className="sm:hidden">{m.rails.compare}</span><span className="hidden sm:inline">{m.rails.viewArchitecture}</span>
          <ArrowRight aria-hidden className="h-3.5 w-3.5 rtl:rotate-180" />
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
        {m.rails.items.map(({ title, body }, index) => {
          const Icon = railIcons[index] ?? Scale;
          return (
          <li key={title} className="flex min-w-0 gap-3 bg-card px-4 py-3 sm:block sm:px-5 sm:py-4">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold sm:hidden">
              <Icon aria-hidden className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-sm font-semibold leading-5 text-foreground">
                <Icon aria-hidden className="hidden h-4 w-4 shrink-0 text-gold sm:block" />
                {title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                {body}
                {index === 3 && (
                  <>
                    {" "}
                    <code className="font-mono text-xs text-gold [overflow-wrap:anywhere]">get_protocol_health()</code>.
                  </>
                )}
              </p>
              {index === 1 && <FlagList />}
            </div>
          </li>
          );
        })}
      </ul>
    </div>
  );
}


export function ArchitectureComparison() {
  const { m } = useI18n();
  const comparisons = m.comparison.rows;
  const code = <code className="font-mono text-xs text-gold [overflow-wrap:anywhere]">get_protocol_health()</code>;
  const active = (index: number, text: string) => {
    if (index === 3) {
      const [before, after] = text.split("{code}");
      return (<>{before}{code}{after}</>);
    }
    return (<>{text}{index === 1 && <FlagList />}</>);
  };
  return (
    <section id="architecture-comparison" aria-labelledby="architecture-comparison-title" className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-start gap-3 px-4 py-4 md:px-5 md:py-5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold">
          <Layers aria-hidden className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold">
            <span aria-hidden className="h-px w-5 bg-gold/70" />
            {m.comparison.eyebrow}
          </p>
          <h2 id="architecture-comparison-title" className="text-base font-semibold leading-snug text-foreground md:text-lg">
            {m.comparison.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {m.comparison.body}
          </p>
        </div>
      </header>

      <table className="hidden w-full table-fixed border-collapse text-start text-sm md:table">
        <colgroup>
          <col className="w-[18%]" />
          <col className="w-[32%]" />
          <col className="w-[50%]" />
        </colgroup>
        <thead>
          <tr className="border-y border-border text-xs">
            <th scope="col" className="bg-surface-subtle px-5 py-2.5 font-semibold uppercase tracking-wide text-muted-foreground">{m.comparison.layer}</th>
            <th scope="col" className="bg-surface-subtle px-5 py-2.5 font-semibold uppercase tracking-wide text-muted-foreground">{m.comparison.passiveCol}</th>
            <th scope="col" className="border-s border-gold/25 bg-gold/10 px-5 py-2.5 font-semibold uppercase tracking-wide text-gold">{m.comparison.activeCol}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {comparisons.map((row, index) => (
            <tr key={row.area}>
              <th scope="row" className="px-5 py-3 align-top text-sm font-semibold text-foreground">{row.area}</th>
              <td className="px-5 py-3 align-top leading-relaxed text-muted-foreground">{row.passive}</td>
              <td className="border-s border-gold/25 bg-gold/5 px-5 py-3 align-top leading-relaxed text-foreground">{active(index, row.active)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="divide-y divide-border border-t border-border md:hidden">
        {comparisons.map((row, index) => (
          <div key={row.area} className="px-4 py-3">
            <dt className="text-sm font-semibold text-foreground">{row.area}</dt>
            <dd className="mt-1.5 grid min-w-0 gap-1.5 text-[13px] leading-relaxed">
              <div className="text-muted-foreground">
                <span className="font-medium">{m.comparison.passiveShort} </span>
                {row.passive}
              </div>
              <div className="min-w-0 rounded-lg border border-gold/25 bg-gold/5 px-2.5 py-2 text-foreground">
                <span className="font-semibold text-gold">{m.comparison.activeShort} </span>
                {active(index, row.active)}
              </div>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
