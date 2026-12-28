import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Loader2,
  MapPin,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TeacherAssessmentRow } from "@/lib/offline/teacherAvaliacoesQueries";

type EvalType = "teste" | "exame" | "trabalho" | "oral" | "continua";
type TypeFilter = EvalType | "all";
type Option = { id: string; name: string };
type TermOption = { id: string; name: string };
type Holiday = { name: string; start_date: string; end_date: string };

const TYPE_KEYS: EvalType[] = ["teste", "exame", "trabalho", "oral", "continua"];

const TYPE_CHIP: Record<EvalType, string> = {
  teste: "bg-pastel-blue text-pastel-blue-foreground",
  exame: "bg-pastel-pink text-pastel-pink-foreground",
  trabalho: "bg-pastel-green text-pastel-green-foreground",
  oral: "bg-pastel-yellow text-pastel-yellow-foreground",
  continua: "bg-pastel-lilac text-pastel-lilac-foreground",
};

export const fmtAssessmentIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const getAssessmentWeekDays = (d: Date) => {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(copy.getFullYear(), copy.getMonth(), copy.getDate());
    x.setDate(copy.getDate() + i);
    return x;
  });
};

const tt = (value?: string | null) => (value ? value.slice(0, 5) : "");

const chipTone = (type: string) => TYPE_CHIP[type as EvalType] ?? TYPE_CHIP.teste;

type Props = {
  locale: string;
  loading: boolean;
  filtered: TeacherAssessmentRow[];
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  search: string;
  onSearch: (value: string) => void;
  typeFilter: TypeFilter;
  onTypeFilter: (value: TypeFilter) => void;
  subjectFilter: string;
  onSubjectFilter: (value: string) => void;
  teacherFilter: string;
  onTeacherFilter: (value: string) => void;
  classroomFilter: string;
  onClassroomFilter: (value: string) => void;
  termFilter: string;
  onTermFilter: (value: string) => void;
  subjects: Option[];
  teachers: Option[];
  classrooms: Option[];
  terms: TermOption[];
  holidays: Holiday[];
  classroomMap: Map<string, string>;
  subjectMap: Map<string, string>;
  teacherMap: Map<string, string>;
  conflictIds: Set<string>;
  holidayConflicts: Map<string, string>;
  classroomLocked: boolean;
  subjectLocked: boolean;
  teacherLocked: boolean;
  onOpen: (id: string) => void;
  onEdit: (row: TeacherAssessmentRow) => void;
  onDelete: (id: string) => void;
  canMutate: (row: TeacherAssessmentRow) => boolean;
};

