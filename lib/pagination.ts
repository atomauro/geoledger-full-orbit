export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZES = [10, 25] as const;

export type PageSize = (typeof PAGE_SIZES)[number];

export interface PaginationState {
  page: number;
  pageSize: PageSize;
  query: string;
}

export type PaginationAction =
  | { type: "page"; page: number }
  | { type: "size"; pageSize: PageSize }
  | { type: "query"; query: string }
  | { type: "reset" };

export const INITIAL_PAGINATION: PaginationState = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  query: "",
};

export function paginationReducer(state: PaginationState, action: PaginationAction): PaginationState {
  switch (action.type) {
    case "page":
      return action.page === state.page ? state : { ...state, page: action.page };
    case "size":
      return action.pageSize === state.pageSize ? state : { ...state, pageSize: action.pageSize, page: 1 };
    case "query":
      return action.query === state.query ? state : { ...state, query: action.query, page: 1 };
    case "reset":
      return state.page === 1 ? state : { ...state, page: 1 };
  }
}

export function paginate<T>(items: readonly T[], requestedPage: number, requestedSize: number = DEFAULT_PAGE_SIZE) {
  const pageSize = Number.isFinite(requestedSize) && requestedSize >= 1 ? Math.floor(requestedSize) : DEFAULT_PAGE_SIZE;
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const normalized = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const page = Math.min(pageCount, Math.max(1, normalized));
  const index = (page - 1) * pageSize;
  const visible = items.slice(index, index + pageSize);
  return {
    items: visible,
    index,
    page,
    pageSize,
    pageCount,
    total,
    start: total === 0 ? 0 : index + 1,
    end: index + visible.length,
  };
}

export function getPageItems(page: number, pageCount: number): (number | "start-ellipsis" | "end-ellipsis")[] {
  if (pageCount <= 5) return Array.from({ length: pageCount }, (_, i) => i + 1);
  if (page <= 3) return [1, 2, 3, "end-ellipsis", pageCount];
  if (page >= pageCount - 2) return [1, "start-ellipsis", pageCount - 2, pageCount - 1, pageCount];
  return [1, "start-ellipsis", page, "end-ellipsis", pageCount];
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .trim();
}

export function filterTransactions<T extends { step: string; hash: string }>(
  transactions: readonly T[],
  query: string,
  describe: (step: string) => readonly string[],
): readonly T[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return transactions;
  return transactions.filter((transaction) => {
    const description = normalizeSearch(describe(transaction.step).join(" "));
    const hash = transaction.hash.toLowerCase();
    return terms.every((term) => description.includes(term) || hash.includes(term));
  });
}
