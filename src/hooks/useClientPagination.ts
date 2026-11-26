import { useEffect, useMemo, useState } from "react";

export const DEFAULT_PAGE_SIZE = 10;

/**
 * Client-side pagination over an already-filtered array.
 * Resets to page 0 whenever `resetKey` changes (e.g. search/filters fingerprint).
 */
export function useClientPagination<T>(items: readonly T[], resetKey: string, pageSize = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [resetKey]);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  const paged = useMemo(
    () => items.slice(safePage * pageSize, safePage * pageSize + pageSize),
    [items, safePage, pageSize],
  );

  const pageFrom = items.length === 0 ? 0 : safePage * pageSize + 1;
  const pageTo = Math.min((safePage + 1) * pageSize, items.length);

  return {
    page: safePage,
    setPage,
    paged,
    totalPages,
    pageFrom,
    pageTo,
    pageSize,
    goPrev: () => setPage(Math.max(0, safePage - 1)),
    goNext: () => setPage(safePage + 1 < totalPages ? safePage + 1 : safePage),
    canPrev: safePage > 0,
    canNext: safePage + 1 < totalPages,
  };
}
