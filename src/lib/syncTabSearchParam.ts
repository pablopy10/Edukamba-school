import type { SetURLSearchParams } from "react-router-dom";

/** Grava `?tab=` na URL sem empilhar histórico (deep-links partilháveis). */
export function writeTabSearchParam(setSearchParams: SetURLSearchParams, tab: string) {
  setSearchParams((prev) => {
    if (prev.get("tab") === tab) return prev;
    const next = new URLSearchParams(prev);
    next.set("tab", tab);
    return next;
  }, { replace: true });
}
