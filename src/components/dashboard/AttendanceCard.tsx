import { useCallback, useEffect, useMemo, useState } from "react";
import type { TooltipProps } from "recharts";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip, LabelList } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { sortByName, cn } from "@/lib/utils";
import { useUserRole } from "@/hooks/useUserRole";
import { useTeacherClassrooms } from "@/hooks/useTeacherClassrooms";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "react-i18next";
import { attendanceRowsForDayStats } from "@/lib/attendanceLesson";

interface Classroom {
  id: string;
  name: string;
}

interface WeekBucket {
  week: string;
  present: number;
  absent: number;
}

/** Fallback se JSON não devolver array (12 meses Jan–Dez). */
const CHART_MONTHS_FALLBACK_PT = [
  "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
  "Jul", "Ago", "Set", "Out", "Nov", "Dez",
];

/** Índice 0–11 a partir da parte calendário YYYY-MM-DD (sem UTC). */
const calendarMonthIndexFromIso = (dateStr: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return month - 1;
};

/** Presentes vs ausentes alinhado com Presencas.tsx (status). */
const bucketAttendance = (status: string | null, notes: string | null): "present" | "absent" => {
  const s = (status ?? "").trim().toUpperCase();
  const n = (notes ?? "").toUpperCase();
  if (s === "ABSENT" || s === "DISCIPLINARY" || s === "JUSTIFIED") return "absent";
  if (s === "PRESENT" || s === "LATE") return "present";
  if (n.includes("ABSEN") || n.includes("FALT")) return "absent";
  return "present";
};

function attendanceFromTooltipPayload(payload: TooltipProps<number, string>["payload"]): {
  present: number;
  absent: number;
  monthLabel: string;
} | null {
  if (!payload?.length) return null;
  /** Em barras agrupadas o valor fiável está em `payload` da série (linha do gráfico), não só em `entry.value`. */
  const row = payload[0]?.payload as WeekBucket | undefined;
  if (!row) return null;
  const present = Number(row.present ?? 0);
  const absent = Number(row.absent ?? 0);
  return { present, absent, monthLabel: row.week ?? "" };
}

function AttendanceTooltip({ active, payload, label }: TooltipProps<number, string>) {
  const { t } = useTranslation("common");
  if (!active) return null;
  const stats = attendanceFromTooltipPayload(payload);
  if (!stats) return null;
  const { present, absent, monthLabel } = stats;
  const header = typeof label === "string" && label.trim() ? label : monthLabel;
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card px-3 py-2.5 shadow-card",
        "text-sm text-foreground",
      )}
    >
      <p className="mb-1.5 border-b border-border pb-1 text-xs font-bold uppercase tracking-wide text-foreground">
        {header}
      </p>
      <ul className="flex flex-col gap-1">
        <li className="flex items-center justify-between gap-6 font-semibold text-foreground">
          <span className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: "hsl(var(--pastel-yellow))" }}
            />
            <span style={{ color: "hsl(var(--pastel-yellow-foreground))" }}>{t("dashboard.attendance.present")}</span>
          </span>
          <span className="tabular-nums text-base font-bold text-foreground">{present}</span>
        </li>
        <li className="flex items-center justify-between gap-6 font-semibold text-foreground">
          <span className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: "hsl(var(--pastel-blue))" }}
            />
            <span style={{ color: "hsl(var(--pastel-blue-foreground))" }}>{t("dashboard.attendance.absent")}</span>
          </span>
          <span className="tabular-nums text-base font-bold text-foreground">{absent}</span>
        </li>
      </ul>
    </div>
  );
}

function barCountLabel(value: number | string): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.round(n));
}

const isUuidLike = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

