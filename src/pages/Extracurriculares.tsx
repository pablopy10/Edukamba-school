import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { writeTabSearchParam } from "@/lib/syncTabSearchParam";
import {
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  List,
  Music2,
  Trophy,
  Palette,
  Code2,
  BookOpen,
  Theater,
  Users,
  Clock,
  MapPin,
  Filter,
  Pencil,
  Trash2,
  Repeat,
  CalendarClock,
  UserPlus,
  Wallet,
  FileSignature,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { NativeMobileFabPortal } from "@/components/dashboard/NativeMobileFabPortal";
import { showPageKpiCards, isMobileAppExperience, NATIVE_MOBILE_FAB_BUTTON_CLASSNAME, NATIVE_MOBILE_FAB_LABELED_BUTTON_CLASSNAME } from "@/lib/nativeApp";
import {
  NativeChip,
  NativeChipRow,
  NativePageHeader,
  NativeSearchField,
  NATIVE_TAB_LIST_CLASSNAME,
} from "@/components/native/NativePageChrome";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ActivityFormDialog, type ActivityRow } from "@/components/extracurriculares/ActivityFormDialog";
import { EnrollmentManagerDialog } from "@/components/extracurriculares/EnrollmentManagerDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { useParentChildren } from "@/hooks/useParentChildren";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  DomainChargeRulesPanel,
  type DomainChargeRulesPanelHandle,
} from "@/components/finance/DomainChargeRulesPanel";
import { PagamentosFinanceHub } from "@/pages/Pagamentos";
import { useHomeroomStudentIds } from "@/hooks/useHomeroomStudentIds";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { ModuleAuthorizationsPanel } from "@/components/authorizations/ModuleAuthorizationsPanel";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { useTranslation } from "react-i18next";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import type { UserRole } from "@/hooks/useUserRole";

type HubTab = "atividades" | "inscricoes" | "regras" | "autorizacoes" | "cobrancas";
type EnrollmentFeeStatus = "paid" | "pending" | "none";

type ActivityCategory = "musica" | "desporto" | "arte" | "tecnologia" | "academico" | "teatro";

type EnrollmentListRow = {
  id: string;
  student_id: string;
  status: string;
  activity_id: string;
  student?: { full_name: string; classroom?: { name: string | null } | null } | null;
  activity?: { name: string; category: string } | null;
};

function intlLocaleForI18nLang(lang: string) {
  if (lang === "en") return "en-GB";
  if (lang === "fr") return "fr-FR";
  return "pt-PT";
}

type ActivityBadgeMeta = { label: string; color: string; icon: typeof Music2 };

const CATEGORY_UI: Record<ActivityCategory, { color: string; icon: typeof Music2 }> = {
  musica: { color: "bg-pastel-pink text-pastel-pink-foreground", icon: Music2 },
  desporto: { color: "bg-pastel-green text-pastel-green-foreground", icon: Trophy },
  arte: { color: "bg-pastel-yellow text-pastel-yellow-foreground", icon: Palette },
  tecnologia: { color: "bg-pastel-blue text-pastel-blue-foreground", icon: Code2 },
  academico: { color: "bg-pastel-lilac text-pastel-lilac-foreground", icon: BookOpen },
  teatro: { color: "bg-pastel-pink text-pastel-pink-foreground", icon: Theater },
};

function useExtracurricularCopy() {
  const { t, i18n } = useTranslation("pages", { keyPrefix: "extracurriculares" });
  const localeTag = useMemo(() => intlLocaleForI18nLang(i18n.language ?? "pt"), [i18n.language]);

  const categoryMeta: Record<ActivityCategory, ActivityBadgeMeta> = useMemo(
    () => ({
      musica: { label: t("cat_music"), ...CATEGORY_UI.musica },
      desporto: { label: t("cat_sports"), ...CATEGORY_UI.desporto },
      arte: { label: t("cat_art"), ...CATEGORY_UI.arte },
      tecnologia: { label: t("cat_technology"), ...CATEGORY_UI.tecnologia },
      academico: { label: t("cat_academic"), ...CATEGORY_UI.academico },
      teatro: { label: t("cat_theater"), ...CATEGORY_UI.teatro },
    }),
    [t],
  );

  const weekdayShortSunFirst = useMemo(
    () =>
      [...Array(7)].map((_, wd) =>
        new Intl.DateTimeFormat(localeTag, { weekday: "short" }).format(new Date(2024, 0, 7 + wd)),
      ),
    [localeTag],
  );

  const formatMonthHeading = useCallback(
    (d: Date) => new Intl.DateTimeFormat(localeTag, { month: "long", year: "numeric" }).format(d),
    [localeTag],
  );

  const formatIsoDateLocalized = useCallback((iso: string | null | undefined) => {
    if (!iso) return "";
    const d = new Date(iso.trim().slice(0, 10) + "T00:00:00");
    return d.toLocaleDateString(localeTag);
  }, [localeTag]);

  return { t, localeTag, categoryMeta, weekdayShortSunFirst, formatMonthHeading, formatIsoDateLocalized };
}

