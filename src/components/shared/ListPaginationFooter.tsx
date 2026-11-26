import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

type Props = {
  pageFrom: number;
  pageTo: number;
  total: number;
  currentPage: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  canNext: boolean;
  disabled?: boolean;
  /** Optional override for the "showing X–Y of Z" label (already translated). */
  showingLabel?: string;
};

export function ListPaginationFooter({
  pageFrom,
  pageTo,
  total,
  currentPage,
  totalPages,
  onPrev,
  onNext,
  canPrev,
  canNext,
  disabled = false,
  showingLabel,
}: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "shared" });

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-border p-5 sm:flex-row">
      <p className="text-xs text-muted-foreground">
        {showingLabel ?? t("pagination_showing", { from: pageFrom, to: pageTo, total })}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onPrev}
          disabled={!canPrev || disabled}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"
          aria-label={t("page_prev")}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-xs text-muted-foreground">
          {t("page_indicator", { current: currentPage + 1, total: totalPages })}
        </span>
        <button
          type="button"
          onClick={onNext}
          disabled={!canNext || disabled}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"
          aria-label={t("page_next")}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
