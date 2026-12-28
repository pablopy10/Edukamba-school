import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { writeTabSearchParam } from "@/lib/syncTabSearchParam";
import { Search, Plus, Pencil, Trash2, Loader2, CheckCircle2, Wallet, XCircle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { EnrollmentFormDialog, EnrollmentRow } from "@/components/matriculas/EnrollmentFormDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useParentChildren } from "@/hooks/useParentChildren";
import { useAuth } from "@/hooks/useAuth";
import { useUserRole } from "@/hooks/useUserRole";
import { useHomeroomStudentIds } from "@/hooks/useHomeroomStudentIds";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { PageLoadingSkeleton } from "@/components/dashboard/PageLoadingSkeleton";
import { NativeMobileFabPortal } from "@/components/dashboard/NativeMobileFabPortal";
import { isMobileAppExperience, showPageKpiCards, NATIVE_MOBILE_FAB_BUTTON_CLASSNAME } from "@/lib/nativeApp";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApplicationsPanel } from "@/components/matriculas/ApplicationsPanel";
import { BatchPromotePanel } from "@/components/matriculas/BatchPromotePanel";
import { PagamentosFinanceHub } from "@/pages/Pagamentos";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import { intlLocaleTagFromLng } from "@/lib/intlLocale";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";

type EnrollmentFeeStatus = "paid" | "pending" | "none";
type MatriculasTab = "lista" | "candidaturas" | "promocao" | "cobrancas";
type BulkEnrollmentStatus = "ACTIVE" | "PENDING" | "CANCELLED";

type Opt = { id: string; name: string };
type YearOpt = { id: string; label: string; is_active: boolean | null };

const avatarStyles: Record<string, string> = {
  lilac: "bg-pastel-lilac text-pastel-lilac-foreground",
  blue: "bg-pastel-blue text-pastel-blue-foreground",
  yellow: "bg-pastel-yellow text-pastel-yellow-foreground",
  green: "bg-pastel-green text-pastel-green-foreground",
  pink: "bg-pastel-pink text-pastel-pink-foreground",
};

const statusStyles: Record<string, string> = {
  ACTIVE: "bg-pastel-green text-pastel-green-foreground",
  PENDING: "bg-pastel-yellow text-pastel-yellow-foreground",
  CANCELLED: "bg-pastel-pink text-pastel-pink-foreground",
};

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");

