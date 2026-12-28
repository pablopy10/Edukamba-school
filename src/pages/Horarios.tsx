import { useEffect, useMemo, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Plus, Settings2, User, MapPin, Pencil, Trash2, Sun, Sunset, Moon, Loader2, AlertCircle, ChevronLeft, ChevronRight, Clock, Sparkles, Music2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useParentChildren } from "@/hooks/useParentChildren";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useTeacherClassrooms } from "@/hooks/useTeacherClassrooms";
import { useStudentSelf } from "@/hooks/useStudentSelf";
import { PageLoadingSkeleton } from "@/components/dashboard/PageLoadingSkeleton";
import { NativeMobileFabPortal } from "@/components/dashboard/NativeMobileFabPortal";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScheduleFormDialog, type ScheduleRecord } from "@/components/horarios/ScheduleFormDialog";
import { TimeSlotsDialog } from "@/components/horarios/TimeSlotsDialog";
import { GenerateTimetablePanel } from "@/components/horarios/GenerateTimetablePanel";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { isMobileAppExperience, NATIVE_MOBILE_FAB_BUTTON_CLASSNAME } from "@/lib/nativeApp";
import {
  NativeDayHeading,
  NativeFiltersToggle,
  NativePageHeader,
  NativeWeekStrip,
} from "@/components/native/NativePageChrome";
import { fmtNativeIso } from "@/lib/nativeWeek";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { useHorariosDatasetQuery } from "@/hooks/queries/useHorariosDatasetQuery";
import type { HorariosFetchScope } from "@/lib/api/fetchHorariosDataset";
import type { ExtraActivitySchedule, ScheduleRow, TimeSlotRow } from "@/lib/api/fetchHorariosDataset";
import { extraActivityOccursOn, schedulesForTeacherProfile } from "@/lib/api/fetchHorariosDataset";
import type { DragEvent as ReactDragEvent } from "react";
import { useTranslation } from "react-i18next";
import { periodLabelToShift } from "@/lib/classroomPeriodShift";

type Option = { id: string; name: string; subjectId?: string | null; period?: string | null };

/** Monday–Friday column keys (aligned with DB `day_of_week`). */
const DOW_GRID = [1, 2, 3, 4, 5] as const;

const SHIFT_SHAPE = {
  MORNING: { icon: Sun, classes: "bg-pastel-yellow text-pastel-yellow-foreground" },
  AFTERNOON: { icon: Sunset, classes: "bg-pastel-pink text-pastel-pink-foreground" },
  EVENING: { icon: Moon, classes: "bg-pastel-lilac text-pastel-lilac-foreground" },
} as const;

const PASTEL_PALETTE = [
  "bg-pastel-blue text-pastel-blue-foreground",
  "bg-pastel-lilac text-pastel-lilac-foreground",
  "bg-pastel-green text-pastel-green-foreground",
  "bg-pastel-yellow text-pastel-yellow-foreground",
  "bg-pastel-pink text-pastel-pink-foreground",
];

const ALL = "__ALL__";