export function NativeAssessmentsView({
  locale,
  loading,
  filtered,
  selectedDay,
  onSelectDay,
  search,
  onSearch,
  typeFilter,
  onTypeFilter,
  subjectFilter,
  onSubjectFilter,
  teacherFilter,
  onTeacherFilter,
  classroomFilter,
  onClassroomFilter,
  termFilter,
  onTermFilter,
  subjects,
  teachers,
  classrooms,
  terms,
  holidays,
  classroomMap,
  subjectMap,
  teacherMap,
  conflictIds,
  holidayConflicts,
  classroomLocked,
  subjectLocked,
  teacherLocked,
  onOpen,
  onEdit,
  onDelete,
  canMutate,
}: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "avaliacoes" });
  const [filtersOpen, setFiltersOpen] = useState(false);

  const selectedIso = fmtAssessmentIso(selectedDay);
  const todayIso = fmtAssessmentIso(new Date());
  const weekDays = useMemo(() => getAssessmentWeekDays(selectedDay), [selectedDay]);
  const searching = search.trim().length > 0;

  const byDate = useMemo(() => {
    const map = new Map<string, TeacherAssessmentRow[]>();
    for (const row of filtered) {
      const key = row.date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? "") || a.title.localeCompare(b.title));
    }
    return map;
  }, [filtered]);

  const dayItems = byDate.get(selectedIso) ?? [];
  const searchGroups = useMemo(() => {
    if (!searching) return [];
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, items]) => ({ date, items }));
  }, [byDate, searching]);

  const nextAfterDay = useMemo(() => {
    return (
      [...filtered]
        .filter((row) => row.date.slice(0, 10) > selectedIso)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.start_time ?? "").localeCompare(b.start_time ?? ""))[0] ?? null
    );
  }, [filtered, selectedIso]);

  const dayHoliday = holidays.find((h) => selectedIso >= h.start_date.slice(0, 10) && selectedIso <= h.end_date.slice(0, 10));

  const extraFilterCount = [
    !subjectLocked && subjectFilter !== "all",
    !teacherLocked && teacherFilter !== "all",
    !classroomLocked && classroomFilter !== "all",
  ].filter(Boolean).length;

  const weekLabel = (() => {
    const start = weekDays[0];
    const end = weekDays[6];
    const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
    return `${fmt.format(start)} – ${fmt.format(end)}`;
  })();

  const dayHeading = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(selectedDay);

  const weekdayShort = (d: Date) =>
    new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d).replace(".", "").slice(0, 3);

  const shiftWeek = (delta: number) => {
    const next = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate());
    next.setDate(next.getDate() + delta * 7);
    onSelectDay(next);
  };

  const jumpToToday = () => {
    const now = new Date();
    onSelectDay(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  };

  const jumpToIso = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    onSelectDay(new Date(y, m - 1, d));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("header_title")}</h1>
          <p className="mt-1 text-xs text-muted-foreground">{t("header_subtitle_native")}</p>
        </div>
        {selectedIso !== todayIso && (
          <button
            type="button"
            onClick={jumpToToday}
            className="shrink-0 rounded-full bg-pastel-blue px-3 py-1.5 text-xs font-semibold text-pastel-blue-foreground"
          >
            {t("calendar_today")}
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10 shrink-0 rounded-2xl border-border/80 shadow-card"
          aria-label={t("week_prev_aria")}
          onClick={() => shiftWeek(-1)}
        >
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <p className="min-w-0 truncate text-center text-sm font-semibold text-foreground">{weekLabel}</p>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10 shrink-0 rounded-2xl border-border/80 shadow-card"
          aria-label={t("week_next_aria")}
          onClick={() => shiftWeek(1)}
        >
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {weekDays.map((d) => {
          const iso = fmtAssessmentIso(d);
          const selected = iso === selectedIso;
          const count = (byDate.get(iso) ?? []).length;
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
                {weekdayShort(d)}
              </span>
              <span className="mt-0.5 text-base font-semibold tabular-nums">{d.getDate()}</span>
              <span
                className={cn(
                  "mt-1 h-1.5 w-1.5 rounded-full",
                  count > 0 ? (selected ? "bg-primary-foreground" : "bg-primary") : "bg-transparent",
                )}
              />
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={t("search_placeholder")}
          className="h-12 w-full rounded-full border-0 bg-card pl-10 pr-4 text-sm text-foreground shadow-card placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
        />
      </div>

      <div className="scrollbar-none -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TypeChip active={typeFilter === "all"} onClick={() => onTypeFilter("all")}>
          {t("type_all")}
        </TypeChip>
        {TYPE_KEYS.map((ty) => (
          <TypeChip
            key={ty}
            active={typeFilter === ty}
            onClick={() => onTypeFilter(ty)}
            className={chipTone(ty)}
          >
            {t(`types.${ty}`)}
          </TypeChip>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setFiltersOpen((open) => !open)}
        className="flex h-11 w-full items-center justify-between rounded-2xl bg-card px-4 text-sm font-medium text-foreground shadow-card"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
          {filtersOpen ? t("filters_hide") : t("filters_btn")}
          {extraFilterCount > 0 && (
            <span className="rounded-full bg-pastel-blue px-2 py-0.5 text-[11px] font-semibold text-pastel-blue-foreground">
              {extraFilterCount}
            </span>
          )}
        </span>
        <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", filtersOpen && "rotate-90")} />
      </button>

      {filtersOpen && (
        <div className="grid grid-cols-1 gap-3 rounded-2xl bg-card p-3 shadow-card">
          <Select value={subjectFilter} onValueChange={onSubjectFilter} disabled={subjectLocked}>
            <SelectTrigger className="h-11 rounded-full">
              <SelectValue placeholder={t("filter_subject_placeholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("all_subjects")}</SelectItem>
              {subjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={teacherFilter} onValueChange={onTeacherFilter} disabled={teacherLocked}>
            <SelectTrigger className="h-11 rounded-full">
              <SelectValue placeholder={t("filter_teacher_placeholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("all_teachers")}</SelectItem>
              {teachers.map((teach) => (
                <SelectItem key={teach.id} value={teach.id}>
                  {teach.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={classroomLocked ? classroomFilter : classrooms.some((c) => c.id === classroomFilter) ? classroomFilter : "all"}
            onValueChange={onClassroomFilter}
            disabled={classroomLocked}
          >
            <SelectTrigger className="h-11 rounded-full">
              <SelectValue placeholder={t("filter_class_placeholder")} />
            </SelectTrigger>
            <SelectContent>
              {!classroomLocked && <SelectItem value="all">{t("all_classes")}</SelectItem>}
              {classrooms.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={termFilter} onValueChange={onTermFilter}>
            <SelectTrigger className="h-11 rounded-full">
              <SelectValue placeholder={t("filter_term_placeholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("all_terms")}</SelectItem>
              {terms.map((term) => (
                <SelectItem key={term.id} value={term.id}>
                  {term.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl bg-card py-16 shadow-card">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : searching ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-foreground">{t("search_results_heading")}</h2>
            <span className="text-xs text-muted-foreground">{t("results_count", { count: filtered.length })}</span>
          </div>
          {searchGroups.length === 0 ? (
            <p className="rounded-2xl bg-card px-4 py-10 text-center text-sm text-muted-foreground shadow-card">
              {t("search_results_empty")}
            </p>
          ) : (
            searchGroups.map((group) => (
              <div key={group.date} className="flex flex-col gap-2">
                <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
                    new Date(`${group.date}T12:00:00`),
                  )}
                </p>
                {group.items.map((row) => (
                  <AssessmentNativeCard
                    key={row.id}
                    row={row}
                    classroomMap={classroomMap}
                    subjectMap={subjectMap}
                    teacherMap={teacherMap}
                    conflict={conflictIds.has(row.id)}
                    holidayName={holidayConflicts.get(row.id)}
                    canMutate={canMutate(row)}
                    onOpen={onOpen}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            ))
          )}
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold capitalize text-foreground">{dayHeading}</h2>
            <span className="text-xs text-muted-foreground">{t("day_count", { count: dayItems.length })}</span>
          </div>
          {dayHoliday && (
            <p className="rounded-2xl bg-pastel-yellow/40 px-4 py-3 text-xs font-medium text-pastel-yellow-foreground">
              {t("on_holiday_named", { name: dayHoliday.name })}
            </p>
          )}
          {dayItems.length === 0 ? (
            <div className="rounded-2xl bg-card px-4 py-8 text-center shadow-card">
              <p className="text-sm text-muted-foreground">{t("none_this_day")}</p>
              {nextAfterDay && (
                <button
                  type="button"
                  onClick={() => jumpToIso(nextAfterDay.date.slice(0, 10))}
                  className="mt-4 inline-flex items-center gap-2 rounded-full bg-pastel-blue px-4 py-2 text-sm font-semibold text-pastel-blue-foreground"
                >
                  {t("jump_to_next")}
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
              {nextAfterDay && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("next_on_day", {
                    title: nextAfterDay.title,
                    date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
                      new Date(`${nextAfterDay.date.slice(0, 10)}T12:00:00`),
                    ),
                  })}
                </p>
              )}
            </div>
          ) : (
            dayItems.map((row) => (
              <AssessmentNativeCard
                key={row.id}
                row={row}
                classroomMap={classroomMap}
                subjectMap={subjectMap}
                teacherMap={teacherMap}
                conflict={conflictIds.has(row.id)}
                holidayName={holidayConflicts.get(row.id)}
                canMutate={canMutate(row)}
                onOpen={onOpen}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))
          )}
        </section>
      )}
    </div>
  );
}

const TypeChip = ({
  active,
  onClick,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "shrink-0 rounded-full px-3.5 py-2 text-xs font-medium transition-all",
      active
        ? cn(className ?? "bg-foreground text-background", "ring-2 ring-foreground/15")
        : "bg-card text-muted-foreground shadow-card",
    )}
  >
    {children}
  </button>
);

const AssessmentNativeCard = ({
  row,
  classroomMap,
  subjectMap,
  teacherMap,
  conflict,
  holidayName,
  canMutate,
  onOpen,
  onEdit,
  onDelete,
}: {
  row: TeacherAssessmentRow;
  classroomMap: Map<string, string>;
  subjectMap: Map<string, string>;
  teacherMap: Map<string, string>;
  conflict: boolean;
  holidayName?: string;
  canMutate: boolean;
  onOpen: (id: string) => void;
  onEdit: (row: TeacherAssessmentRow) => void;
  onDelete: (id: string) => void;
}) => {
  const { t } = useTranslation("pages", { keyPrefix: "avaliacoes" });
  const turma = row.classroom_id ? classroomMap.get(row.classroom_id) : "";
  const subject = row.subject_id ? subjectMap.get(row.subject_id) : "";
  const teacher = row.teacher_id ? teacherMap.get(row.teacher_id) : "";
  const typeKey = (TYPE_KEYS as string[]).includes(row.type) ? row.type : "teste";

  return (
    <article
      className={cn(
        "overflow-hidden rounded-2xl border bg-card shadow-card",
        conflict ? "border-destructive/50" : "border-border/70",
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(row.id)}
        className="flex w-full items-stretch gap-3 p-3 text-left active:bg-muted/40"
      >
        <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-muted px-1 py-2">
          <span className="text-sm font-semibold tabular-nums text-foreground">{tt(row.start_time) || "—"}</span>
          <span className="text-[10px] text-muted-foreground">{tt(row.end_time)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-sm font-semibold text-foreground">{row.title}</p>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", chipTone(row.type))}>
              {t(`types.${typeKey}`)}
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {[subject, turma].filter(Boolean).join(" · ") || t("class_fallback")}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            {row.room && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" strokeWidth={1.75} />
                {row.room}
              </span>
            )}
            {(row.weight ?? 0) > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground">{row.weight}%</span>
            )}
            {teacher && <span className="truncate">{teacher}</span>}
          </div>
          <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-pastel-blue-foreground">
            <GraduationCap className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t("tap_for_grades")}
            <ChevronRight className="h-3.5 w-3.5" />
          </p>
        </div>
      </button>
      {(conflict || holidayName) && (
        <div className="space-y-1 px-3 pb-2">
          {conflict && (
            <p className="flex items-center gap-1 text-[11px] font-medium text-destructive">
              <AlertTriangle className="h-3 w-3" /> {t("conflict_detected")}
            </p>
          )}
          {holidayName && (
            <p className="flex items-center gap-1 text-[11px] font-medium text-pastel-yellow-foreground">
              <AlertTriangle className="h-3 w-3" /> {t("on_holiday_named", { name: holidayName })}
            </p>
          )}
        </div>
      )}
      {canMutate && (
        <div className="flex items-center justify-end gap-2 border-t border-border/70 px-3 py-2">
          <button
            type="button"
            onClick={() => onEdit(row)}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-muted px-3 text-xs font-medium text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" /> {t("edit")}
          </button>
          <button
            type="button"
            onClick={() => onDelete(row.id)}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-destructive/10 px-3 text-xs font-medium text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" /> {t("delete")}
          </button>
        </div>
      )}
    </article>
  );
};