const Matriculas = () => {
  const { t, i18n } = useTranslation("pages");
  const { t: tCommon } = useTranslation("common");
  const localeTag = intlLocaleTagFromLng(i18n.language);
  const native = isMobileAppExperience();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedYearId, schoolId: aySchoolId } = useAcademicYear();
  const { user } = useAuth();
  const { role, loading: roleLoading } = useUserRole();
  const { isParent, childIds, loading: parentLoading } = useParentChildren();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const { ids: homeroomStudentIds, loading: homeroomLoading } = useHomeroomStudentIds(
    schoolId,
    role,
    user?.id ?? null,
  );
  const { canWrite: canWriteMatriculas } = useModuleAccess("matriculas");
  const enrollmentReadOnly = !isParent && !canWriteMatriculas;
  const showStaffEnrollmentFilters = !isParent && !enrollmentReadOnly;
  const allowEnrollmentMutations = isParent || !enrollmentReadOnly;
  const showEnrollmentRowActions = !isParent && !enrollmentReadOnly;
  const canManageChargeRules = !isParent && canValidateSchoolPaymentProofs(role);
  const showChargesTab = isParent || !enrollmentReadOnly;
  const enrollmentTableColSpan = showEnrollmentRowActions ? 8 : 6;
  const [matriculasTab, setMatriculasTab] = useState<MatriculasTab>("lista");
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [feeStatusByEnrollment, setFeeStatusByEnrollment] = useState<Record<string, EnrollmentFeeStatus>>({});
  const [students, setStudents] = useState<Opt[]>([]);
  const [classrooms, setClassrooms] = useState<Opt[]>([]);
  const [years, setYears] = useState<YearOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterClassroom, setFilterClassroom] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterYear, setFilterYear] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [chargesReloadToken, setChargesReloadToken] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EnrollmentRow | null>(null);
  const [deleting, setDeleting] = useState<EnrollmentRow | null>(null);

  const statusLabel = (status: string | null) => {
    const key = status ?? "";
    if (key === "ACTIVE" || key === "PENDING" || key === "CANCELLED") return t(`matriculas.status.${key}`);
    return status ?? "—";
  };

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void (async () => {
      if (aySchoolId) {
        if (!cancelled) setSchoolId(aySchoolId);
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id")
        .eq("id", user.id)
        .maybeSingle();
      if (!cancelled) setSchoolId(effectiveSchoolIdFromProfile(profile));
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, aySchoolId]);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if ((tab === "cobrancas" || tab === "pagamentos") && showChargesTab) {
      setMatriculasTab("cobrancas");
      return;
    }
    if (tab === "candidaturas" && canManageChargeRules) setMatriculasTab("candidaturas");
    else if (tab === "promocao" && canManageChargeRules) setMatriculasTab("promocao");
    else setMatriculasTab("lista");
  }, [searchParams, showChargesTab, canManageChargeRules]);

  useEffect(() => {
    const fromLead = (location.state as {
      fromLead?: {
        parent_name?: string;
        parent_phone?: string;
        student_name?: string;
        desired_grade?: string;
        notes?: string;
      };
    } | null)?.fromLead;
    if (!fromLead || isParent || enrollmentReadOnly) return;
    setEditing(null);
    setFormOpen(true);
    toast({
      title: "Lead → matrícula",
      description: [
        fromLead.student_name || fromLead.parent_name,
        fromLead.desired_grade,
        fromLead.parent_phone,
      ]
        .filter(Boolean)
        .join(" · "),
    });
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state, location.pathname, navigate, isParent, enrollmentReadOnly]);

  const changeMatriculasTab = (v: MatriculasTab) => {
    setMatriculasTab(v);
    writeTabSearchParam(setSearchParams, v);
  };

  const load = async () => {
    if (!schoolId && !isParent) {
      setLoading(false);
      return;
    }
    setLoading(true);
    if (enrollmentReadOnly && homeroomLoading) {
      setLoading(false);
      return;
    }
    let enrollmentsQuery = supabase
      .from("enrollments")
      .select("id, student_id, classroom_id, academic_year_id, status, enrolled_at, students(id, full_name, email, avatar_color), classrooms(id, name), academic_years(id, label)")
      .order("enrolled_at", { ascending: false });
    let classroomsQuery = supabase.from("classrooms").select("id, name").order("name");
    let studentsQuery = supabase.from("students").select("id, full_name").order("full_name");
    if (schoolId) {
      classroomsQuery = classroomsQuery.eq("school_id", schoolId);
      studentsQuery = studentsQuery.eq("school_id", schoolId);
    }
    if (selectedYearId) {
      enrollmentsQuery = enrollmentsQuery.eq("academic_year_id", selectedYearId);
      classroomsQuery = classroomsQuery.eq("academic_year_id", selectedYearId);
    }
    if (isParent) {
      if (childIds.length === 0) {
        setEnrollments([]);
        setFeeStatusByEnrollment({});
        setStudents([]);
        setClassrooms([]);
        setYears([]);
        setLoading(false);
        return;
      }
      enrollmentsQuery = enrollmentsQuery.in("student_id", childIds);
    } else if (enrollmentReadOnly) {
      if (homeroomStudentIds.length === 0) {
        const [{ data: cData }, { data: yData }] = await Promise.all([
          classroomsQuery,
          supabase.from("academic_years").select("id, label, is_active").order("start_date", { ascending: true }),
        ]);
        setEnrollments([]);
        setFeeStatusByEnrollment({});
        setStudents([]);
        setClassrooms((cData ?? []) as Opt[]);
        setYears((yData ?? []) as YearOpt[]);
        setLoading(false);
        return;
      }
      enrollmentsQuery = enrollmentsQuery.in("student_id", homeroomStudentIds);
      studentsQuery = studentsQuery.in("id", homeroomStudentIds);
    }
    const [{ data: eData, error: eErr }, { data: sData }, { data: cData }, { data: yData }] = await Promise.all([
      enrollmentsQuery,
      studentsQuery,
      classroomsQuery,
      supabase.from("academic_years").select("id, label, is_active").order("start_date", { ascending: true }),
    ]);
    if (eErr) {
      toast({
        title: t("matriculas.toast_load_error"),
        description: eErr.message,
        variant: "destructive",
      });
    }
    const enrollmentRows = (eData ?? []) as unknown as EnrollmentRow[];
    setEnrollments(enrollmentRows);
    setStudents(((sData ?? []) as { id: string; full_name: string }[]).map((s) => ({ id: s.id, name: s.full_name })));
    setClassrooms((cData ?? []) as Opt[]);
    setYears((yData ?? []) as YearOpt[]);

    const enrollmentIds = enrollmentRows.map((e) => e.id).filter(Boolean);
    if (enrollmentIds.length === 0) {
      setFeeStatusByEnrollment({});
    } else {
      const { data: feeRows } = await supabase
        .from("enrollment_fees")
        .select("enrollment_id, is_paid")
        .in("enrollment_id", enrollmentIds);
      const next: Record<string, EnrollmentFeeStatus> = {};
      for (const id of enrollmentIds) next[id] = "none";
      for (const fee of feeRows ?? []) {
        const eid = fee.enrollment_id as string | null;
        if (!eid) continue;
        if (fee.is_paid) {
          if (next[eid] !== "pending") next[eid] = "paid";
        } else {
          next[eid] = "pending";
        }
      }
      setFeeStatusByEnrollment(next);
    }
    setLoading(false);
  };

  useEffect(() => {
    setFilterYear(selectedYearId ?? "all");
    if (parentLoading || roleLoading) return;
    if (enrollmentReadOnly && homeroomLoading) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedYearId,
    schoolId,
    parentLoading,
    roleLoading,
    enrollmentReadOnly,
    homeroomLoading,
    isParent,
    childIds.join(","),
    homeroomStudentIds.join(","),
    role,
  ]);

  const filtered = useMemo(() => {
    return enrollments.filter((e) => {
      const name = e.students?.full_name ?? "";
      const email = e.students?.email ?? "";
      const className = e.classrooms?.name ?? "";
      const matchSearch = !search || [name, email, className, e.id].some((f) => f.toLowerCase().includes(search.toLowerCase()));
      const matchClass = filterClassroom === "all" || e.classroom_id === filterClassroom;
      const matchStatus = filterStatus === "all" || (e.status ?? "") === filterStatus;
      const matchYear = filterYear === "all" || e.academic_year_id === filterYear;
      return matchSearch && matchClass && matchStatus && matchYear;
    });
  }, [enrollments, search, filterClassroom, filterStatus, filterYear]);

  const resetKey = [search, filterClassroom, filterStatus, filterYear].join("|");
  const { paged, pageFrom, pageTo, page, totalPages, goPrev, goNext, canPrev, canNext } =
    useClientPagination(filtered, resetKey);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [resetKey]);

  const goToCharges = () => {
    if (showChargesTab) changeMatriculasTab("cobrancas");
    else navigate("/financeiro/cobrancas?origem=matriculas");
  };

  const feeBadge = (enrollmentId: string) => {
    const status = feeStatusByEnrollment[enrollmentId] ?? "none";
    if (status === "paid") {
      return (
        <span className="inline-flex items-center rounded-full bg-pastel-green/70 px-2.5 py-1 text-xs font-medium text-pastel-green-foreground">
          {t("matriculas.fee_paid")}
        </span>
      );
    }
    if (status === "pending") {
      return (
        <button
          type="button"
          onClick={goToCharges}
          className={cn(
            "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium hover:opacity-90",
            isParent
              ? "bg-pastel-pink/80 text-pastel-pink-foreground"
              : "bg-pastel-yellow/70 text-pastel-yellow-foreground",
          )}
          title={t("matriculas.fee_goto_charges")}
        >
          {isParent || !native ? t("matriculas.fee_missing") : t("matriculas.fee_pending")}
        </button>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
        {t("matriculas.fee_none")}
      </span>
    );
  };

  const toggleSelected = (id: string, on: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const pageIds = useMemo(() => paged.map((e) => e.id), [paged]);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));

  const toggleSelectPage = (on: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (on) pageIds.forEach((id) => next.add(id));
      else pageIds.forEach((id) => next.delete(id));
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filtered.map((e) => e.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const applyBulkStatus = async (status: BulkEnrollmentStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    const { error } = await supabase.from("enrollments").update({ status }).in("id", ids);
    setBulkBusy(false);
    if (error) {
      toast({
        title: t("matriculas.toast_bulk_status_error"),
        description: error.message,
        variant: "destructive",
      });
      return;
    }
    toast({
      title: t("matriculas.toast_bulk_status_ok", {
        count: ids.length,
        status: statusLabel(status),
      }),
    });
    clearSelection();
    await load();
    if (status === "ACTIVE") setChargesReloadToken((n) => n + 1);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    const { error } = await supabase.from("enrollments").delete().eq("id", deleting.id);
    if (error) {
      toast({ title: t("matriculas.toast_delete_error"), description: error.message, variant: "destructive" });
    } else {
      toast({ title: t("matriculas.toast_removed_title") });
      setDeleting(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleting.id);
        return next;
      });
      load();
    }
  };

  const stats = useMemo(() => ({
    total: enrollments.length,
    confirmed: enrollments.filter((e) => e.status === "ACTIVE").length,
    pending: enrollments.filter((e) => e.status === "PENDING").length,
    cancelled: enrollments.filter((e) => e.status === "CANCELLED").length,
  }), [enrollments]);

  const filtersActive = filterClassroom !== "all" || filterStatus !== "all" || filterYear !== "all";

  if (parentLoading || roleLoading || (enrollmentReadOnly && homeroomLoading))
    return <PageLoadingSkeleton />;

  const renderEnrollmentCard = (e: EnrollmentRow) => {
    const name = e.students?.full_name ?? "—";
    const initials = initialsOf(name) || "??";
    const color = (e.students?.avatar_color as string) || "blue";
    const st = e.status ?? "ACTIVE";
    const selected = selectedIds.has(e.id);
    return (
      <div
        key={e.id}
        className={cn(
          "rounded-2xl border border-border bg-background p-4 shadow-soft transition-colors hover:bg-muted/30",
          selected && "border-primary/40 bg-primary/5",
        )}
      >
        <div className="flex gap-3">
          {showEnrollmentRowActions ? (
            <Checkbox
              className="mt-1"
              checked={selected}
              onCheckedChange={(v) => toggleSelected(e.id, v === true)}
              aria-label={t("matriculas.aria_select_row", { name })}
            />
          ) : null}
          <div className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold", avatarStyles[color] ?? avatarStyles.blue)}>
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            {e.students?.id ? (
              <Link to={`/alunos/${e.students.id}`} className="font-semibold text-foreground transition-colors hover:text-pastel-blue-foreground hover:underline">
                {name}
              </Link>
            ) : (
              <p className="font-semibold text-foreground">{name}</p>
            )}
            <p className="mt-0.5 text-sm text-muted-foreground">{e.students?.email ?? ""}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("matriculas.tag_classroom")} {e.classrooms?.name ?? "—"}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("matriculas.tag_year_label")} {e.academic_years?.label ?? "—"}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("matriculas.tag_enrolled_date")}{" "}
                {e.enrolled_at ? new Date(e.enrolled_at).toLocaleDateString(localeTag) : "—"}
              </span>
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", statusStyles[st] ?? "bg-muted text-foreground")}>
                <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
                {statusLabel(st)}
              </span>
              {feeBadge(e.id)}
            </div>
          </div>
          {showEnrollmentRowActions ? (
            <div className="flex shrink-0 flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  setEditing(e);
                  setFormOpen(true);
                }}
                title={t("shared.edit")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-yellow/50 hover:text-pastel-yellow-foreground"
              >
                <Pencil className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setDeleting(e)}
                title={t("shared.delete")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-pink/50 hover:text-pastel-pink-foreground"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        className={cn(
          "flex flex-col gap-6",
          native &&
            allowEnrollmentMutations &&
            matriculasTab === "lista" &&
            "relative pb-28",
        )}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{tCommon("nav.enrollments")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("matriculas.page_subtitle")}</p>
            {enrollmentReadOnly ? (
              <p className="mt-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                {t("matriculas.banner_homeroom_teacher")}
              </p>
            ) : null}
          </div>
          {!native && allowEnrollmentMutations && matriculasTab === "lista" && (
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="gap-2"
            >
              <Plus className="h-4 w-4" />
              {isParent ? t("matriculas.btn_renew_guardian") : t("matriculas.btn_new")}
            </Button>
          )}
        </div>

        <Tabs value={matriculasTab} onValueChange={(v) => changeMatriculasTab(v as MatriculasTab)} className="w-full">
          {(canManageChargeRules || showChargesTab) && (
            <TabsList className="flex h-auto w-full flex-wrap gap-1">
              <TabsTrigger value="lista">{t("matriculas.tab_list")}</TabsTrigger>
              {canManageChargeRules && <TabsTrigger value="candidaturas">Pré-inscrições</TabsTrigger>}
              {canManageChargeRules && <TabsTrigger value="promocao">Promoção em lote</TabsTrigger>}
              {showChargesTab && (
                <TabsTrigger value="cobrancas">
                  <Wallet className="mr-2 h-4 w-4" />
                  {t("matriculas.tab_payments")}
                </TabsTrigger>
              )}
            </TabsList>
          )}

          <TabsContent value="lista" className="mt-4 border-0 bg-transparent p-0 shadow-none">
            <div className="flex flex-col gap-6">
              <div className={cn("flex flex-col gap-4", native ? "" : "sm:flex-row sm:items-center sm:justify-between")}>
                <div className={cn("flex flex-wrap items-center gap-3", native && "w-full")}>
                  <div className={cn("relative", native ? "min-w-0 flex-1" : "")}>
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      type="text"
                      placeholder={t("matriculas.search_placeholder")}
                      className={cn(
                        "h-11 rounded-full border border-border bg-card pl-11 pr-4 text-sm shadow-soft outline-none transition-[var(--transition-smooth)] focus:border-primary focus:ring-2 focus:ring-primary/20",
                        native ? "w-full min-w-0" : "w-72",
                      )}
                    />
                  </div>
                </div>
              </div>

              {/* Filters */}
              {showStaffEnrollmentFilters && (
                <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-card p-4 shadow-card">
                  <div className={cn("min-w-[180px] flex-1", native && "min-w-0 w-full")}>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">{t("matriculas.filter_class")}</label>
                    <Select value={filterClassroom} onValueChange={setFilterClassroom}>
                      <SelectTrigger className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("matriculas.all_option")}</SelectItem>
                        {classrooms.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-[160px]">
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">{t("matriculas.filter_status")}</label>
                    <Select value={filterStatus} onValueChange={setFilterStatus}>
                      <SelectTrigger className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("matriculas.all_option")}</SelectItem>
                        <SelectItem value="ACTIVE">{t("matriculas.status.ACTIVE")}</SelectItem>
                        <SelectItem value="PENDING">{t("matriculas.status.PENDING")}</SelectItem>
                        <SelectItem value="CANCELLED">{t("matriculas.status.CANCELLED")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-[180px]">
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">{t("matriculas.filter_academic_year")}</label>
                    <Select value={filterYear} onValueChange={setFilterYear}>
                      <SelectTrigger className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("matriculas.all_option")}</SelectItem>
                        {years.map((y) => (
                          <SelectItem key={y.id} value={y.id}>
                            {y.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterClassroom("all");
                        setFilterStatus("all");
                        setFilterYear("all");
                      }}
                      className="h-10 rounded-md border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:bg-muted"
                    >
                      {t("matriculas.clear_filters")}
                    </button>
                  )}
                </div>
              )}

              {showStaffEnrollmentFilters && showPageKpiCards() && (
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[
                    {
                      label: t("matriculas.kpi_total"),
                      value: String(stats.total),
                      color: "bg-pastel-blue text-pastel-blue-foreground",
                    },
                    {
                      label: t("matriculas.kpi_confirmed"),
                      value: String(stats.confirmed),
                      color: "bg-pastel-green text-pastel-green-foreground",
                    },
                    {
                      label: t("matriculas.kpi_pending"),
                      value: String(stats.pending),
                      color: "bg-pastel-yellow text-pastel-yellow-foreground",
                    },
                    {
                      label: t("matriculas.kpi_cancelled"),
                      value: String(stats.cancelled),
                      color: "bg-pastel-pink text-pastel-pink-foreground",
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-2xl bg-card p-5 shadow-card">
                      <span className={cn("inline-block rounded-full px-3 py-1 text-xs font-medium", stat.color)}>
                        {stat.label}
                      </span>
                      <p className="mt-3 text-3xl font-bold text-foreground">{stat.value}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl bg-card shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
                  <h2 className="text-lg font-bold text-foreground">
                    {isParent ? t("matriculas.list_parent_history") : t("matriculas.list_staff")}
                  </h2>
                  {showEnrollmentRowActions && selectedIds.size > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        {t("matriculas.selected_count", { count: selectedIds.size })}
                      </span>
                      {selectedIds.size < filtered.length ? (
                        <Button type="button" variant="ghost" size="sm" onClick={selectAllFiltered}>
                          {t("matriculas.select_all", { count: filtered.length })}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        className="gap-1"
                        disabled={bulkBusy}
                        onClick={() => void applyBulkStatus("ACTIVE")}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {t("matriculas.bulk_confirm")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        disabled={bulkBusy}
                        onClick={() => void applyBulkStatus("PENDING")}
                      >
                        <Clock className="h-4 w-4" />
                        {t("matriculas.bulk_pending")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        disabled={bulkBusy}
                        onClick={() => void applyBulkStatus("CANCELLED")}
                      >
                        <XCircle className="h-4 w-4" />
                        {t("matriculas.bulk_cancel")}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={clearSelection}>
                        {t("matriculas.clear_selection")}
                      </Button>
                    </div>
                  ) : null}
                </div>

                {native ? (
                  <div className="flex flex-col gap-3 p-4">
                    {loading && (
                      <div className="flex justify-center py-12 text-muted-foreground">
                        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
                      </div>
                    )}
                    {!loading && filtered.length === 0 && (
                      <p className="py-10 text-center text-sm text-muted-foreground">{t("matriculas.empty_list")}</p>
                    )}
                    {!loading && paged.map(renderEnrollmentCard)}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-pastel-blue/40 text-left text-xs uppercase tracking-wider text-pastel-blue-foreground">
                          {showEnrollmentRowActions ? (
                            <th className="w-10 py-4 pl-5 pr-2">
                              <Checkbox
                                checked={allPageSelected ? true : somePageSelected ? "indeterminate" : false}
                                onCheckedChange={(v) => toggleSelectPage(v === true)}
                                aria-label={t("matriculas.select_all", { count: pageIds.length })}
                                disabled={loading || pageIds.length === 0}
                              />
                            </th>
                          ) : null}
                          <th className={cn("py-4 pr-4 font-semibold", !showEnrollmentRowActions && "pl-5")}>
                            {tCommon("nav.students")}
                          </th>
                          <th className="py-4 pr-4 font-semibold">{t("matriculas.col_class")}</th>
                          <th className="py-4 pr-4 font-semibold">{t("matriculas.col_year")}</th>
                          <th className="py-4 pr-4 font-semibold">{t("matriculas.col_date")}</th>
                          <th className="py-4 pr-4 font-semibold">{t("matriculas.col_status")}</th>
                          <th className="py-4 pr-4 font-semibold">{t("matriculas.col_fee")}</th>
                          {showEnrollmentRowActions && (
                            <th className="py-4 pr-5 text-right font-semibold">{t("shared.actions")}</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {loading && (
                          <tr>
                            <td colSpan={enrollmentTableColSpan} className="py-10 text-center text-muted-foreground">
                              <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                            </td>
                          </tr>
                        )}
                        {!loading && filtered.length === 0 && (
                          <tr>
                            <td colSpan={enrollmentTableColSpan} className="py-10 text-center text-muted-foreground">
                              {t("matriculas.empty_list")}
                            </td>
                          </tr>
                        )}
                        {!loading &&
                          paged.map((e) => {
                            const name = e.students?.full_name ?? "—";
                            const initials = initialsOf(name) || "??";
                            const color = (e.students?.avatar_color as string) || "blue";
                            const st = e.status ?? "ACTIVE";
                            const selected = selectedIds.has(e.id);
                            return (
                              <tr
                                key={e.id}
                                className={cn(
                                  "border-b border-border last:border-0 transition-colors hover:bg-muted/40",
                                  selected && "bg-primary/5",
                                )}
                              >
                                {showEnrollmentRowActions ? (
                                  <td className="py-4 pl-5 pr-2">
                                    <Checkbox
                                      checked={selected}
                                      onCheckedChange={(v) => toggleSelected(e.id, v === true)}
                                      aria-label={t("matriculas.aria_select_row", { name })}
                                    />
                                  </td>
                                ) : null}
                                <td className={cn("py-4 pr-4", !showEnrollmentRowActions && "pl-5")}>
                                  <div className="flex items-center gap-3">
                                    <div
                                      className={cn(
                                        "flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold",
                                        avatarStyles[color] ?? avatarStyles.blue,
                                      )}
                                    >
                                      {initials}
                                    </div>
                                    <div>
                                      {e.students?.id ? (
                                        <Link
                                          to={`/alunos/${e.students.id}`}
                                          className="font-semibold text-foreground transition-colors hover:text-pastel-blue-foreground hover:underline"
                                        >
                                          {name}
                                        </Link>
                                      ) : (
                                        <p className="font-semibold text-foreground">{name}</p>
                                      )}
                                      <p className="text-xs text-muted-foreground">{e.students?.email ?? ""}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-4 pr-4">
                                  <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
                                    {e.classrooms?.name ?? "—"}
                                  </span>
                                </td>
                                <td className="py-4 pr-4 text-foreground">{e.academic_years?.label ?? "—"}</td>
                                <td className="py-4 pr-4 text-muted-foreground">
                                  {e.enrolled_at ? new Date(e.enrolled_at).toLocaleDateString(localeTag) : "—"}
                                </td>
                                <td className="py-4 pr-4">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium",
                                      statusStyles[st] ?? "bg-muted text-foreground",
                                    )}
                                  >
                                    <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
                                    {statusLabel(st)}
                                  </span>
                                </td>
                                <td className="py-4 pr-4">{feeBadge(e.id)}</td>
                                {showEnrollmentRowActions && (
                                  <td className="py-4 pr-5">
                                    <div className="flex items-center justify-end gap-1">
                                      <button
                                        onClick={() => {
                                          setEditing(e);
                                          setFormOpen(true);
                                        }}
                                        title={t("shared.edit")}
                                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-yellow/50 hover:text-pastel-yellow-foreground"
                                      >
                                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                                      </button>
                                      <button
                                        onClick={() => setDeleting(e)}
                                        title={t("shared.delete")}
                                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-pink/50 hover:text-pastel-pink-foreground"
                                      >
                                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}

                <ListPaginationFooter
                  pageFrom={pageFrom}
                  pageTo={pageTo}
                  total={filtered.length}
                  currentPage={page}
                  totalPages={totalPages}
                  onPrev={goPrev}
                  onNext={goNext}
                  canPrev={canPrev}
                  canNext={canNext}
                  disabled={loading}
                />
              </div>
            </div>
          </TabsContent>

          {canManageChargeRules && (
            <>
              <TabsContent value="candidaturas" className="mt-4 border-0 bg-transparent p-0 shadow-none">
                <ApplicationsPanel schoolId={schoolId} />
              </TabsContent>
              <TabsContent value="promocao" className="mt-4 border-0 bg-transparent p-0 shadow-none">
                <BatchPromotePanel schoolId={schoolId} />
              </TabsContent>
            </>
          )}

          {showChargesTab && (
            <TabsContent value="cobrancas" className="mt-4 border-0 bg-transparent p-0 shadow-none">
              <p className="mb-4 text-sm text-muted-foreground">
                {isParent ? t("matriculas.charges_tab_hint_parent") : t("matriculas.charges_tab_hint")}
              </p>
              <PagamentosFinanceHub
                financePage="enrollmentCharges"
                hidePageChrome
                reloadToken={chargesReloadToken}
              />
            </TabsContent>
          )}
        </Tabs>

        {native && allowEnrollmentMutations && matriculasTab === "lista" && (
          <NativeMobileFabPortal>
            <Button
              type="button"
              size="icon"
              className={NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
              aria-label={isParent ? t("matriculas.fab_renew") : t("matriculas.fab_new")}
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="h-6 w-6" />
            </Button>
          </NativeMobileFabPortal>
        )}
      </div>

      <EnrollmentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        students={students}
        classrooms={classrooms}
        years={years}
        enrollment={editing}
        onSaved={() => {
          void load();
          setChargesReloadToken((n) => n + 1);
        }}
        onViewCharges={goToCharges}
        schoolId={schoolId}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("matriculas.delete_dialog_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("matriculas.delete_intro")}{" "}
              <strong>{deleting?.students?.full_name}</strong>
              {t("matriculas.delete_suffix")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("shared.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("matriculas.delete_confirm_action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default Matriculas;