/** Monday–Sunday of the week containing `d`. */
const getWeekDaysMonSun = (d: Date) => {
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

const sameCalendarDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Seg–Sex → 1–5 (mesmo esquema que `day_of_week` nas aulas). */
const calendarToSchoolDow = (d: Date): number | null => {
  const day = d.getDay();
  if (day >= 1 && day <= 5) return day;
  return null;
};

const Horarios = () => {
  const native = isMobileAppExperience();
  const { user } = useAuth();
  const { isParent, classroomIds: parentClassroomIds, loading: parentLoading } = useParentChildren();
  const { isTeacher, classroomIds: teacherClassroomIds, loading: teacherLoading } = useTeacherClassrooms();
  const { canWrite: isAdmin } = useModuleAccess("horario");
  const {
    isStudent,
    classroomId: studentClassroomId,
    subjectIds: studentSubjectIds,
    teacherIds: studentTeacherIds,
    shift: studentShift,
    loading: studentLoading,
  } = useStudentSelf();
  const { selectedYearId, schoolId: aySchoolId } = useAcademicYear();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const academicYearId = selectedYearId;

  const [classrooms, setClassrooms] = useState<Option[]>([]);
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [teachers, setTeachers] = useState<Option[]>([]);
  const [timeSlots, setTimeSlots] = useState<TimeSlotRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [extracurriculars, setExtracurriculars] = useState<ExtraActivitySchedule[]>([]);

  const [classroomFilter, setClassroomFilter] = useState<string>("");
  const [subjectFilter, setSubjectFilter] = useState<string>(ALL);
  const [teacherFilter, setTeacherFilter] = useState<string>(ALL);
  const [shiftView, setShiftView] = useState<"MORNING" | "AFTERNOON" | "EVENING">("MORNING");
  const [scheduleView, setScheduleView] = useState<"aulas" | "extracurriculares">("aulas");

  const [nativeSelectedDate, setNativeSelectedDate] = useState(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  });

  const [openForm, setOpenForm] = useState(false);
  const [openSlots, setOpenSlots] = useState(false);
  const [openGenerate, setOpenGenerate] = useState(false);
  const [editing, setEditing] = useState<ScheduleRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { t, i18n } = useTranslation("pages", { keyPrefix: "horarios" });

  const nativeMonthHeading = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric" }).format(nativeSelectedDate),
    [nativeSelectedDate, i18n.language],
  );

  const formatWeekdayShort = useCallback(
    (d: Date) => new Intl.DateTimeFormat(i18n.language, { weekday: "short" }).format(d),
    [i18n.language],
  );

  const shiftNameOf = useCallback(
    (k: keyof typeof SHIFT_SHAPE) =>
      k === "MORNING" ? t("shift_morning") : k === "AFTERNOON" ? t("shift_afternoon") : t("shift_evening"),
    [t],
  );

  // Bootstrap school id (escola efectiva: inclui modo suporte SUPER_ADMIN)
  useEffect(() => {
    if (!user?.id) return;
    void (async () => {
      if (aySchoolId) {
        setSchoolId(aySchoolId);
        await supabase.rpc("seed_default_time_slots", { _school_id: aySchoolId });
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id")
        .eq("id", user.id)
        .maybeSingle();
      const sid = effectiveSchoolIdFromProfile(data);
      setSchoolId(sid);
      if (sid) {
        await supabase.rpc("seed_default_time_slots", { _school_id: sid });
      }
    })();
  }, [user?.id, aySchoolId]);

  const horariosScope = useMemo(
    (): HorariosFetchScope => ({
      isParent,
      parentClassroomIds,
      isTeacher,
      teacherClassroomIds,
      teacherProfileId: isTeacher ? user?.id ?? null : null,
      isStudent,
      studentClassroomId,
      studentSubjectIds,
      studentTeacherIds,
    }),
    [
      isParent,
      parentClassroomIds,
      isTeacher,
      teacherClassroomIds,
      user?.id,
      isStudent,
      studentClassroomId,
      studentSubjectIds,
      studentTeacherIds,
    ],
  );

  const {
    data: horariosDataset,
    isPending: horariosPending,
    refetch: refetchHorarios,
  } = useHorariosDatasetQuery({
    schoolId,
    academicYearId,
    scope: horariosScope,
    parentLoading,
    teacherLoading,
    studentLoading,
  });

  useEffect(() => {
    const d = horariosDataset;
    if (!d) return;
    const classroomList = d.classrooms as Option[];
    setClassrooms(classroomList);
    setClassroomFilter((prev) => {
      if (isTeacher) return "";
      if (prev && classroomList.some((c) => c.id === prev)) return prev;
      return classroomList[0]?.id ?? "";
    });
    setSubjects(d.subjects as Option[]);
    setTeachers(d.teachers as Option[]);
    setTimeSlots(d.timeSlots);
    setSchedules(d.schedules);
    setExtracurriculars(d.extracurriculars ?? []);
  }, [horariosDataset, isTeacher]);

  const loading =
    !schoolId ||
    parentLoading ||
    (isTeacher && teacherLoading) ||
    (isStudent && studentLoading) ||
    (!!schoolId && horariosPending);

  // O professor vê só as próprias aulas, em todas as turmas.
  useEffect(() => {
    if (!isTeacher || !user) return;
    setTeacherFilter(user.id);
    setSubjectFilter(ALL);
    setClassroomFilter("");
  }, [isTeacher, user?.id]);

  // For students, lock the shift to the dominant shift of their classroom.
  useEffect(() => {
    if (!isStudent) return;
    if (studentShift) setShiftView(studentShift);
  }, [isStudent, studentShift]);

  // Sync turno filter with the selected classroom's period (Manhã/Tarde/Noite).
  useEffect(() => {
    if (isStudent || isTeacher) return;
    const cls = classrooms.find((c) => c.id === classroomFilter);
    const shift = periodLabelToShift(cls?.period ?? null);
    if (shift) setShiftView(shift);
  }, [classroomFilter, classrooms, isStudent, isTeacher]);

  const knownRooms = useMemo(() => {
    const set = new Set<string>();
    for (const s of schedules) {
      const name = s.room?.trim();
      if (name) set.add(name);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "pt"));
  }, [schedules]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t.name])), [teachers]);
  const classroomMap = useMemo(() => new Map(classrooms.map((c) => [c.id, c.name])), [classrooms]);

  const subjectColor = useMemo(() => {
    const map = new Map<string, string>();
    subjects.forEach((s, i) => map.set(s.id, PASTEL_PALETTE[i % PASTEL_PALETTE.length]));
    return map;
  }, [subjects]);

  const filteredSchedules = useMemo(() => {
    if (isTeacher) return schedulesForTeacherProfile(schedules, user?.id);
    return schedules.filter((s) => {
      if (!classroomFilter) return false;
      if (s.classroom_id !== classroomFilter) return false;
      if (subjectFilter !== ALL && s.subject_id !== subjectFilter) return false;
      if (teacherFilter !== ALL && s.teacher_id !== teacherFilter) return false;
      return true;
    });
  }, [schedules, classroomFilter, subjectFilter, teacherFilter, isTeacher, user?.id]);

  const classroomLockedShift = useMemo((): "MORNING" | "AFTERNOON" | "EVENING" | null => {
    if (isTeacher) return null;
    if (isStudent && studentShift) return studentShift;
    const cls = classrooms.find((c) => c.id === classroomFilter);
    return periodLabelToShift(cls?.period ?? null);
  }, [isTeacher, isStudent, studentShift, classroomFilter, classrooms]);

  const derivedShiftForClassroom = useMemo((): "MORNING" | "AFTERNOON" | "EVENING" => {
    if (classroomLockedShift) return classroomLockedShift;
    const source = isTeacher
      ? filteredSchedules
      : classroomFilter
        ? schedules.filter((s) => s.classroom_id === classroomFilter)
        : [];
    if (source.length === 0) return "MORNING";
    const counts: Record<string, number> = {};
    source
      .filter((s) => s.shift)
      .forEach((s) => {
        counts[s.shift!] = (counts[s.shift!] ?? 0) + 1;
      });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return (top as "MORNING" | "AFTERNOON" | "EVENING") ?? "MORNING";
  }, [classroomLockedShift, classroomFilter, schedules, isTeacher, filteredSchedules]);

  useEffect(() => {
    if (!isTeacher) return;
    setShiftView(derivedShiftForClassroom);
  }, [isTeacher, derivedShiftForClassroom]);

  /** Turma com período definido → só esse turno; senão o filtro manual / vista nativa. */
  const effectiveShift = classroomLockedShift ?? (native ? derivedShiftForClassroom : shiftView);

  const slotsForShift = useMemo(() => {
    const shiftOrder = { MORNING: 0, AFTERNOON: 1, EVENING: 2 } as const;
    if (isTeacher) {
      const teacherShifts = new Set(
        filteredSchedules.map((row) => row.shift).filter((shift): shift is keyof typeof shiftOrder => !!shift),
      );
      const source =
        teacherShifts.size > 0
          ? timeSlots.filter((slot) => teacherShifts.has(slot.shift))
          : timeSlots.filter((slot) => slot.shift === effectiveShift);
      return source.sort((a, b) => shiftOrder[a.shift] - shiftOrder[b.shift] || a.position - b.position);
    }
    return timeSlots.filter((s) => s.shift === effectiveShift).sort((a, b) => a.position - b.position);
  }, [timeSlots, effectiveShift, isTeacher, filteredSchedules]);

  const nativeWeekDays = useMemo(() => getWeekDaysMonSun(nativeSelectedDate), [nativeSelectedDate]);
  const [nativeFiltersOpen, setNativeFiltersOpen] = useState(false);

  const pickNativeDay = useCallback((day: Date) => {
    const normalized = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    normalized.setHours(0, 0, 0, 0);
    setNativeSelectedDate(normalized);
  }, []);

  const shiftNativeWeek = useCallback((deltaWeeks: number) => {
    setNativeSelectedDate((prev) => {
      const base = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate());
      base.setDate(base.getDate() + deltaWeeks * 7);
      base.setHours(0, 0, 0, 0);
      return base;
    });
  }, []);

  const goNativeToday = useCallback(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    setNativeSelectedDate(t);
  }, []);

  type NativeTimelineRow =
    | { kind: "lesson"; schedule: ScheduleRow }
    | { kind: "break"; slot: TimeSlotRow }
    | { kind: "extra"; activity: ExtraActivitySchedule };

  /** Datas Seg–Dom da semana usada na grelha web (semana actual). */
  const webWeekDays = useMemo(() => getWeekDaysMonSun(new Date()), []);

  const extrasForDate = useCallback(
    (date: Date) => extracurriculars.filter((a) => extraActivityOccursOn(a, date)),
    [extracurriculars],
  );

  const nativeMarkedDays = useMemo(() => {
    const marked = new Set<string>();
    for (const day of nativeWeekDays) {
      const iso = fmtNativeIso(day);
      if (scheduleView === "extracurriculares") {
        if (extrasForDate(day).length > 0) marked.add(iso);
        continue;
      }
      const dow = calendarToSchoolDow(day);
      if (dow === null) continue;
      if (filteredSchedules.some((row) => row.day_of_week === dow && (isTeacher || !row.shift || row.shift === effectiveShift))) {
        marked.add(iso);
      }
    }
    return marked;
  }, [nativeWeekDays, scheduleView, extrasForDate, filteredSchedules, effectiveShift, isTeacher]);

  const nativeTimeline = useMemo((): NativeTimelineRow[] => {
    if (scheduleView === "extracurriculares") {
      return extrasForDate(nativeSelectedDate)
        .map((activity) => ({ kind: "extra" as const, activity }))
        .sort((a, b) => (a.activity.start_time ?? "00:00").localeCompare(b.activity.start_time ?? "00:00"));
    }
    const dow = calendarToSchoolDow(nativeSelectedDate);
    const lessons: NativeTimelineRow[] =
      dow === null
        ? []
        : filteredSchedules
            .filter((row) => {
              if (row.day_of_week !== dow) return false;
              if (!native || isTeacher) return true;
              return !row.shift || row.shift === effectiveShift;
            })
            .sort((a, b) => a.start_time.localeCompare(b.start_time))
            .map((schedule) => ({ kind: "lesson" as const, schedule }));
    const breaks: NativeTimelineRow[] =
      dow === null
        ? []
        : slotsForShift.filter((slot) => slot.is_break).map((slot) => ({ kind: "break" as const, slot }));
    return [...lessons, ...breaks].sort((a, b) => {
      const ta = a.kind === "lesson" ? a.schedule.start_time : a.slot.start_time;
      const tb = b.kind === "lesson" ? b.schedule.start_time : b.slot.start_time;
      return ta.localeCompare(tb);
    });
  }, [
    scheduleView,
    nativeSelectedDate,
    filteredSchedules,
    slotsForShift,
    native,
    effectiveShift,
    extrasForDate,
    isTeacher,
  ]);

  const extrasThisWeek = useMemo(() => {
    const days = native ? nativeWeekDays : webWeekDays;
    return extracurriculars.filter((a) => days.some((d) => extraActivityOccursOn(a, d)));
  }, [extracurriculars, native, nativeWeekDays, webWeekDays]);

  // Detect cross-classroom conflicts (teacher or room) within filtered set
  const conflicts = useMemo(() => {
    const ids = new Set<string>();
    const source = isTeacher ? filteredSchedules : schedules;
    for (let i = 0; i < source.length; i++) {
      for (let j = i + 1; j < source.length; j++) {
        const a = source[i], b = source[j];
        if (a.day_of_week !== b.day_of_week) continue;
        if (!(a.start_time < b.end_time && a.end_time > b.start_time)) continue;
        const sameTeacher = a.teacher_id && a.teacher_id === b.teacher_id;
        const sameRoom = a.room && b.room && a.room === b.room;
        const sameClassroom = a.classroom_id === b.classroom_id;
        if (sameTeacher || sameRoom || sameClassroom) {
          ids.add(a.id); ids.add(b.id);
        }
      }
    }
    return ids;
  }, [schedules, filteredSchedules, isTeacher]);

  const handleEdit = (s: ScheduleRow) => {
    setEditing({
      id: s.id,
      classroom_id: s.classroom_id,
      subject_id: s.subject_id,
      teacher_id: s.teacher_id,
      day_of_week: s.day_of_week,
      start_time: s.start_time,
      end_time: s.end_time,
      room: s.room,
      shift: s.shift,
      notes: s.notes,
    });
    setOpenForm(true);
  };

  const handleNew = () => {
    setEditing({
      classroom_id: classroomFilter || null,
      subject_id: subjectFilter !== ALL ? subjectFilter : null,
      teacher_id: teacherFilter !== ALL ? teacherFilter : null,
      day_of_week: 1,
      start_time: "08:00",
      end_time: "09:00",
      room: "",
      shift: effectiveShift,
      notes: "",
    });
    setOpenForm(true);
  };

  const handleNewAt = (day: number, slot: TimeSlotRow) => {
    setEditing({
      classroom_id: classroomFilter || null,
      subject_id: subjectFilter !== ALL ? subjectFilter : null,
      teacher_id: teacherFilter !== ALL ? teacherFilter : null,
      day_of_week: day,
      start_time: slot.start_time,
      end_time: slot.end_time,
      room: "",
      shift: effectiveShift,
      notes: "",
    });
    setOpenForm(true);
  };

  const handleDropMove = async (scheduleId: string, day: number, slot: TimeSlotRow) => {
    const current = schedules.find((s) => s.id === scheduleId);
    if (!current) return;
    if (slot.shift && slot.shift !== effectiveShift) {
      toast({
        title: t("toast_shift_locked_title"),
        description: t("toast_shift_locked_desc", { shift: shiftNameOf(effectiveShift) }),
        variant: "destructive",
      });
      return;
    }
    if (
      current.day_of_week === day &&
      current.start_time === slot.start_time &&
      current.end_time === slot.end_time &&
      current.shift === effectiveShift
    ) {
      return;
    }
    // Optimistic update
    setSchedules((prev) =>
      prev.map((s) =>
        s.id === scheduleId
          ? { ...s, day_of_week: day, start_time: slot.start_time, end_time: slot.end_time, shift: effectiveShift }
          : s,
      ),
    );
    const { error } = await supabase
      .from("schedules")
      .update({
        day_of_week: day,
        start_time: slot.start_time,
        end_time: slot.end_time,
        shift: effectiveShift,
        ...(academicYearId ? { academic_year_id: academicYearId } : {}),
      })
      .eq("id", scheduleId);
    if (error) {
      toast({ title: t("toast_move_error"), description: error.message, variant: "destructive" });
      void refetchHorarios();
      return;
    }
    toast({ title: t("toast_moved") });
    void refetchHorarios();
  };

  const confirmDelete = async () => {
    if (!deletingId) return;
    const { error } = await supabase.from("schedules").delete().eq("id", deletingId);
    setDeletingId(null);
    if (error) {
      toast({ title: t("toast_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_removed") });
    void refetchHorarios();
  };

  const ShiftIcon = SHIFT_SHAPE[effectiveShift].icon;

  const nativeReadOnly = isParent || isStudent || !isAdmin;

  if (parentLoading) return <PageLoadingSkeleton />;

  const showTurmaPickerNative = !isParent && !isStudent && !isTeacher && classrooms.length > 0;

  return (
    <>
      <>
        {native ? (
          <div className="relative flex flex-col gap-5 pb-28">
            <NativePageHeader
              title={t("header_title")}
              subtitle={isTeacher ? t("subtitle_teacher") : t("subtitle_native")}
              action={
                scheduleView === "aulas" && isAdmin && !isParent && !isStudent ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 shrink-0 rounded-full shadow-card"
                    aria-label={t("school_blocks_aria")}
                    onClick={() => setOpenSlots(true)}
                  >
                    <Settings2 className="h-4 w-4" />
                  </Button>
                ) : null
              }
            />

            <NativeWeekStrip
              locale={i18n.language}
              selectedDay={nativeSelectedDate}
              onSelectDay={pickNativeDay}
              markedIso={nativeMarkedDays}
              todayLabel={t("today")}
              prevAria={t("prev_week")}
              nextAria={t("next_week")}
            />

            {scheduleView === "aulas" && showTurmaPickerNative ? (
              <Select value={classroomFilter} onValueChange={setClassroomFilter}>
                <SelectTrigger className="h-12 w-full rounded-full bg-card shadow-card">
                  <SelectValue placeholder={t("class_placeholder")} />
                </SelectTrigger>
                <SelectContent>
                  {classrooms.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <div
              role="tablist"
              aria-label={t("header_title")}
              className="grid h-11 w-full grid-cols-2 rounded-full bg-muted p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={scheduleView === "aulas"}
                className={cn(
                  "rounded-full text-xs font-medium transition-colors sm:text-sm",
                  scheduleView === "aulas"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
                onClick={() => setScheduleView("aulas")}
              >
                {t("tab_lessons")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scheduleView === "extracurriculares"}
                className={cn(
                  "rounded-full text-xs font-medium transition-colors sm:text-sm",
                  scheduleView === "extracurriculares"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
                onClick={() => setScheduleView("extracurriculares")}
              >
                {t("tab_extras")}
              </button>
            </div>

            {scheduleView === "aulas" && !isTeacher ? (
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const Meta = SHIFT_SHAPE[effectiveShift];
                  const Icon = Meta.icon;
                  return (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold shadow-card ring-2 ring-primary/10",
                        Meta.classes,
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      {shiftNameOf(effectiveShift)}
                    </span>
                  );
                })()}
              </div>
            ) : null}

            {scheduleView === "aulas" && !isParent && isAdmin && !isStudent && (
              <>
                <NativeFiltersToggle
                  open={nativeFiltersOpen}
                  onToggle={() => setNativeFiltersOpen((open) => !open)}
                  closedLabel={t("filters_btn")}
                  openLabel={t("filters_hide")}
                  count={[subjectFilter !== ALL, teacherFilter !== ALL].filter(Boolean).length}
                />
                {nativeFiltersOpen && (
                  <div className="grid grid-cols-1 gap-3 rounded-2xl bg-card p-3 shadow-card">
                    <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                      <SelectTrigger className="h-11 rounded-full">
                        <SelectValue placeholder={t("subject_placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL}>{t("all_subjects")}</SelectItem>
                        {subjects.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={teacherFilter} onValueChange={setTeacherFilter}>
                      <SelectTrigger className="h-11 rounded-full">
                        <SelectValue placeholder={t("teacher_placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL}>{t("all_teachers")}</SelectItem>
                        {teachers.map((tm) => (
                          <SelectItem key={tm.id} value={tm.id}>
                            {tm.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </>
            )}

            {scheduleView === "aulas" && !isParent && conflicts.size > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{t("conflicts_banner_native", { count: conflicts.size })}</span>
              </div>
            )}

            <NativeDayHeading locale={i18n.language} day={nativeSelectedDate} />

            <div className="space-y-0 pt-2" key={`native-view-${scheduleView}`}>
              {loading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
                </div>
              ) : scheduleView === "extracurriculares" && nativeTimeline.length === 0 ? (
                <div className="rounded-2xl bg-card px-4 py-10 text-center text-sm text-muted-foreground shadow-card">
                  {t("empty_extras_day")}
                </div>
              ) : scheduleView === "aulas" && slotsForShift.length === 0 && nativeTimeline.length === 0 ? (
                <div className="rounded-2xl bg-card px-4 py-12 text-center text-sm text-muted-foreground shadow-card">
                  {t("no_slots")}
                  {isAdmin && !isStudent ? (
                    <Button variant="link" className="block w-full" onClick={() => setOpenSlots(true)}>
                      {t("configure_now")}
                    </Button>
                  ) : null}
                </div>
              ) : scheduleView === "aulas" &&
                calendarToSchoolDow(nativeSelectedDate) === null &&
                nativeTimeline.length === 0 ? (
                <div className="rounded-2xl bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground">
                  {t("weekend_hint")}
                </div>
              ) : nativeTimeline.length === 0 ? (
                <div className="rounded-2xl bg-card px-4 py-10 text-center text-sm text-muted-foreground shadow-card">
                  {isTeacher ? t("empty_timeline_teacher") : t("empty_timeline", { shift: shiftNameOf(effectiveShift) })}
                </div>
              ) : (
                nativeTimeline.map((row) => {
                  if (row.kind === "extra") {
                    const a = row.activity;
                    return (
                      <div key={`extra-${a.id}`} className="flex gap-3">
                        <div className="w-11 shrink-0 pt-2 text-right">
                          <span className="text-[11px] font-semibold tabular-nums text-sky-700">
                            {a.start_time ?? "—"}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1 pb-5">
                          <div className="rounded-xl border border-dashed border-sky-400/60 bg-sky-50 p-4 shadow-card dark:bg-sky-950/40">
                            <div className="mb-1 flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-600/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
                                <Music2 className="h-3 w-3" />
                                {t("extra_badge")}
                              </span>
                            </div>
                            <h3 className="text-base font-semibold leading-tight text-sky-950 dark:text-sky-50">{a.name}</h3>
                            <p className="mt-1 text-xs text-sky-800/80 dark:text-sky-200/80">
                              {[a.start_time && a.end_time ? `${a.start_time} – ${a.end_time}` : null, a.location, a.responsible]
                                .filter(Boolean)
                                .join(" · ") || t("extra_all_day")}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  if (row.kind === "break") {
                    const slot = row.slot;
                    return (
                      <div key={`break-${slot.id}`} className="flex gap-3">
                        <div className="w-11 shrink-0 pt-2 text-right">
                          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">{slot.start_time}</span>
                        </div>
                        <div className="min-w-0 flex-1 pb-5">
                          <div className="rounded-xl border border-border/70 bg-card p-4 shadow-card">
                            <div className="flex items-center gap-3">
                              <div className="rounded-full bg-muted p-2">
                                <Moon className="h-4 w-4 text-muted-foreground" aria-hidden />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground">{slot.label ?? t("break_default")}</p>
                                <p className="text-xs text-muted-foreground">
                                  {slot.start_time} – {slot.end_time}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  const s = row.schedule;
                  const subjectName = s.subject_id ? subjectMap.get(s.subject_id) ?? "—" : "—";
                  const teacherName = s.teacher_id ? teacherMap.get(s.teacher_id) ?? "—" : "—";
                  const colorClass = s.subject_id ? subjectColor.get(s.subject_id) ?? PASTEL_PALETTE[0] : PASTEL_PALETTE[0];
                  const conflict = conflicts.has(s.id);
                  return (
                    <div key={s.id} className="flex gap-3">
                      <div className="w-11 shrink-0 pt-2 text-right">
                        <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">{s.start_time}</span>
                      </div>
                      <div className="min-w-0 flex-1 pb-5">
                        <div
                          className={cn(
                            "rounded-xl p-4 shadow-card transition-transform active:scale-[0.99]",
                            colorClass,
                            conflict && "ring-2 ring-destructive ring-offset-2 ring-offset-background",
                          )}
                        >
                          <div className="mb-2 flex items-start justify-between gap-2">
                            {nativeReadOnly && s.subject_id ? (
                              <Link
                                to={`/disciplinas/${s.subject_id}`}
                                className="text-base font-semibold leading-tight text-inherit underline-offset-2 hover:underline"
                              >
                                {subjectName}
                              </Link>
                            ) : (
                              <h3 className="text-base font-semibold leading-tight text-inherit">{subjectName}</h3>
                            )}
                            {!nativeReadOnly && (
                              <div className="flex shrink-0 gap-1">
                                <button
                                  type="button"
                                  className="rounded-lg bg-background/35 p-1.5 hover:bg-background/55"
                                  aria-label={t("edit_aria")}
                                  onClick={() => handleEdit(s)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  className="rounded-lg bg-background/35 p-1.5 hover:bg-background/55"
                                  aria-label={t("remove_aria")}
                                  onClick={() => setDeletingId(s.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-90">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 shrink-0 opacity-80" />
                              {s.start_time} – {s.end_time}
                            </span>
                            {s.room ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-80" />
                                {s.room}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-2 inline-flex items-center gap-1 text-[11px] opacity-85">
                            <User className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {isTeacher ? classroomMap.get(s.classroom_id) ?? "—" : teacherName}
                            </span>
                          </p>
                          {conflict ? (
                            <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-destructive">
                              <AlertCircle className="h-3 w-3" /> {t("conflict_short")}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {scheduleView === "aulas" && isAdmin && !isParent && !isStudent ? (
              <NativeMobileFabPortal>
                <Button
                  type="button"
                  size="icon"
                  className={NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
                  aria-label={t("fab_new_lesson")}
                  onClick={handleNew}
                >
                  <Plus className="h-6 w-6" />
                </Button>
              </NativeMobileFabPortal>
            ) : null}
          </div>
        ) : (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("header_title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {isParent
                ? t("subtitle_parent")
                : isTeacher
                  ? t("subtitle_teacher")
                  : t("subtitle_admin")}
            </p>
          </div>
          {scheduleView === "aulas" && !isParent && !isStudent && isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpenGenerate(true)}>
              <Sparkles className="mr-2 h-4 w-4" /> {t("generate_from_curriculum")}
            </Button>
            <Button variant="outline" onClick={() => setOpenSlots(true)}>
              <Settings2 className="mr-2 h-4 w-4" /> {t("school_blocks")}
            </Button>
            <Button onClick={handleNew}>
              <Plus className="mr-2 h-4 w-4" /> {t("fab_new_lesson")}
            </Button>
          </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label={t("header_title")}
          className="inline-flex h-10 w-full flex-wrap items-center gap-1 rounded-xl bg-muted p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scheduleView === "aulas"}
            className={cn(
              "inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              scheduleView === "aulas"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setScheduleView("aulas")}
          >
            {t("tab_lessons")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scheduleView === "extracurriculares"}
            className={cn(
              "inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              scheduleView === "extracurriculares"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setScheduleView("extracurriculares")}
          >
            {t("tab_extras")}
          </button>
        </div>

        {scheduleView === "aulas" && !isParent && !isTeacher && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-3 shadow-card sm:flex-row sm:flex-wrap sm:items-end">
          {!isTeacher && (
          <div className="min-w-[12rem] flex-1">
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">{t("filter_class")}</label>
            <Select value={classroomFilter} onValueChange={setClassroomFilter} disabled={classrooms.length === 0 || isStudent}>
              <SelectTrigger className="h-10"><SelectValue placeholder={t("select_class_placeholder")} /></SelectTrigger>
              <SelectContent>
                {classrooms.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          )}
          <div className="w-full sm:w-40">
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">{t("filter_shift")}</label>
            <Select
              value={effectiveShift}
              onValueChange={(v) => setShiftView(v as typeof shiftView)}
              disabled={isStudent || !!classroomLockedShift}
            >
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="MORNING">{shiftNameOf("MORNING")}</SelectItem>
                <SelectItem value="AFTERNOON">{shiftNameOf("AFTERNOON")}</SelectItem>
                <SelectItem value="EVENING">{shiftNameOf("EVENING")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!isTeacher && !isStudent && (
            <>
              <div className="w-full sm:w-44">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">{t("filter_subject")}</label>
                <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t("all_subjects")}</SelectItem>
                    {subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full sm:w-44">
                <label className="mb-1 block text-xs font-semibold text-muted-foreground">{t("filter_teacher")}</label>
                <Select value={teacherFilter} onValueChange={setTeacherFilter}>
                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t("all_teachers")}</SelectItem>
                    {teachers.map((tm) => <SelectItem key={tm.id} value={tm.id}>{tm.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </div>
        )}

        {scheduleView === "aulas" && !isParent && conflicts.size > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            <span>{t("conflicts_banner_web", { count: conflicts.size })}</span>
          </div>
        )}

        {scheduleView === "aulas" ? (
        <div key="view-aulas" className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-bold text-foreground">{t("weekly_heading")}</h2>
              {!isTeacher && (
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold", SHIFT_SHAPE[effectiveShift].classes)}>
                <ShiftIcon className="h-3.5 w-3.5" />
                {shiftNameOf(effectiveShift)}
              </span>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {t("lessons_and_blocks", {
                lessons: filteredSchedules.length,
                blocks: slotsForShift.filter((s) => !s.is_break).length,
              })}
            </span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : slotsForShift.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-muted-foreground">
              {t("no_slots")}
              <Button variant="link" onClick={() => setOpenSlots(true)}>{t("configure_now")}</Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[900px] p-4">
                <div className="grid gap-2" style={{ gridTemplateColumns: "120px repeat(5, minmax(0, 1fr))" }}>
                  <div />
                  {DOW_GRID.map((dow) => (
                    <div key={dow} className="rounded-xl bg-muted px-3 py-2 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t(`dow.${dow}`)}
                    </div>
                  ))}

                  {slotsForShift.map((slot) => (
                    <SlotRow
                      key={slot.id}
                      slot={slot}
                      schedules={filteredSchedules}
                      subjectMap={subjectMap}
                      teacherMap={teacherMap}
                      classroomMap={classroomMap}
                      subjectColor={subjectColor}
                      conflicts={conflicts}
                      onEdit={handleEdit}
                      onDelete={(id) => setDeletingId(id)}
                      onCreate={handleNewAt}
                      onDropMove={handleDropMove}
                      readOnly={isParent || isStudent || !isAdmin}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
        ) : (
        <div key="view-extras" className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
            <h2 className="text-base font-bold text-foreground">{t("extras_weekly_heading")}</h2>
            <span className="text-xs text-muted-foreground">
              {t("extras_count", { count: extrasThisWeek.length })}
            </span>
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <ExtrasWeekBoard weekDates={webWeekDays} extracurriculars={extracurriculars} />
          )}
        </div>
        )}
      </div>
        )}

      <ScheduleFormDialog
        open={openForm}
        onOpenChange={(o) => { setOpenForm(o); if (!o) setEditing(null); }}
        schoolId={schoolId}
        academicYearId={academicYearId}
        classrooms={classrooms}
        subjects={subjects}
        teachers={teachers}
        timeSlots={timeSlots}
        knownRooms={knownRooms}
        initial={editing}
        onSaved={refetchHorarios}
      />

      <Dialog open={openGenerate} onOpenChange={setOpenGenerate}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("generate_from_curriculum")}</DialogTitle>
          </DialogHeader>
          <GenerateTimetablePanel
            schoolId={schoolId}
            classrooms={classrooms}
            initialClassroomId={classroomFilter}
            onGenerated={() => {
              void refetchHorarios();
              setOpenGenerate(false);
            }}
          />
        </DialogContent>
      </Dialog>

      <TimeSlotsDialog
        open={openSlots}
        onOpenChange={setOpenSlots}
        schoolId={schoolId}
        onSaved={refetchHorarios}
        fullScreen={native && isAdmin}
      />

      <AlertDialog open={!!deletingId} onOpenChange={(o) => !o && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete_lesson_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("delete_lesson_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("btn_cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>{t("delete_lesson_action")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>
    </>
  );
};

const ExtrasWeekBoard = ({
  weekDates,
  extracurriculars,
}: {
  weekDates: Date[];
  extracurriculars: ExtraActivitySchedule[];
}) => {
  const { t } = useTranslation("pages", { keyPrefix: "horarios" });
  const dayColumns = weekDates.map((date, index) => {
    const items = (extracurriculars ?? [])
      .filter((a) => extraActivityOccursOn(a, date))
      .sort((a, b) => (a.start_time ?? "99:99").localeCompare(b.start_time ?? "99:99"));
    return { date, index, items, jsDow: date.getDay() };
  });
  const anyExtras = dayColumns.some((d) => d.items.length > 0);

  if (!anyExtras) {
    return (
      <div className="px-6 py-16 text-center text-sm text-muted-foreground">{t("empty_extras_week")}</div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[980px] p-4">
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
          {dayColumns.map(({ date, index, items, jsDow }) => (
            <div key={index} className="flex min-h-[140px] flex-col gap-2">
              <div className="rounded-xl bg-muted px-2 py-2 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <div>{t(`dow.${jsDow}`)}</div>
                <div className="mt-0.5 text-[10px] font-medium normal-case tabular-nums opacity-80">
                  {String(date.getDate()).padStart(2, "0")}/{String(date.getMonth() + 1).padStart(2, "0")}
                </div>
              </div>
              {items.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border bg-muted/10 px-2 py-4 text-center text-[11px] text-muted-foreground/70">
                  —
                </div>
              ) : (
                items.map((a) => <ExtraActivityCell key={`${index}-${a.id}`} activity={a} />)
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/** Grelha de aulas por bloco horário (sem extracurriculares — esses vão na aba Extracurriculares). */
const SlotRow = ({
  slot,
  schedules,
  subjectMap,
  teacherMap,
  classroomMap,
  subjectColor,
  conflicts,
  onEdit,
  onDelete,
  onCreate,
  onDropMove,
  readOnly,
}: {
  slot: TimeSlotRow;
  schedules: ScheduleRow[];
  subjectMap: Map<string, string>;
  teacherMap: Map<string, string>;
  classroomMap: Map<string, string>;
  subjectColor: Map<string, string>;
  conflicts: Set<string>;
  onEdit: (s: ScheduleRow) => void;
  onDelete: (id: string) => void;
  onCreate: (day: number, slot: TimeSlotRow) => void;
  onDropMove: (scheduleId: string, day: number, slot: TimeSlotRow) => void;
  readOnly?: boolean;
}) => {
  const { t } = useTranslation("pages", { keyPrefix: "horarios" });
  const [dragOver, setDragOver] = useState<number | null>(null);
  const lessonRows = schedules ?? [];

  const handleDragOver = (e: ReactDragEvent<HTMLElement>, day: number) => {
    if (e.dataTransfer.types.includes("application/x-schedule-id")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDragOver(day);
    }
  };
  const handleDrop = (e: ReactDragEvent<HTMLElement>, day: number) => {
    const id = e.dataTransfer.getData("application/x-schedule-id");
    setDragOver(null);
    if (id) onDropMove(id, day, slot);
  };

  const cellsByDay = (day: number) =>
    lessonRows.filter(
      (s) => s.day_of_week === day && s.start_time < slot.end_time && s.end_time > slot.start_time,
    );

  if (slot.is_break) {
    return (
      <>
        <div className="flex flex-col items-end justify-center pr-2 text-xs">
          <span className="font-semibold text-muted-foreground">{slot.start_time}</span>
          <span className="text-muted-foreground">{slot.end_time}</span>
        </div>
        <div className="col-span-5 flex items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 py-2 text-xs font-medium text-muted-foreground">
          {slot.label ?? t("break_default")}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col items-end justify-center pr-2 text-xs">
        <span className="font-semibold text-foreground">{slot.start_time}</span>
        <span className="text-muted-foreground">{slot.end_time}</span>
      </div>
      {DOW_GRID.map((dow) => {
        const cells = cellsByDay(dow);
        const isOver = dragOver === dow;
        if (cells.length === 0) {
          if (readOnly) {
            return (
              <div
                key={dow}
                className="flex min-h-[100px] items-center justify-center rounded-xl border border-dashed border-border bg-muted/10 text-xs text-muted-foreground/60"
              />
            );
          }
          return (
            <button
              key={dow}
              type="button"
              onClick={() => onCreate(dow, slot)}
              onDragOver={(e) => handleDragOver(e, dow)}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => handleDrop(e, dow)}
              className={cn(
                "group flex min-h-[100px] items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary",
                isOver && "border-primary bg-primary/10 text-primary",
              )}
              aria-label={t("add_lesson_aria")}
            >
              <Plus className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          );
        }
        return (
          <div
            key={dow}
            onDragOver={readOnly ? undefined : (e) => handleDragOver(e, dow)}
            onDragLeave={readOnly ? undefined : () => setDragOver(null)}
            onDrop={readOnly ? undefined : (e) => handleDrop(e, dow)}
            className={cn(
              "flex min-h-[100px] flex-col gap-1 rounded-xl transition-colors",
              !readOnly && isOver && "bg-primary/10 ring-2 ring-primary/40",
            )}
          >
            {cells.map((s) => (
              <ScheduleCell
                key={s.id}
                schedule={s}
                subjectId={s.subject_id}
                subjectName={s.subject_id ? subjectMap.get(s.subject_id) ?? "—" : "—"}
                teacherName={s.teacher_id ? teacherMap.get(s.teacher_id) ?? "—" : "—"}
                classroomName={classroomMap.get(s.classroom_id) ?? "—"}
                colorClass={s.subject_id ? subjectColor.get(s.subject_id) ?? PASTEL_PALETTE[0] : PASTEL_PALETTE[0]}
                hasConflict={conflicts.has(s.id)}
                onEdit={() => onEdit(s)}
                onDelete={() => onDelete(s.id)}
                readOnly={readOnly}
              />
            ))}
          </div>
        );
      })}
    </>
  );
};

const ExtraActivityCell = ({ activity }: { activity: ExtraActivitySchedule }) => {
  const { t } = useTranslation("pages", { keyPrefix: "horarios" });
  return (
    <div className="flex flex-1 flex-col justify-between rounded-xl border border-dashed border-sky-400/70 bg-sky-50 p-3 text-left dark:bg-sky-950/40">
      <div className="min-w-0">
        <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-sky-600/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
          <Music2 className="h-2.5 w-2.5" />
          {t("extra_badge")}
        </span>
        <p className="truncate text-sm font-bold leading-tight text-sky-950 dark:text-sky-50">{activity.name}</p>
        <p className="truncate text-[11px] text-sky-800/80 dark:text-sky-200/80">
          {activity.start_time && activity.end_time
            ? `${activity.start_time}–${activity.end_time}`
            : t("extra_all_day")}
          {activity.location ? ` · ${activity.location}` : ""}
        </p>
      </div>
    </div>
  );
};

const ScheduleCell = ({
  schedule,
  subjectId,
  subjectName,
  teacherName,
  classroomName,
  colorClass,
  hasConflict,
  onEdit,
  onDelete,
  readOnly,
}: {
  schedule: ScheduleRow;
  subjectId: string | null;
  subjectName: string;
  teacherName: string;
  classroomName: string;
  colorClass: string;
  hasConflict: boolean;
  onEdit: () => void;
  onDelete: () => void;
  readOnly?: boolean;
}) => {
  const { t } = useTranslation("pages", { keyPrefix: "horarios" });
  return (
    <div
      draggable={!readOnly}
      onDragStart={readOnly ? undefined : (e) => {
        e.dataTransfer.setData("application/x-schedule-id", schedule.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "group relative flex flex-1 flex-col justify-between rounded-xl p-3 text-left",
        readOnly ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        colorClass,
        hasConflict && "ring-2 ring-destructive ring-offset-2 ring-offset-card",
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0">
          {readOnly && subjectId ? (
            <Link
              to={`/disciplinas/${subjectId}`}
              className="block truncate text-sm font-bold leading-tight underline-offset-2 hover:underline"
            >
              {subjectName}
            </Link>
          ) : (
            <p className="truncate text-sm font-bold leading-tight">{subjectName}</p>
          )}
          <p className="truncate text-[11px] opacity-80">{classroomName} · {schedule.start_time}–{schedule.end_time}</p>
        </div>
        {!readOnly && (
        <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button onClick={onEdit} className="rounded-md bg-background/40 p-1 hover:bg-background/70" aria-label={t("edit_aria")}>
            <Pencil className="h-3 w-3" />
          </button>
          <button onClick={onDelete} className="rounded-md bg-background/40 p-1 hover:bg-background/70" aria-label={t("remove_aria")}>
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
        )}
      </div>
      <div className="mt-1 flex flex-col gap-0.5 text-[11px] opacity-80">
        <span className="inline-flex items-center gap-1 truncate">
          <User className="h-3 w-3" /> {teacherName}
        </span>
        {schedule.room && (
          <span className="inline-flex items-center gap-1 truncate">
            <MapPin className="h-3 w-3" /> {schedule.room}
          </span>
        )}
      </div>
      {hasConflict && (
        <span className="absolute -top-2 -right-2 inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground">
          <AlertCircle className="h-2.5 w-2.5" /> {t("conflict_short")}
        </span>
      )}
    </div>
  );
};

export default Horarios;