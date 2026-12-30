import { describe, expect, it } from "vitest";
import { TRANSACTIONS } from "@/lib/deployment";
import { DICTIONARIES, LOCALES, fmt, translateStep } from "@/lib/i18n";
import {
  INITIAL_PAGINATION,
  filterTransactions,
  getPageItems,
  paginate,
  paginationReducer,
  type PaginationAction,
} from "@/lib/pagination";

const items = Array.from({ length: 104 }, (_, i) => i + 1);
const describeStep = (step: string) => [translateStep("en", step)];

function apply(actions: PaginationAction[]) {
  return actions.reduce(paginationReducer, INITIAL_PAGINATION);
}

describe("pagination", () => {
  it("slices the first, following, and final pages without losing items", () => {
    expect(paginate(items, 1)).toMatchObject({
      items: items.slice(0, 10), page: 1, pageCount: 11, total: 104, start: 1, end: 10,
    });
    expect(paginate(items, 2)).toMatchObject({
      items: items.slice(10, 20), index: 10, page: 2, start: 11, end: 20,
    });
    expect(paginate(items, 11)).toMatchObject({
      items: [101, 102, 103, 104], start: 101, end: 104,
    });
    const combined = Array.from({ length: 11 }, (_, i) => paginate(items, i + 1).items).flat();
    expect(combined).toEqual(items);
  });

  it("clamps out-of-range pages and handles empty lists", () => {
    expect(paginate(items, 0).page).toBe(1);
    expect(paginate(items, -4).page).toBe(1);
    expect(paginate(items, 99).page).toBe(11);
    expect(paginate(items, Number.NaN).page).toBe(1);
    expect(paginate(items.slice(0, 12), 5).page).toBe(2);
    expect(paginate(items, 1, 0).pageSize).toBe(10);
    expect(paginate([], 3)).toMatchObject({
      items: [], page: 1, pageCount: 1, total: 0, start: 0, end: 0,
    });
  });

  it("resets to the first page when changing page size", () => {
    const state = apply([{ type: "page", page: 4 }, { type: "size", pageSize: 25 }]);
    expect(state.page).toBe(1);
    expect(paginate(items, state.page, state.pageSize)).toMatchObject({
      pageCount: 5, start: 1, end: 25,
    });
  });

  it("filters by localized description or transaction hash and resets the page", () => {
    const clawbacks = apply([{ type: "page", page: 3 }, { type: "query", query: "  CLAWBACK  " }]);
    expect(clawbacks.page).toBe(1);
    const matches = filterTransactions(TRANSACTIONS, clawbacks.query, describeStep);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((t) => translateStep("en", t.step).toLowerCase().includes("clawback"))).toBe(true);

    const target = TRANSACTIONS[5];
    expect(filterTransactions(TRANSACTIONS, target.hash.toUpperCase(), describeStep)).toEqual([target]);
    expect(filterTransactions(TRANSACTIONS, "no-such-transaction", describeStep)).toEqual([]);

    const spanish = filterTransactions(TRANSACTIONS, "tesoreria", (step) => [translateStep("es", step)]);
    expect(spanish.length).toBeGreaterThan(0);

    const cleared = paginationReducer(clawbacks, { type: "query", query: "" });
    expect(cleared.page).toBe(1);
    expect(filterTransactions(TRANSACTIONS, cleared.query, describeStep)).toEqual(TRANSACTIONS);
  });

  it("keeps numbered navigation compact and includes the current page", () => {
    expect(getPageItems(1, 3)).toEqual([1, 2, 3]);
    for (let page = 1; page <= 11; page++) {
      const result = getPageItems(page, 11);
      expect(result[0]).toBe(1);
      expect(result[result.length - 1]).toBe(11);
      expect(result).toContain(page);
      expect(result.length).toBeLessThanOrEqual(7);
    }
  });
});

describe("pagination translations", () => {
  const placeholders = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();

  it.each(LOCALES)("provides complete pagination and search labels for %s", (locale) => {
    const base = DICTIONARIES.en.pagination;
    const translated = DICTIONARIES[locale].pagination;
    expect(Object.keys(translated).sort()).toEqual(Object.keys(base).sort());
    for (const key of Object.keys(base) as (keyof typeof base)[]) {
      expect(translated[key].trim().length).toBeGreaterThan(0);
      expect(placeholders(translated[key])).toEqual(placeholders(base[key]));
    }
    const summary = fmt(translated.showing, { range: "1–10", total: 104 });
    expect(summary).toContain("1–10");
    expect(summary).toContain("104");
    expect(summary).not.toMatch(/\{\w+\}/);
  });
});
