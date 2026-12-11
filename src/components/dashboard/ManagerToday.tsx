import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronRight, ClipboardCheck, FileCheck, Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { cn } from "@/lib/utils";

type AgendaRow = {
  id: string;
  time: string;
  title: string;
  detail: string;
  to: string;
};

function localDateIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

async function countRows(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<number | null> {
  const { count, error } = await query;
  if (error) return null;
  return count ?? 0;
}

export function ManagerToday() {
  const { t } = useTranslation("common");
  const { selectedYearId } = useAcademicYear();
  const [loading, setLoading] = useState(true);
  const [openLessons, setOpenLessons] = useState<number | null>(null);
  const [proofs, setProofs] = useState<number | null>(null);
  const [requests, setRequests] = useState<number | null>(null);
  const [complaints, setComplaints] = useState<number | null>(null);
  const [agenda, setAgenda] = useState<AgendaRow[]>([]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      const today = new Date();
      const todayIso = localDateIso(today);
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id ?? "";
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id")
        .eq("id", userId)
        .maybeSingle();
      const schoolId = effectiveSchoolIdFromProfile(profile);

      let schedulesQuery = supabase
        .from("schedules")
        .select("id, classroom_id, start_time, classrooms(name), subjects(name)")
        .eq("day_of_week", today.getDay())
        .order("start_time", { ascending: true })
        .limit(40);
      if (schoolId) schedulesQuery = schedulesQuery.eq("school_id", schoolId);
      if (selectedYearId) schedulesQuery = schedulesQuery.eq("academic_year_id", selectedYearId);

      let eventsQuery = supabase
        .from("events")
        .select("id, title, start_time, location")
        .eq("event_date", todayIso)
        .order("start_time", { ascending: true })
        .limit(8);
      if (schoolId) eventsQuery = eventsQuery.eq("school_id", schoolId);

      let attendanceQuery = supabase.from("attendance").select("classroom_id").eq("date", todayIso);
      if (schoolId) attendanceQuery = attendanceQuery.eq("school_id", schoolId);

      let proofsQuery = supabase
        .from("payments")
        .select("id", { count: "exact", head: true })
        .eq("status", "pendente");
      let requestsQuery = supabase
        .from("staff_absences")
        .select("id", { count: "exact", head: true })
        .eq("status", "PENDING");
      let complaintsQuery = supabase
        .from("complaints")
        .select("id", { count: "exact", head: true })
        .in("status", ["OPEN", "IN_REVIEW"]);
      if (schoolId) {
        proofsQuery = proofsQuery.eq("school_id", schoolId);
        requestsQuery = requestsQuery.eq("school_id", schoolId);
        complaintsQuery = complaintsQuery.eq("school_id", schoolId);
      }

      const [schedulesRes, eventsRes, attendanceRes, proofCount, requestCount, complaintCount] = await Promise.all([
        schedulesQuery,
        eventsQuery,
        attendanceQuery,
        countRows(proofsQuery),
        countRows(requestsQuery),
        countRows(complaintsQuery),
      ]);

      if (cancelled) return;

      const markedClassrooms = new Set(
        (attendanceRes.data ?? [])
          .map((row) => row.classroom_id)
          .filter((id): id is string => !!id),
      );
      const schedules = schedulesRes.error ? [] : (schedulesRes.data ?? []);
      const openClassrooms = new Set(
        schedules
          .map((row) => row.classroom_id)
          .filter((id): id is string => !!id && !markedClassrooms.has(id)),
      );
      setOpenLessons(schedulesRes.error || attendanceRes.error ? null : openClassrooms.size);
      setProofs(proofCount);
      setRequests(requestCount);
      setComplaints(complaintCount);

      type ScheduleRow = {
        id: string;
        start_time: string | null;
        classrooms: { name: string | null } | null;
        subjects: { name: string | null } | null;
      };
      const lessonRows: AgendaRow[] = (schedules as unknown as ScheduleRow[]).slice(0, 8).map((row) => ({
        id: `lesson-${row.id}`,
        time: (row.start_time ?? "").slice(0, 5),
        title: row.subjects?.name ?? t("dashboard.agenda.fallback_lesson"),
        detail: row.classrooms?.name ?? t("dashboard.agenda.fallback_class"),
        to: "/presencas",
      }));
      const eventRows: AgendaRow[] = (eventsRes.error ? [] : (eventsRes.data ?? [])).map((row) => ({
        id: `event-${row.id}`,
        time: (row.start_time ?? "").slice(0, 5),
        title: row.title,
        detail: row.location ?? t("nav.events"),
        to: "/eventos",
      }));
      setAgenda(
        [...lessonRows, ...eventRows].sort((a, b) => a.time.localeCompare(b.time)).slice(0, 8),
      );
      setLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedYearId, t]);

  const actions = [
    {
      to: "/presencas",
      icon: ClipboardCheck,
      label: t("dashboard.today.attendance"),
      clear: t("dashboard.today.attendance_clear"),
      count: openLessons,
      tone: "bg-pastel-blue text-pastel-blue-foreground",
    },
    {
      to: "/financeiro/cobrancas",
      icon: FileCheck,
      label: t("dashboard.today.proofs"),
      clear: t("dashboard.today.proofs_clear"),
      count: proofs,
      tone: "bg-pastel-green text-pastel-green-foreground",
    },
    {
      to: "/pedidos",
      icon: Inbox,
      label: t("dashboard.today.requests"),
      clear: t("dashboard.today.requests_clear"),
      count: requests,
      tone: "bg-pastel-yellow text-pastel-yellow-foreground",
    },
    {
      to: "/reclamacoes",
      icon: AlertTriangle,
      label: t("dashboard.today.complaints"),
      clear: t("dashboard.today.complaints_clear"),
      count: complaints,
      tone: "bg-pastel-pink text-pastel-pink-foreground",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("dashboard.today.title")}</h1>
      <div className="flex flex-col gap-3">
        {actions.map((action) => {
          const Icon = action.icon;
          const pending = (action.count ?? 0) > 0;
          return (
            <Link
              key={action.to}
              to={action.to}
              className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-card"
            >
              <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", action.tone)}>
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{action.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {loading ? "…" : pending ? t("dashboard.today.pending", { count: action.count }) : action.clear}
                </span>
              </span>
              {pending ? (
                <span className="rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground">
                  {action.count}
                </span>
              ) : null}
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("dashboard.today.agenda")}
        </h2>
        {loading ? (
          <div className="h-16 animate-pulse rounded-2xl bg-muted" />
        ) : agenda.length === 0 ? (
          <Link to="/eventos" className="rounded-2xl bg-card p-4 text-sm text-muted-foreground shadow-card">
            {t("dashboard.agenda.no_lessons")}
          </Link>
        ) : (
          agenda.map((item) => (
            <Link
              key={item.id}
              to={item.to}
              className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3 shadow-card"
            >
              <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-foreground">
                {item.time || "—"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-foreground">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          ))
        )}
      </section>
    </div>
  );
}
