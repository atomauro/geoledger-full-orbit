"use client";

import { useCallback, useMemo, useRef } from "react";
import { Activity, Receipt, SearchX } from "lucide-react";
import { explorer } from "@/lib/deployment";
import { shortId } from "@/lib/format";
import { fmt, translateStep } from "@/lib/i18n";
import { filterTransactions } from "@/lib/pagination";
import type { Snapshot } from "@/lib/snapshot-types";
import { StellarLogo } from "./brand/StellarLogo";
import { useI18n } from "./locale-provider";
import { Pagination, TransactionSearch, usePagination } from "./pagination";
import { ExplorerLink, Panel, Pill } from "./ui";

type Transaction = Snapshot["transactions"][number];

export function TransactionLog({ transactions }: { transactions: readonly Transaction[] }) {
  const { m, locale } = useI18n();
  const ordered = useMemo(() => [...transactions].reverse(), [transactions]);
  const filter = useCallback(
    (items: readonly Transaction[], query: string) =>
      filterTransactions(items, query, (step) =>
        locale === "en" ? [translateStep(locale, step)] : [translateStep(locale, step), translateStep("en", step)],
      ),
    [locale],
  );
  const pagination = usePagination(ordered, filter);
  const searchRef = useRef<HTMLInputElement>(null);

  return (
    <Panel
      className="min-w-0"
      icon={Receipt}
      eyebrow={m.dashboard.verificationEyebrow}
      title={m.dashboard.txLogTitle}
      action={<Pill tone="neutral" icon={Activity}>{fmt(m.dashboard.txCount, { n: transactions.length })}</Pill>}
      description={<span className="inline-flex items-center gap-2"><StellarLogo className="h-4 w-4 shrink-0 text-foreground" />{m.dashboard.txLogDesc}</span>}
    >
      <div data-transaction-log className="@container min-w-0">
        <TransactionSearch value={pagination.query} onChange={pagination.setQuery} inputRef={searchRef} />
        <div className="scroll-mt-28">
          {pagination.items.length > 0 ? (
            <ul className="divide-y divide-border/60" aria-label={m.dashboard.txLogTitle}>
              {pagination.items.map((t) => (
                <li key={t.hash} className="flex flex-col items-start gap-1.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-secondary/60 @sm:flex-row @sm:items-center @sm:justify-between @sm:gap-4 @sm:py-3">
                  <span className="w-full min-w-0 text-sm leading-relaxed text-foreground/90 first-letter:uppercase [overflow-wrap:anywhere] @sm:w-auto @sm:flex-1">
                    {translateStep(locale, t.step)}
                  </span>
                  <ExplorerLink
                    href={explorer.tx(t.hash)}
                    className="max-w-full shrink-0 whitespace-nowrap rounded-md border border-border/80 bg-surface-subtle px-2 py-1 hover:border-gold/50 @sm:px-2.5 @sm:py-1.5"
                  >
                    <bdi dir="ltr">{shortId(t.hash, 8, 6)}</bdi>
                  </ExplorerLink>
                </li>
              ))}
            </ul>
          ) : (
            <div role="status" className="flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-8 text-center">
              <SearchX aria-hidden="true" className="mb-3 h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                {pagination.query.trim() ? m.pagination.noResults : m.pagination.empty}
              </p>
              {pagination.query.trim() && (
                <>
                  <p className="mt-1 text-sm text-muted-foreground">{m.pagination.noResultsHint}</p>
                  <button
                    type="button"
                    onClick={() => {
                      pagination.setQuery("");
                      searchRef.current?.focus();
                    }}
                    className="mt-4 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-gold/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    {m.pagination.clearSearch}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <Pagination pagination={pagination} label={m.dashboard.txLogTitle} />
      </div>
    </Panel>
  );
}
