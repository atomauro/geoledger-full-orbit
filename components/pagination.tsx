"use client";

import { useId, useReducer, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useI18n } from "./locale-provider";
import { fmt } from "@/lib/i18n";
import {
  DEFAULT_PAGE_SIZE,
  INITIAL_PAGINATION,
  PAGE_SIZES,
  getPageItems,
  paginate,
  paginationReducer,
  type PageSize,
} from "@/lib/pagination";

export function usePagination<T>(
  items: readonly T[],
  filter?: (items: readonly T[], query: string) => readonly T[],
  newestKey?: string,
) {
  const [state, dispatch] = useReducer(paginationReducer, INITIAL_PAGINATION);
  const [previousNewestKey, setPreviousNewestKey] = useState(newestKey);
  if (newestKey !== previousNewestKey) {
    setPreviousNewestKey(newestKey);
    dispatch({ type: "reset" });
  }

  const filtered = filter ? filter(items, state.query) : items;
  const view = paginate(filtered, state.page, state.pageSize);
  if (view.page !== state.page) dispatch({ type: "page", page: view.page });
  return {
    ...view,
    query: state.query,
    setQuery: (query: string) => dispatch({ type: "query", query }),
    setPage: (page: number) => {
      dispatch({ type: "page", page: paginate(filtered, page, state.pageSize).page });
    },
    setPageSize: (pageSize: PageSize) => {
      dispatch({ type: "size", pageSize });
    },
  };
}

export type PaginationModel = Pick<
  ReturnType<typeof usePagination>,
  "page" | "pageSize" | "pageCount" | "total" | "start" | "end" | "setPage" | "setPageSize"
>;

const control =
  "inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40";
const idle =
  "border-border bg-card text-foreground hover:border-gold/50 hover:bg-secondary/60 disabled:hover:border-border disabled:hover:bg-card";

function revealStart(nav: HTMLElement) {
  const element = nav.previousElementSibling;
  if (!element) return;
  if (element.getBoundingClientRect().top < 80) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }
}

export function Pagination({ pagination: p, label }: { pagination: PaginationModel; label: string }) {
  const { m } = useI18n();
  const t = m.pagination;
  if (p.total <= DEFAULT_PAGE_SIZE) return null;

  return (
    <nav
      aria-label={fmt(t.label, { label })}
      data-pagination
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) {
          revealStart(event.currentTarget);
        }
      }}
      className="@container mt-4 min-w-0 border-t border-border pt-4 text-xs text-muted-foreground"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p aria-live="polite" aria-atomic="true" data-pagination-summary className="min-w-0 tabular-nums">
            {formatSummary(t.showing, p)}
          </p>
          <div className="flex items-center gap-2">
            <span>{t.rowsPerPage}</span>
            <div role="group" aria-label={t.pageSizeLabel} className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5">
              {PAGE_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={p.pageSize === size}
                  aria-label={fmt(t.pageSizeOption, { n: size })}
                  onClick={() => p.setPageSize(size)}
                  className={`inline-flex h-8 min-w-9 items-center justify-center rounded-md px-2 font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                    p.pageSize === size
                      ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 @lg:flex @lg:justify-end">
          <button
            type="button"
            aria-label={t.previousLabel}
            disabled={p.page <= 1}
            onClick={() => p.setPage(p.page - 1)}
            className={`${control} ${idle} sm:px-3`}
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
            <span className="hidden min-[360px]:inline">{t.previous}</span>
          </button>

          <span data-pagination-page className="px-1 text-center tabular-nums @lg:hidden">
            {fmt(t.page, { page: p.page, pages: p.pageCount })}
          </span>

          <div className="hidden items-center gap-1 @lg:flex">
            {getPageItems(p.page, p.pageCount).map((item) =>
              typeof item === "number" ? (
                <button
                  key={item}
                  type="button"
                  aria-label={fmt(t.goToPage, { page: item })}
                  aria-current={item === p.page ? "page" : undefined}
                  onClick={() => p.setPage(item)}
                  className={`${control} tabular-nums ${
                    item === p.page ? "border-gold/50 bg-gold/15 font-semibold text-gold" : idle
                  }`}
                >
                  {item}
                </button>
              ) : (
                <span key={item} aria-hidden="true" className="px-0.5 text-muted-foreground">
                  …
                </span>
              ),
            )}
          </div>

          <button
            type="button"
            aria-label={t.nextLabel}
            disabled={p.page >= p.pageCount}
            onClick={() => p.setPage(p.page + 1)}
            className={`${control} ${idle} sm:px-3`}
          >
            <span className="hidden min-[360px]:inline">{t.next}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>
      </div>
    </nav>
  );
}

function formatSummary(template: string, p: PaginationModel) {
  const [before, after = ""] = template.split("{range}");
  return (
    <>
      {before}
      <bdi dir="ltr">
        {p.start}
        {p.end !== p.start ? `–${p.end}` : ""}
      </bdi>
      {fmt(after, { total: p.total })}
    </>
  );
}

export function TransactionSearch({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { m, dir } = useI18n();
  const t = m.pagination;
  const id = useId();

  return (
    <div role="search" aria-label={t.searchLabel} className="relative mb-3 min-w-0">
      <label htmlFor={id} className="sr-only">{t.searchLabel}</label>
      <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        dir={dir}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t.searchPlaceholder}
        autoComplete="off"
        spellCheck={false}
        maxLength={128}
        className="h-11 w-full min-w-0 rounded-xl border border-border bg-input-surface ps-9 pe-11 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-gold/60 focus:ring-2 focus:ring-gold/20 sm:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label={t.clearSearch}
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className="absolute end-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