/** Gráfico de frequência do painel — scoped por ano letivo (turmas / matrículas). */
export const AttendanceCard = () => {
  const { t, i18n } = useTranslation("common");
  const chartMonthsShort = useMemo(() => {
    const arr = t("dashboard.chart_months_short", { returnObjects: true });
    return Array.isArray(arr) && arr.length === 12 ? (arr as string[]) : CHART_MONTHS_FALLBACK_PT;
  }, [t, i18n.language]);

  const makeEmptyMonths = useCallback(
    (): WeekBucket[] => chartMonthsShort.map((week) => ({ week, present: 0, absent: 0 })),
    [chartMonthsShort],
  );

  const { selectedYearId, schoolId, loading: academicYearLoading } = useAcademicYear();
  const { role, loading: roleLoading } = useUserRole();
  /** Evita tratar como admin antes do perfil estar definido (cache/async). */
  const teacherMode = !roleLoading && role === "TEACHER";
  const { classroomIds: teacherClassroomIds, loading: teacherLoading } = useTeacherClassrooms();

  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [classroomId, setClassroomId] = useState<string>("ALL");
  const [data, setData] = useState<WeekBucket[]>(() =>
    CHART_MONTHS_FALLBACK_PT.map((week) => ({ week, present: 0, absent: 0 })),
  );

  // Ao mudar o ano letivo, limpar seleção de turma e o gráfico (evita dados do ano anterior).
  useEffect(() => {
    setData(makeEmptyMonths());
    setClassroomId(teacherMode ? "" : "ALL");
  }, [selectedYearId, teacherMode, makeEmptyMonths]);

  // Turmas no select: admin = todas do ano; professor = só turmas com horário ∩ ano letivo.
  useEffect(() => {
    if (roleLoading || academicYearLoading) return;

    if (!selectedYearId || !schoolId) {
      setClassrooms([]);
      return;
    }

    if (teacherMode) {
      if (teacherLoading) return;
      if (teacherClassroomIds.length === 0) {
        setClassrooms([]);
        setClassroomId("");
        return;
      }
      let cancelled = false;
      void supabase
        .from("classrooms")
        .select("id, name")
        .eq("school_id", schoolId)
        .eq("academic_year_id", selectedYearId)
        .in("id", teacherClassroomIds)
        .order("name", { ascending: true })
        .then(({ data: rows }) => {
          if (cancelled) return;
          const list = sortByName(rows ?? []);
          setClassrooms(list);
          setClassroomId(list[0]?.id ?? "");
        });
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    void supabase
      .from("classrooms")
      .select("id, name")
      .eq("school_id", schoolId)
      .eq("academic_year_id", selectedYearId)
      .order("name", { ascending: true })
      .then(({ data: rows }) => {
        if (cancelled) return;
        setClassrooms(rows ?? []);
        setClassroomId("ALL");
      });
    return () => {
      cancelled = true;
    };
  }, [
    roleLoading,
    academicYearLoading,
    teacherMode,
    selectedYearId,
    schoolId,
    teacherLoading,
    teacherClassroomIds.join(","),
  ]);

  useEffect(() => {
    setData((prev) => {
      const empty = makeEmptyMonths();
      if (prev.length !== 12) return empty;
      return prev.map((row, i) => ({ ...row, week: chartMonthsShort[i] ?? row.week }));
    });
  }, [chartMonthsShort, makeEmptyMonths]);

  const aggregateRows = useCallback(
    (rows: {
      date: string;
      status: string | null;
      notes: string | null;
      student_id?: string | null;
      schedule_id?: string | null;
    }[]) => {
      const months = makeEmptyMonths();
      const dayRows = attendanceRowsForDayStats(rows);
      const toDateKey = (raw: unknown): string => {
        if (typeof raw === "string") return raw.trim().slice(0, 10);
        if (raw instanceof Date) {
          const y = raw.getFullYear();
          const m = String(raw.getMonth() + 1).padStart(2, "0");
          const d = String(raw.getDate()).padStart(2, "0");
          return `${y}-${m}-${d}`;
        }
        return String(raw ?? "").trim().slice(0, 10);
      };
      for (const row of dayRows) {
        const monthIdx = calendarMonthIndexFromIso(toDateKey(row.date));
        if (monthIdx === null) continue;
        const side = bucketAttendance(row.status, row.notes);
        if (side === "absent") months[monthIdx].absent += 1;
        else months[monthIdx].present += 1;
      }
      return months;
    },
    [makeEmptyMonths],
  );

  /**
   * Presenças do ano = registos das turmas desse academic_year_id
   * (igual a Relatórios). Sem filtro por start_date/end_date — essas datas
   * cortavam frequência real da Jacimar 2025/2026 quando o end_date já tinha passado.
   * Paginação: PostgREST limita a 1000 linhas por pedido.
   */
  const fetchAttendanceForClassrooms = useCallback(
    async (classroomIds: string[]) => {
      const pageSize = 1000;
      const all: {
        date: string;
        status: string | null;
        notes: string | null;
        student_id: string | null;
        schedule_id: string | null;
      }[] = [];
      let from = 0;
      for (;;) {
        let q = supabase
          .from("attendance")
          .select("date, notes, status, classroom_id, student_id, schedule_id")
          .in("classroom_id", classroomIds)
          .order("date", { ascending: true })
          .range(from, from + pageSize - 1);
        if (schoolId) q = q.eq("school_id", schoolId);
        const { data: rows, error } = await q;
        if (error) throw error;
        const batch = (rows ?? []) as {
          date: string;
          status: string | null;
          notes: string | null;
          student_id: string | null;
          schedule_id: string | null;
        }[];
        all.push(...batch);
        if (batch.length < pageSize) break;
        from += pageSize;
      }
      return all;
    },
    [schoolId],
  );

  /** Fallback: presenças dos alunos matriculados no ano (classroom_id nulo ou desatualizado). */
  const fetchAttendanceForEnrolledStudents = useCallback(
    async (academicYearId: string) => {
      const { data: enrolls, error: enrErr } = await supabase
        .from("enrollments")
        .select("student_id")
        .eq("academic_year_id", academicYearId);
      if (enrErr) throw enrErr;
      const studentIds = [
        ...new Set((enrolls ?? []).map((e) => e.student_id).filter(Boolean) as string[]),
      ];
      if (studentIds.length === 0) return [];

      const pageSize = 1000;
      const chunkSize = 200;
      const all: {
        date: string;
        status: string | null;
        notes: string | null;
        student_id: string | null;
        schedule_id: string | null;
      }[] = [];
      for (let i = 0; i < studentIds.length; i += chunkSize) {
        const chunk = studentIds.slice(i, i + chunkSize);
        let from = 0;
        for (;;) {
          let q = supabase
            .from("attendance")
            .select("date, notes, status, classroom_id, student_id, schedule_id")
            .in("student_id", chunk)
            .order("date", { ascending: true })
            .range(from, from + pageSize - 1);
          if (schoolId) q = q.eq("school_id", schoolId);
          const { data: rows, error } = await q;
          if (error) throw error;
          const batch = (rows ?? []) as {
            date: string;
            status: string | null;
            notes: string | null;
            student_id: string | null;
            schedule_id: string | null;
          }[];
          all.push(...batch);
          if (batch.length < pageSize) break;
          from += pageSize;
        }
      }
      return all;
    },
    [schoolId],
  );

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (roleLoading || academicYearLoading) {
        setData(makeEmptyMonths());
        return;
      }
      if (!schoolId || !selectedYearId) {
        setData(makeEmptyMonths());
        return;
      }

      // Resolver sempre as turmas do ano seleccionado (fonte de verdade).
      let yearClassroomQuery = supabase
        .from("classrooms")
        .select("id")
        .eq("school_id", schoolId)
        .eq("academic_year_id", selectedYearId);
      if (teacherMode) {
        if (teacherLoading) {
          setData(makeEmptyMonths());
          return;
        }
        if (teacherClassroomIds.length === 0) {
          setData(makeEmptyMonths());
          return;
        }
        yearClassroomQuery = yearClassroomQuery.in("id", teacherClassroomIds);
      }

      const { data: yearClassrooms, error: classErr } = await yearClassroomQuery;
      if (cancelled) return;
      if (classErr) {
        console.error("AttendanceCard classrooms", classErr);
        setData(makeEmptyMonths());
        return;
      }

      const yearIds = (yearClassrooms ?? []).map((c) => c.id).filter(Boolean);

      // Professor: exige turma válida do ano. Admin: turma específica do ano, ou todas as do ano.
      let idsToQuery: string[] = [];
      if (teacherMode) {
        if (!classroomId || classroomId === "ALL" || !isUuidLike(classroomId) || !yearIds.includes(classroomId)) {
          setData(makeEmptyMonths());
          return;
        }
        idsToQuery = [classroomId];
      } else if (classroomId !== "ALL" && isUuidLike(classroomId) && yearIds.includes(classroomId)) {
        idsToQuery = [classroomId];
      } else {
        idsToQuery = yearIds;
      }

      try {
        let rows =
          idsToQuery.length > 0 ? await fetchAttendanceForClassrooms(idsToQuery) : [];

        // Se não há turmas no ano ou não há marcas por turma, tentar alunos matriculados.
        if (!teacherMode && rows.length === 0 && classroomId === "ALL") {
          rows = await fetchAttendanceForEnrolledStudents(selectedYearId);
        }

        if (cancelled) return;
        setData(aggregateRows(rows));
      } catch (err) {
        if (cancelled) return;
        console.error("AttendanceCard load", err);
        setData(makeEmptyMonths());
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    aggregateRows,
    academicYearLoading,
    classroomId,
    fetchAttendanceForClassrooms,
    fetchAttendanceForEnrolledStudents,
    makeEmptyMonths,
    roleLoading,
    schoolId,
    selectedYearId,
    teacherClassroomIds.join(","),
    teacherLoading,
    teacherMode,
  ]);

  const maxValue = Math.max(10, ...data.flatMap((d) => [d.present, d.absent]));
  const yMax = Math.ceil(maxValue / 5) * 5 || 10;
  const isEmpty = data.every((d) => d.present === 0 && d.absent === 0);

  const teacherSelectDisabled = teacherMode && (classrooms.length === 0 || !classroomId);

  const presentLabel = t("dashboard.attendance.present");
  const absentLabel = t("dashboard.attendance.absent");

  return (
    <div className="flex h-full flex-col gap-5 rounded-2xl bg-card p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-foreground">{t("dashboard.attendance.title")}</h3>
        <Select
          value={teacherMode ? classroomId || undefined : classroomId}
          onValueChange={setClassroomId}
          disabled={teacherSelectDisabled}
        >
          <SelectTrigger className="h-8 w-auto min-w-[140px] rounded-full border-border bg-background px-3 text-xs font-medium disabled:opacity-60">
            <SelectValue
              placeholder={teacherMode ? t("dashboard.attendance.placeholder_no_classes") : t("dashboard.attendance.placeholder_class")}
            />
          </SelectTrigger>
          <SelectContent>
            {!teacherMode && <SelectItem value="ALL">{t("dashboard.attendance.all_classes")}</SelectItem>}
            {classrooms.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {teacherMode && classrooms.length === 0 && !teacherLoading && (
        <p className="text-xs text-muted-foreground">{t("dashboard.attendance.teacher_no_schedules")}</p>
      )}

      <div className="flex items-center gap-5 text-xs font-medium text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-pastel-yellow" /> {presentLabel}
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-pastel-blue" /> {absentLabel}
        </div>
      </div>

      <div className="h-64 w-full min-h-[240px] touch-pan-x">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barCategoryGap="25%" margin={{ top: 20, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 3" />
            <XAxis dataKey="week" axisLine={false} tickLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
            <YAxis axisLine={false} tickLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} domain={[0, yMax]} allowDecimals={false} />
            <Tooltip<number, string>
              cursor={{ fill: "hsl(var(--muted) / 0.35)" }}
              content={(props) => <AttendanceTooltip {...props} />}
            />
            <Bar dataKey="present" name={presentLabel} fill="hsl(var(--pastel-yellow))" radius={[8, 8, 0, 0]} stroke="hsl(var(--pastel-yellow-foreground) / 0.25)" strokeWidth={1}>
              <LabelList
                dataKey="present"
                position="top"
                fill="hsl(var(--foreground))"
                fontSize={11}
                formatter={barCountLabel}
              />
            </Bar>
            <Bar dataKey="absent" name={absentLabel} fill="hsl(var(--pastel-blue))" radius={[8, 8, 0, 0]} stroke="hsl(var(--pastel-blue-foreground) / 0.35)" strokeWidth={1}>
              <LabelList
                dataKey="absent"
                position="top"
                fill="hsl(var(--foreground))"
                fontSize={11}
                formatter={barCountLabel}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {isEmpty && (
        <p className="text-center text-xs text-muted-foreground">{t("dashboard.attendance.empty_hint")}</p>
      )}
    </div>
  );
};
