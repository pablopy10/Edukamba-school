import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Fila da app: título, um detalhe, toque para abrir. O site continua com as suas tabelas. */
export function NativeListRow({
  title,
  detail,
  onClick,
  trailing,
}: {
  title: string;
  detail: string;
  onClick?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-2xl border border-border bg-background px-4 py-3 text-left shadow-soft",
        onClick && "transition-colors hover:bg-muted/30 active:scale-[0.99]",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span>
      </span>
      {trailing}
      {onClick ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
    </button>
  );
}
