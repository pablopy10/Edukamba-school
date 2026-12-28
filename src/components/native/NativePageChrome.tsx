import { useMemo, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  fmtNativeIso,
  getNativeWeekDays,
  nativeDayHeading,
  nativeWeekRangeLabel,
  nativeWeekdayShort,
} from "@/lib/nativeWeek";

export const NATIVE_TAB_LIST_CLASSNAME =
  "scrollbar-none flex h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto py-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

export function NativePageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
        {subtitle ? <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function NativeWeekStrip({
  locale,
  selectedDay,
  onSelectDay,
  markedIso,
  todayLabel,
  prevAria,
  nextAria,
}: {
  locale: string;
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  markedIso?: Set<string> | Map<string, unknown>;
  todayLabel: string;
  prevAria: string;
  nextAria: string;
}) {
  const selectedIso = fmtNativeIso(selectedDay);
  const todayIso = fmtNativeIso(new Date());
  const weekDays = useMemo(() => getNativeWeekDays(selectedDay), [selectedDay]);
  const weekLabel = nativeWeekRangeLabel(locale, weekDays);

  const hasMark = (iso: string) => {
    if (!markedIso) return false;
    if (markedIso instanceof Set) return markedIso.has(iso);
    const value = markedIso.get(iso);
    if (Array.isArray(value)) return value.length > 0;
    return Boolean(value);
  };

  const shiftWeek = (delta: number) => {
    const next = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate());
    next.setDate(next.getDate() + delta * 7);
    onSelectDay(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10 shrink-0 rounded-2xl border-border/80 shadow-card"
          aria-label={prevAria}
          onClick={() => shiftWeek(-1)}
        >
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <p className="min-w-0 truncate text-center text-sm font-semibold text-foreground">{weekLabel}</p>
        <div className="flex items-center gap-2">
          {selectedIso !== todayIso && (
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                onSelectDay(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
              }}
              className="shrink-0 rounded-full bg-pastel-blue px-3 py-1.5 text-xs font-semibold text-pastel-blue-foreground"
            >
              {todayLabel}
            </button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0 rounded-2xl border-border/80 shadow-card"
            aria-label={nextAria}
            onClick={() => shiftWeek(1)}
          >
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {weekDays.map((d) => {
          const iso = fmtNativeIso(d);
          const selected = iso === selectedIso;
          const isToday = iso === todayIso;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onSelectDay(new Date(d.getFullYear(), d.getMonth(), d.getDate()))}
              className={cn(
                "flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center overflow-hidden rounded-2xl border px-0.5 py-1.5 transition-all active:scale-[0.98]",
                selected
                  ? "border-primary bg-primary text-primary-foreground shadow-md ring-2 ring-primary/15"
                  : "border-border/80 bg-card text-foreground shadow-card",
                isToday && !selected && "ring-2 ring-pastel-blue/40",
              )}
            >
              <span
                className={cn(
                  "w-full truncate text-center text-[10px] font-semibold uppercase leading-tight",
                  selected ? "text-primary-foreground/85" : "text-muted-foreground",
                )}
              >
                {nativeWeekdayShort(locale, d)}
              </span>
              <span className="mt-0.5 text-base font-semibold tabular-nums">{d.getDate()}</span>
              <span
                className={cn(
                  "mt-1 h-1.5 w-1.5 rounded-full",
                  hasMark(iso) ? (selected ? "bg-primary-foreground" : "bg-primary") : "bg-transparent",
                )}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function NativeDayHeading({ locale, day, countLabel }: { locale: string; day: Date; countLabel?: string }) {
  return (
    <div className="flex items-center justify-between px-1">
      <h2 className="text-sm font-semibold capitalize text-foreground">{nativeDayHeading(locale, day)}</h2>
      {countLabel ? <span className="text-xs text-muted-foreground">{countLabel}</span> : null}
    </div>
  );
}

export function NativeSearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-12 w-full rounded-full border-0 bg-card pl-10 pr-4 text-sm text-foreground shadow-card placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
      />
    </div>
  );
}

export function NativeChipRow({ children }: { children: ReactNode }) {
  return (
    <div className="scrollbar-none -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {children}
    </div>
  );
}

export function NativeChip({
  active,
  onClick,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full px-3.5 py-2 text-xs font-medium transition-all",
        active ? cn(className ?? "bg-foreground text-background", "ring-2 ring-foreground/15") : "bg-card text-muted-foreground shadow-card",
      )}
    >
      {children}
    </button>
  );
}

export function NativeFiltersToggle({
  open,
  onToggle,
  openLabel,
  closedLabel,
  count = 0,
}: {
  open: boolean;
  onToggle: () => void;
  openLabel: string;
  closedLabel: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex h-11 w-full items-center justify-between rounded-2xl bg-card px-4 text-sm font-medium text-foreground shadow-card"
    >
      <span className="inline-flex items-center gap-2">
        <SlidersHorizontal className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
        {open ? openLabel : closedLabel}
        {count > 0 && (
          <span className="rounded-full bg-pastel-blue px-2 py-0.5 text-[11px] font-semibold text-pastel-blue-foreground">
            {count}
          </span>
        )}
      </span>
      <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-90")} />
    </button>
  );
}

export function NativeEmptyDay({
  message,
  nextLabel,
  nextHint,
  onJump,
}: {
  message: string;
  nextLabel?: string;
  nextHint?: string;
  onJump?: () => void;
}) {
  return (
    <div className="rounded-2xl bg-card px-4 py-8 text-center shadow-card">
      <p className="text-sm text-muted-foreground">{message}</p>
      {onJump && nextLabel ? (
        <button
          type="button"
          onClick={onJump}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-pastel-blue px-4 py-2 text-sm font-semibold text-pastel-blue-foreground"
        >
          {nextLabel}
          <ChevronRight className="h-4 w-4" />
        </button>
      ) : null}
      {nextHint ? <p className="mt-2 text-xs text-muted-foreground">{nextHint}</p> : null}
    </div>
  );
}