const formatTimeStr = (v: string | null) => (v ? v.slice(0, 5) : "");
const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Compara apenas a parte da data (evita timestamptz tipo 2026-06-01T00:00:00+00 a quebrar < / > lexicográfico). */
function toCalendarDateKey(s: string | null | undefined): string | null {
  if (s == null || typeof s !== "string") return null;
  const x = s.trim();
  if (!x) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(x)) return x.slice(0, 10);
  return null;
}

function weekdayNumbers(raw: ActivityRow["weekdays"]): number[] {
  if (raw == null || !Array.isArray(raw)) return [];
  const out = raw.map((x) => {
    const n = typeof x === "string" ? Number.parseInt(x, 10) : Number(x);
    return Number.isFinite(n) ? n : NaN;
  }).filter((n) => Number.isFinite(n) && n >= 0 && n <= 6);
  return [...new Set(out)].sort((a, b) => a - b);
}

const Extracurriculares = () => {
  const {
    t,
    localeTag,
    categoryMeta,
    weekdayShortSunFirst,
    formatMonthHeading,
    formatIsoDateLocalized,
  } = useExtracurricularCopy();
  const { t: tRules } = useTranslation("pages", { keyPrefix: "domain_charge_rules" });
  const [searchParams, setSearchParams] = useSearchParams();
  const native = isMobileAppExperience();
  const rulesPanelRef = useRef<DomainChargeRulesPanelHandle>(null);
  const { selectedYearId: globalYearId, schoolId: aySchoolId } = useAcademicYear();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [academicYear, setAcademicYear] = useState<{ id: string; start_date: string; end_date: string } | null>(
    null,
  );
  const [hubTab, setHubTab] = useState<HubTab>("atividades");

  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [allEnrollmentRows, setAllEnrollmentRows] = useState<EnrollmentListRow[]>([]);
  const [enrollmentLoading, setEnrollmentLoading] = useState(false);
  const [billingStatus, setBillingStatus] = useState<Record<string, { enrolled: number; billed: number }>>({});
  const [activitiesWithRules, setActivitiesWithRules] = useState<Set<string>>(() => new Set());
  const [enrollmentFeeStatus, setEnrollmentFeeStatus] = useState<Record<string, EnrollmentFeeStatus>>({});

  const [view, setView] = useState<"lista" | "calendario">("lista");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<ActivityCategory | "todas">("todas");
  const [cursor, setCursor] = useState(new Date());

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollActivity, setEnrollActivity] = useState<ActivityRow | null>(null);

  const { canWrite, canDelete } = useModuleAccess("extracurriculares");
  const canEdit = canWrite;
  const canManageAuthorizations = canWrite;
  const isParent = role === "PARENT";
  const canManageChargeRules = !isParent && canValidateSchoolPaymentProofs(role as UserRole);
  const canEnroll = canEdit || isParent;
  const { childIds } = useParentChildren();
  const { ids: homeroomStudentIds } = useHomeroomStudentIds(schoolId, role, userId);

  const loadEnrollmentList = async () => {
    if (!schoolId) return;
    setEnrollmentLoading(true);
    let activityIdsForYear: string[] | null = null;
    if (globalYearId) {
      const { data: yearActs } = await supabase
        .from("extracurricular_activities")
        .select("id")
        .eq("school_id", schoolId)
        .or(`academic_year_id.eq.${globalYearId},academic_year_id.is.null`);
      activityIdsForYear = (yearActs ?? []).map((a) => a.id);
      if (activityIdsForYear.length === 0) {
        setAllEnrollmentRows([]);
        setEnrollmentFeeStatus({});
        setEnrollmentLoading(false);
        return;
      }
    }
    let enrollQuery = supabase
      .from("extracurricular_enrollments")
      .select(
        "id, student_id, activity_id, status, student:students(full_name, classroom:classrooms(name)), activity:extracurricular_activities(name, category)",
      )
      .eq("school_id", schoolId)
      .order("enrolled_at", { ascending: false });
    if (activityIdsForYear) {
      enrollQuery = enrollQuery.in("activity_id", activityIdsForYear);
    }
    const { data, error } = await enrollQuery;
    setEnrollmentLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    const rows = (data ?? []) as EnrollmentListRow[];
    setAllEnrollmentRows(rows);

    if (rows.length === 0) {
      setEnrollmentFeeStatus({});
      return;
    }
    const activityIds = [...new Set(rows.map((r) => r.activity_id))];
    const studentIds = [...new Set(rows.map((r) => r.student_id))];
    const { data: fees } = await supabase
      .from("activity_fees")
      .select("activity_id, student_id, is_paid")
      .in("activity_id", activityIds)
      .in("student_id", studentIds);
    const statusMap: Record<string, EnrollmentFeeStatus> = {};
    for (const row of rows) {
      const key = `${row.activity_id}:${row.student_id}`;
      const matches = (fees ?? []).filter(
        (f) => f.activity_id === row.activity_id && f.student_id === row.student_id,
      );
      if (matches.length === 0) statusMap[key] = "none";
      else if (matches.every((f) => f.is_paid)) statusMap[key] = "paid";
      else statusMap[key] = "pending";
    }
    setEnrollmentFeeStatus(statusMap);
  };

  useEffect(() => {
    if (!schoolId || hubTab !== "inscricoes") return;
    void loadEnrollmentList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, hubTab, globalYearId]);
  const visibleEnrollmentRows = useMemo(() => {
    let rows = allEnrollmentRows;
    if (isParent) rows = rows.filter((r) => childIds.includes(r.student_id));
    if (role === "TEACHER") {
      if (homeroomStudentIds.length === 0) return [];
      rows = rows.filter((r) => homeroomStudentIds.includes(r.student_id));
    }
    return rows;
  }, [allEnrollmentRows, isParent, childIds, role, homeroomStudentIds]);

  const enrollPage = useClientPagination(visibleEnrollmentRows, "extracurricular-enrollments");

  useEffect(() => {
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id, role")
        .eq("id", user.id)
        .maybeSingle();
      const sid = aySchoolId || effectiveSchoolIdFromProfile(profile);
      setSchoolId(sid);
      setRole(profile?.role ?? null);
      if (sid) {
        let yrQuery = supabase
          .from("academic_years")
          .select("id, start_date, end_date")
          .eq("school_id", sid);
        if (globalYearId) {
          yrQuery = yrQuery.eq("id", globalYearId);
        } else {
          yrQuery = yrQuery.eq("is_active", true);
        }
        const { data: yr } = await yrQuery.maybeSingle();
        if (yr) setAcademicYear(yr);
      }
    })();
  }, [aySchoolId, globalYearId]);

  useEffect(() => {
    const tab = (searchParams.get("tab") || "").toLowerCase();
    if (tab === "cobrancas" || tab === "pagamentos") setHubTab("cobrancas");
    else if (tab === "autorizacoes") setHubTab("autorizacoes");
    else if (tab === "regras" && canManageChargeRules) setHubTab("regras");
    else if (tab === "inscricoes") setHubTab("inscricoes");
    else if (tab === "atividades") setHubTab("atividades");
  }, [searchParams, canManageChargeRules]);

  useEffect(() => {
    if (hubTab === "regras" && !canManageChargeRules) setHubTab("atividades");
  }, [hubTab, canManageChargeRules]);

  const changeHubTab = (v: HubTab) => {
    setHubTab(v);
    writeTabSearchParam(setSearchParams, v);
  };

  const loadActivities = async () => {
    if (!schoolId) return;
    setLoading(true);
    let actsQuery = supabase
      .from("extracurricular_activities")
      .select("*")
      .eq("school_id", schoolId)
      .order("name");
    if (globalYearId) {
      actsQuery = actsQuery.or(`academic_year_id.eq.${globalYearId},academic_year_id.is.null`);
    }
    const [{ data, error }, { data: ruleRows }] = await Promise.all([
      actsQuery,
      supabase.from("activity_charge_rules").select("activity_id").eq("school_id", schoolId),
    ]);
    setLoading(false);
    if (error) {
      toast.error(`${t("toast_load_prefix")} ${error.message}`);
      return;
    }
    setActivities((data ?? []) as ActivityRow[]);
    setActivitiesWithRules(new Set((ruleRows ?? []).map((r) => r.activity_id).filter(Boolean)));
    await loadBillingStatus((data ?? []) as ActivityRow[]);
  };

  const loadBillingStatus = async (acts: ActivityRow[]) => {
    if (!schoolId || acts.length === 0) {
      setBillingStatus({});
      return;
    }
    const ids = acts.map((a) => a.id);
    const [{ data: enrolls }, { data: fees }] = await Promise.all([
      supabase.from("extracurricular_enrollments").select("activity_id, student_id").in("activity_id", ids).eq("status", "ativa"),
      supabase.from("activity_fees").select("activity_id, student_id").in("activity_id", ids),
    ]);
    const enrolledMap = new Map<string, Set<string>>();
    (enrolls ?? []).forEach((e: any) => {
      if (!enrolledMap.has(e.activity_id)) enrolledMap.set(e.activity_id, new Set());
      enrolledMap.get(e.activity_id)!.add(e.student_id);
    });
    const billedMap = new Map<string, Set<string>>();
    (fees ?? []).forEach((f: any) => {
      if (!billedMap.has(f.activity_id)) billedMap.set(f.activity_id, new Set());
      billedMap.get(f.activity_id)!.add(f.student_id);
    });
    const status: Record<string, { enrolled: number; billed: number }> = {};
    ids.forEach((id) => {
      const enrolled = enrolledMap.get(id) ?? new Set();
      const billed = billedMap.get(id) ?? new Set();
      let billedEnrolled = 0;
      enrolled.forEach((sid) => {
        if (billed.has(sid)) billedEnrolled++;
      });
      status[id] = { enrolled: enrolled.size, billed: billedEnrolled };
    });
    setBillingStatus(status);
  };

  useEffect(() => {
    void loadActivities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, globalYearId]);

  const filtered = useMemo(() => {
    return activities.filter((a) => {
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        a.name.toLowerCase().includes(q) ||
        (a.responsible ?? "").toLowerCase().includes(q) ||
        (a.location ?? "").toLowerCase().includes(q);
      const matchCategory = categoryFilter === "todas" || a.category === categoryFilter;
      return matchSearch && matchCategory;
    });
  }, [activities, search, categoryFilter]);

  const totalCapacity = activities.reduce((sum, a) => sum + (a.capacity || 0), 0);
  const recurringCount = activities.filter((a) => a.is_recurring).length;

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);

  const activitiesForDay = (date: Date) => {
    const wd = date.getDay();
    const iso = isoDay(date);
    return filtered.filter((a) => {
      if (a.is_recurring) {
        const wdays = weekdayNumbers(a.weekdays);
        if (wdays.length > 0 && !wdays.includes(wd)) return false;
        const sd = toCalendarDateKey(a.start_date);
        const ed = toCalendarDateKey(a.end_date);
        if (sd && iso < sd) return false;
        if (ed && iso > ed) return false;
        return true;
      }
      return toCalendarDateKey(a.single_date) === iso;
    });
  };

  const today = new Date();
  const isSameDay = (aa: Date, bb: Date) =>
    aa.getFullYear() === bb.getFullYear() && aa.getMonth() === bb.getMonth() && aa.getDate() === bb.getDate();

  const handleNew = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const handleEdit = (a: ActivityRow) => {
    setEditing(a);
    setDialogOpen(true);
  };
  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("extracurricular_activities").delete().eq("id", deleteId);
    if (error) toast.error(`${t("toast_delete_error_prefix")} ${error.message}`);
    else {
      toast.success(t("toast_deleted_success"));
      loadActivities();
    }
    setDeleteId(null);
  };

  return (
    <>
      <div
        className={cn(
          "flex flex-col gap-6",
          native && ((hubTab === "atividades" && canEdit) || (hubTab === "inscricoes" && canEnroll)) && "relative pb-28",
        )}
      >
        {native ? (
          <NativePageHeader title={t("title")} subtitle={t("subtitle_native")} />
        ) : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          {canEdit && !native && hubTab === "atividades" && (
            <button
              type="button"
              onClick={handleNew}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-90 transition-[var(--transition-smooth)]"
            >
              <Plus className="h-4 w-4" />
              {t("new_activity")}
            </button>
          )}
          {canEnroll && !native && hubTab === "inscricoes" && (
            <Button
              type="button"
              className="gap-2"
              disabled={activities.length === 0}
              title={activities.length === 0 ? t("enroll_disabled_no_activities") : undefined}
              onClick={() => {
                setEnrollActivity(null);
                setEnrollOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" />
              {t("enroll_student")}
            </Button>
          )}
          {canManageChargeRules && !native && hubTab === "regras" && (
            <Button type="button" onClick={() => rulesPanelRef.current?.openNew()} className="gap-2">
              <Plus className="h-4 w-4" />
              {tRules("new_rule")}
            </Button>
          )}
        </div>
        )}

        <Tabs value={hubTab} onValueChange={(v) => changeHubTab(v as HubTab)} className="w-full">
          <TabsList className={cn("flex h-auto w-full flex-wrap gap-1 py-2", native && NATIVE_TAB_LIST_CLASSNAME)}>
            <TabsTrigger value="atividades">{t("tab_activities")}</TabsTrigger>
            <TabsTrigger value="inscricoes">{t("tab_enrollments")}</TabsTrigger>
            {canManageChargeRules && <TabsTrigger value="regras">{t("tab_rules")}</TabsTrigger>}
            <TabsTrigger value="cobrancas">
              <Wallet className="mr-2 h-4 w-4" />
              {t("tab_payments")}
            </TabsTrigger>
            <TabsTrigger value="autorizacoes">
              <FileSignature className="mr-2 h-4 w-4" />
              {t("tab_authorizations")}
            </TabsTrigger>
          </TabsList>

          {canManageChargeRules && (
            <TabsContent value="regras" className="mt-4">
              <DomainChargeRulesPanel
                ref={rulesPanelRef}
                variant="activity"
                schoolId={schoolId}
                role={role}
                hideCreateButton
              />
            </TabsContent>
          )}

          <TabsContent value="atividades" className="mt-4 space-y-6">
            {showPageKpiCards() && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
                  <p className="text-xs font-medium text-muted-foreground">{t("kpi_activities")}</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{activities.length}</p>
                </div>
                <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
                  <p className="text-xs font-medium text-muted-foreground">{t("kpi_recurring")}</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{recurringCount}</p>
                </div>
                <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
                  <p className="text-xs font-medium text-muted-foreground">{t("kpi_one_off")}</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{activities.length - recurringCount}</p>
                </div>
                <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
                  <p className="text-xs font-medium text-muted-foreground">{t("kpi_capacity")}</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{totalCapacity}</p>
                </div>
              </div>
            )}

            {native ? (
              <NativeSearchField value={search} onChange={setSearch} placeholder={t("search_placeholder")} />
            ) : (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("search_placeholder")}
                  className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              {!native && (
                <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-1">
                  <button
                    onClick={() => setView("lista")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[var(--transition-smooth)]",
                      view === "lista" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <List className="h-3.5 w-3.5" /> {t("view_list")}
                  </button>
                  <button
                    onClick={() => setView("calendario")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[var(--transition-smooth)]",
                      view === "calendario" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <CalendarDays className="h-3.5 w-3.5" /> {t("view_calendar")}
                  </button>
                </div>
              )}
            </div>
            )}

            {native ? (
              <NativeChipRow>
                <NativeChip active={categoryFilter === "todas"} onClick={() => setCategoryFilter("todas")}>
                  {t("filter_all")}
                </NativeChip>
                {(Object.keys(categoryMeta) as ActivityCategory[]).map((cat) => (
                  <NativeChip
                    key={cat}
                    active={categoryFilter === cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={categoryMeta[cat].color}
                  >
                    {categoryMeta[cat].label}
                  </NativeChip>
                ))}
              </NativeChipRow>
            ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <button
                onClick={() => setCategoryFilter("todas")}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition-[var(--transition-smooth)]",
                  categoryFilter === "todas"
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:bg-secondary",
                )}
              >
                {t("filter_all")}
              </button>
              {(Object.keys(categoryMeta) as ActivityCategory[]).map((cat) => {
                const meta = categoryMeta[cat];
                const Icon = meta.icon;
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-[var(--transition-smooth)]",
                      active ? meta.color : "bg-muted text-muted-foreground hover:bg-secondary",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {meta.label}
                  </button>
                );
              })}
            </div>
            )}

            {loading ? (
              <div className="rounded-2xl bg-card p-12 text-center text-sm text-muted-foreground shadow-card">{t("loading")}</div>
            ) : native || view === "lista" ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filtered.map((a) => {
                  const meta =
                    categoryMeta[a.category as ActivityCategory] ??
                    categoryMeta.academico;
                  const Icon = meta.icon;
                  return (
                    <div key={a.id} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className={cn("inline-flex h-10 w-10 items-center justify-center rounded-xl", meta.color)}>
                            <Icon className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-semibold text-foreground">{a.name}</h3>
                            <span
                              className={cn("inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold", meta.color)}
                            >
                              {meta.label}
                            </span>
                          </div>
                        </div>
                        {(canEdit || canDelete) && (
                          <div className="flex gap-1">
                            {canEdit && (
                              <button
                                onClick={() => handleEdit(a)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                                title={t("edit_title")}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                onClick={() => setDeleteId(a.id)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                title={t("delete_title")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 text-xs text-muted-foreground">
                        {a.responsible && (
                          <div className="flex items-center gap-2">
                            <Users className="h-3.5 w-3.5" />
                            <span>{a.responsible}</span>
                          </div>
                        )}
                        {a.location && (
                          <div className="flex items-center gap-2">
                            <MapPin className="h-3.5 w-3.5" />
                            <span>{a.location}</span>
                          </div>
                        )}
                        {(a.start_time || a.end_time) && (
                          <div className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5" />
                            <span>
                              {formatTimeStr(a.start_time)}
                              {a.end_time ? ` – ${formatTimeStr(a.end_time)}` : ""}
                            </span>
                          </div>
                        )}
                        {a.is_recurring ? (
                          <div className="flex items-center gap-2">
                            <Repeat className="h-3.5 w-3.5" />
                            <span>
                              {t("recurring")}
                              {a.end_date &&
                                ` ${t("until_suffix", { date: formatIsoDateLocalized(a.end_date) })}`}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <CalendarClock className="h-3.5 w-3.5" />
                            <span>{a.single_date ? formatIsoDateLocalized(a.single_date) : t("no_date")}</span>
                          </div>
                        )}
                        {a.is_recurring && a.weekdays && a.weekdays.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-1">
                            {a.weekdays.map((wd) => (
                              <span
                                key={wd}
                                className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-foreground"
                              >
                                {weekdayShortSunFirst[typeof wd === "string" ? Number.parseInt(wd, 10) : wd]}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="text-xs">
                        <span className="font-semibold text-foreground">
                          {t("capacity_label")} {a.capacity}
                        </span>
                      </div>

                      {!isParent && (() => {
                        const hasRule = activitiesWithRules.has(a.id);
                        const bs = billingStatus[a.id];
                        return (
                          <div className="flex flex-col gap-1.5">
                            {hasRule && (
                              <div className="flex flex-wrap gap-1.5">
                                <span className="inline-flex rounded-md bg-pastel-blue/40 px-2 py-0.5 text-[10px] font-semibold text-pastel-blue-foreground">
                                  {t("billing_mode_rules")}
                                </span>
                              </div>
                            )}
                            {bs && bs.enrolled > 0 ? (
                              bs.billed >= bs.enrolled ? (
                                <div className="inline-flex items-center gap-1.5 rounded-lg bg-pastel-green px-2.5 py-1.5 text-[11px] font-semibold text-pastel-green-foreground w-fit">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {t("billing_all_enrolled")}
                                </div>
                              ) : bs.billed > 0 ? (
                                <div className="inline-flex items-center gap-1.5 rounded-lg bg-pastel-yellow px-2.5 py-1.5 text-[11px] font-semibold text-pastel-yellow-foreground w-fit">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {t("billing_partial", { billed: bs.billed, enrolled: bs.enrolled })}
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5 rounded-lg bg-pastel-yellow px-2.5 py-1.5 text-[11px] font-semibold text-pastel-yellow-foreground w-fit">
                                  {t("billing_none_yet", { enrolled: bs.enrolled })}
                                </div>
                              )
                            ) : null}
                          </div>
                        );
                      })()}

                      {canEnroll && (
                        <button
                          onClick={() => {
                            setEnrollActivity(a);
                            setEnrollOpen(true);
                          }}
                          className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent transition-colors"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          {isParent ? t("enroll") : t("manage_enrollments")}
                        </button>
                      )}
                    </div>
                  );
                })}
                {filtered.length === 0 && (
                  <div className="col-span-full rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
                    {t("empty_activities")}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
                <div className="flex items-center justify-between pb-4">
                  <h2 className="text-lg font-semibold text-foreground">{formatMonthHeading(new Date(year, month, 1))}</h2>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setCursor(new Date())}
                      className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-90"
                    >
                      {t("today")}
                    </button>
                    <button
                      onClick={() => setCursor(new Date(year, month - 1, 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-secondary text-foreground hover:opacity-90"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setCursor(new Date(year, month + 1, 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-secondary text-foreground hover:opacity-90"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 pb-2">
                  {weekdayShortSunFirst.map((d, i) => (
                    <div
                      key={`${d}-${i}`}
                      className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      {d.slice(0, 3)}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {cells.map((date, i) => {
                    if (!date) return <div key={i} className="h-28 rounded-lg bg-muted/30" />;
                    const dayActs = activitiesForDay(date);
                    const todayCell = isSameDay(date, today);
                    return (
                      <div
                        key={i}
                        className={cn(
                          "h-28 overflow-hidden rounded-lg border p-1.5 transition-[var(--transition-smooth)]",
                          todayCell ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted/40",
                        )}
                      >
                        <div className={cn("mb-1 text-xs font-semibold", todayCell ? "text-primary" : "text-foreground")}>
                          {date.getDate()}
                        </div>
                        <div className="flex flex-col gap-0.5">
                          {dayActs.slice(0, 3).map((aa) => {
                            const cm =
                              categoryMeta[aa.category as ActivityCategory] ??
                              categoryMeta.academico;
                            return (
                              <div
                                key={aa.id}
                                className={cn("truncate rounded px-1.5 py-0.5 text-[10px] font-semibold", cm.color)}
                                title={`${aa.name}${aa.start_time ? ` • ${formatTimeStr(aa.start_time)}` : ""}`}
                              >
                                {aa.start_time ? `${formatTimeStr(aa.start_time)} ` : ""}
                                {aa.name}
                              </div>
                            );
                          })}
                          {dayActs.length > 3 && (
                            <div className="text-[10px] font-semibold text-muted-foreground">
                              {t("more_count", { count: dayActs.length - 3 })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="inscricoes" className="mt-4 space-y-3">
            {role === "TEACHER" && homeroomStudentIds.length === 0 && (
              <p className="text-sm text-muted-foreground rounded-lg border border-border bg-muted/30 px-3 py-2">{t("teacher_homeroom_hint")}</p>
            )}
            {activities.length === 0 && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
                {canEdit ? t("enroll_need_activity_staff") : t("enroll_need_activity_user")}
                {canEdit && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-semibold text-primary underline-offset-2 hover:underline"
                      onClick={() => changeHubTab("atividades")}
                    >
                      {t("go_to_activities")}
                    </button>
                  </>
                )}
              </p>
            )}
            {native ? (
              <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                {enrollmentLoading ? (
                  <p className="text-muted-foreground">{t("enroll_loading")}</p>
                ) : visibleEnrollmentRows.length === 0 ? (
                  <Card className="p-8 text-center text-muted-foreground col-span-full">{t("no_enrollments")}</Card>
                ) : (
                  enrollPage.paged.map((row) => {
                    const meta =
                      categoryMeta[(row.activity?.category as ActivityCategory) ?? "academico"] ??
                      categoryMeta.academico;
                    const Icon = meta.icon;
                    const feeSt = enrollmentFeeStatus[`${row.activity_id}:${row.student_id}`] ?? "none";
                    return (
                      <Card key={row.id} className="flex flex-col gap-2 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-lg font-semibold">{row.student?.full_name ?? "—"}</h3>
                            <div className="flex items-center gap-2 mt-1">
                              <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg", meta.color)}>
                                <Icon className="h-4 w-4" />
                              </span>
                              <span className="text-sm text-muted-foreground">{row.activity?.name ?? "—"}</span>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <Badge variant={row.status === "ativa" ? "default" : "secondary"}>
                              {row.status === "ativa" ? t("status_active") : row.status ?? "—"}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={cn(
                                feeSt === "paid" && "border-pastel-green text-pastel-green-foreground",
                                feeSt === "pending" && "border-pastel-yellow text-pastel-yellow-foreground",
                              )}
                            >
                              {feeSt === "paid" ? t("fee_paid") : feeSt === "pending" ? t("fee_pending") : t("fee_none")}
                            </Badge>
                          </div>
                        </div>
                        {row.student?.classroom?.name && (
                          <p className="text-xs text-muted-foreground">
                            {t("class_short")} {row.student.classroom.name}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          {canEnroll && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1"
                              onClick={() => {
                                const act = activities.find((x) => x.id === row.activity_id) ?? null;
                                setEnrollActivity(act);
                                setEnrollOpen(true);
                              }}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              {t("open_enrollments")}
                            </Button>
                          )}
                          <Button size="sm" variant="outline" className="gap-1" onClick={() => changeHubTab("cobrancas")}>
                            <Wallet className="h-3.5 w-3.5" />
                            {t("view_charges")}
                          </Button>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
              {!enrollmentLoading && visibleEnrollmentRows.length > 0 && (
                <Card>
                  <ListPaginationFooter
                    pageFrom={enrollPage.pageFrom} pageTo={enrollPage.pageTo} total={visibleEnrollmentRows.length}
                    currentPage={enrollPage.page} totalPages={enrollPage.totalPages}
                    onPrev={enrollPage.goPrev} onNext={enrollPage.goNext} canPrev={enrollPage.canPrev} canNext={enrollPage.canNext}
                  />
                </Card>
              )}
              </div>
            ) : (
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("col_student")}</TableHead>
                      <TableHead>{t("col_class")}</TableHead>
                      <TableHead>{t("col_activity")}</TableHead>
                      <TableHead>{t("col_kind")}</TableHead>
                      <TableHead>{t("col_status")}</TableHead>
                      <TableHead>{t("col_fee")}</TableHead>
                      <TableHead className="text-right">{t("col_actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrollmentLoading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                          {t("enroll_loading")}
                        </TableCell>
                      </TableRow>
                    ) : visibleEnrollmentRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                          {t("no_enrollments")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      enrollPage.paged.map((row) => {
                        const meta =
                          categoryMeta[(row.activity?.category as ActivityCategory) ?? "academico"] ??
                          categoryMeta.academico;
                        const feeSt = enrollmentFeeStatus[`${row.activity_id}:${row.student_id}`] ?? "none";
                        return (
                          <TableRow key={row.id}>
                            <TableCell className="font-medium">{row.student?.full_name ?? "—"}</TableCell>
                            <TableCell>{row.student?.classroom?.name ?? "—"}</TableCell>
                            <TableCell>{row.activity?.name ?? "—"}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={meta.color}>
                                {meta.label}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant={row.status === "ativa" ? "default" : "secondary"}>
                                {row.status === "ativa" ? t("status_active") : row.status ?? "—"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={cn(
                                  feeSt === "paid" && "border-pastel-green text-pastel-green-foreground",
                                  feeSt === "pending" && "border-pastel-yellow text-pastel-yellow-foreground",
                                )}
                              >
                                {feeSt === "paid" ? t("fee_paid") : feeSt === "pending" ? t("fee_pending") : t("fee_none")}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex flex-wrap justify-end gap-2">
                                {canEnroll && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="gap-1"
                                    onClick={() => {
                                      const act = activities.find((x) => x.id === row.activity_id) ?? null;
                                      setEnrollActivity(act);
                                      setEnrollOpen(true);
                                    }}
                                  >
                                    <UserPlus className="h-3.5 w-3.5" />
                                    {t("open_enrollments")}
                                  </Button>
                                )}
                                <Button size="sm" variant="outline" className="gap-1" onClick={() => changeHubTab("cobrancas")}>
                                  <Wallet className="h-3.5 w-3.5" />
                                  {t("view_charges")}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
                {!enrollmentLoading && visibleEnrollmentRows.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={enrollPage.pageFrom} pageTo={enrollPage.pageTo} total={visibleEnrollmentRows.length}
                    currentPage={enrollPage.page} totalPages={enrollPage.totalPages}
                    onPrev={enrollPage.goPrev} onNext={enrollPage.goNext} canPrev={enrollPage.canPrev} canNext={enrollPage.canNext}
                  />
                )}
              </Card>
            )}
          </TabsContent>

          <TabsContent value="cobrancas" className="mt-4">
            <PagamentosFinanceHub financePage="activityCharges" hidePageChrome />
          </TabsContent>

          <TabsContent value="autorizacoes" className="mt-4">
            <ModuleAuthorizationsPanel
              module="extracurricular"
              schoolId={schoolId}
              userId={userId}
              role={role}
              isParent={isParent}
              childIds={childIds}
              canManageTemplates={canManageAuthorizations}
            />
          </TabsContent>
        </Tabs>
      </div>

      {native && canEdit && hubTab === "atividades" && (
        <NativeMobileFabPortal>
          <Button
            type="button"
            size="icon"
            className={NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
            aria-label={t("fab_new_aria")}
            onClick={handleNew}
          >
            <Plus className="h-6 w-6" />
          </Button>
        </NativeMobileFabPortal>
      )}

      {native && canEnroll && hubTab === "inscricoes" && (
        <NativeMobileFabPortal>
          <Button
            type="button"
            size={isParent ? "default" : "icon"}
            className={isParent ? NATIVE_MOBILE_FAB_LABELED_BUTTON_CLASSNAME : NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
            aria-label={t("enroll_student")}
            disabled={activities.length === 0}
            onClick={() => {
              setEnrollActivity(null);
              setEnrollOpen(true);
            }}
          >
            {isParent ? t("enroll_fab") : <UserPlus className="h-6 w-6" />}
          </Button>
        </NativeMobileFabPortal>
      )}

      <ActivityFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        schoolId={schoolId}
        academicYear={academicYear}
        activity={editing}
        onSaved={loadActivities}
      />

      <EnrollmentManagerDialog
        open={enrollOpen}
        onOpenChange={(o) => {
          setEnrollOpen(o);
          if (!o) {
            setEnrollActivity(null);
            loadBillingStatus(activities);
            void loadEnrollmentList();
          }
        }}
        activity={enrollActivity}
        activities={activities}
        schoolId={schoolId}
        canEdit={canEdit}
        isParent={isParent}
        childIds={childIds}
        restrictStudentIds={role === "TEACHER" ? homeroomStudentIds : undefined}
        hasChargeRule={!!enrollActivity && activitiesWithRules.has(enrollActivity.id)}
        activitiesWithRules={activitiesWithRules}
      />

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete_dialog_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("delete_dialog_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>{t("delete_confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default Extracurriculares;
