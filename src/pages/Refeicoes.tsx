import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { writeTabSearchParam } from "@/lib/syncTabSearchParam";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Utensils, Plus, Pencil, Trash2, Users, FileSignature, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { NativeMobileFabPortal } from "@/components/dashboard/NativeMobileFabPortal";
import { isMobileAppExperience, NATIVE_MOBILE_FAB_BUTTON_CLASSNAME, NATIVE_MOBILE_FAB_LABELED_BUTTON_CLASSNAME } from "@/lib/nativeApp";
import { NativePageHeader, NATIVE_TAB_LIST_CLASSNAME } from "@/components/native/NativePageChrome";
import { cn } from "@/lib/utils";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { useParentChildren } from "@/hooks/useParentChildren";
import {
  DomainChargeRulesPanel,
  type DomainChargeRulesPanelHandle,
} from "@/components/finance/DomainChargeRulesPanel";
import { PagamentosFinanceHub } from "@/pages/Pagamentos";
import { useHomeroomStudentIds } from "@/hooks/useHomeroomStudentIds";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { ModuleAuthorizationsPanel } from "@/components/authorizations/ModuleAuthorizationsPanel";
import { useAcademicYear } from "@/context/AcademicYearContext";

type MealTab = "planos" | "inscricoes" | "regras" | "autorizacoes" | "cobrancas";
type EnrollmentFeeStatus = "paid" | "pending" | "none";

type MealProgramRow = {
  id: string;
  school_id: string;
  name: string;
  academic_year_id: string | null;
  default_monthly_fee: number;
  is_active: boolean;
};

type MealEnrollmentRow = {
  id: string;
  meal_program_id: string;
  student_id: string;
  school_id: string;
  status: string;
  start_date: string;
  end_date: string | null;
  monthly_fee_override: number | null;
  notes: string | null;
  student?: { full_name: string; classroom_id: string | null };
  meal_program?: { name: string; academic_year_id?: string | null } | null;
};

const Refeicoes = () => {
  const { t } = useTranslation("pages", { keyPrefix: "refeicoes" });
  const { t: tRules } = useTranslation("pages", { keyPrefix: "domain_charge_rules" });
  const [searchParams, setSearchParams] = useSearchParams();
  const native = isMobileAppExperience();
  const rulesPanelRef = useRef<DomainChargeRulesPanelHandle>(null);
  const { selectedYearId, schoolId: aySchoolId } = useAcademicYear();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [programs, setPrograms] = useState<MealProgramRow[]>([]);
  const [years, setYears] = useState<Array<{ id: string; label: string; is_active: boolean | null }>>([]);
  const [enrollments, setEnrollments] = useState<MealEnrollmentRow[]>([]);
  const [students, setStudents] = useState<Array<{ id: string; full_name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<MealTab>("inscricoes");
  const [programsWithRules, setProgramsWithRules] = useState<Set<string>>(() => new Set());
  const [enrollmentFeeStatus, setEnrollmentFeeStatus] = useState<Record<string, EnrollmentFeeStatus>>({});

  const [progOpen, setProgOpen] = useState(false);
  const [editProg, setEditProg] = useState<MealProgramRow | null>(null);
  const [deleteProgId, setDeleteProgId] = useState<string | null>(null);
  const [progForm, setProgForm] = useState({
    name: "",
    academic_year_id: "",
    is_active: true,
  });

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [editEnroll, setEditEnroll] = useState<MealEnrollmentRow | null>(null);
  const [deleteEnrollId, setDeleteEnrollId] = useState<string | null>(null);
  const [enrollForm, setEnrollForm] = useState({
    student_id: "",
    meal_program_id: "",
    notes: "",
    status: "ACTIVE",
  });

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id, role")
        .eq("id", user.id)
        .maybeSingle();
      const sid = aySchoolId || effectiveSchoolIdFromProfile(profile);
      if (sid) {
        setSchoolId(sid);
        setRole(profile?.role ?? null);
      }
    };
    void init();
  }, [aySchoolId]);

  const isParent = role === "PARENT";
  const canManageMealFinance = canValidateSchoolPaymentProofs(role);
  const canManageChargeRules = !isParent && canManageMealFinance;
  const { canWrite: canWriteRefeicoes } = useModuleAccess("refeicoes");
  const canManageAuthorizations = canWriteRefeicoes;
  const canDeleteEnrollment = role === "ADMIN" || role === "SUPER_ADMIN";
  /** Gestão + encarregados/professores (inscrição na aba Inscrições). */
  const canEnroll =
    role === "TEACHER" || isParent || canWriteRefeicoes || canManageMealFinance;
  const { childIds } = useParentChildren();
  const { ids: homeroomStudentIds } = useHomeroomStudentIds(schoolId, role, userId);

  useEffect(() => {
    const q = (searchParams.get("tab") || "").toLowerCase();
    if (q === "cobrancas" || q === "pagamentos") setTab("cobrancas");
    else if (q === "autorizacoes") setTab("autorizacoes");
    else if (q === "planos" && canManageMealFinance) setTab("planos");
    else if (q === "regras" && canManageChargeRules) setTab("regras");
    else if (q === "inscricoes") setTab("inscricoes");
  }, [searchParams, canManageMealFinance, canManageChargeRules]);

  useEffect(() => {
    if (tab === "regras" && !canManageChargeRules) setTab("inscricoes");
    if (tab === "planos" && !canManageMealFinance) setTab("inscricoes");
  }, [tab, canManageChargeRules, canManageMealFinance]);

  const changeMealTab = (v: MealTab) => {
    setTab(v);
    writeTabSearchParam(setSearchParams, v);
  };

  const loadAll = async () => {
    if (!schoolId) return;
    setLoading(true);
    let programsQuery = supabase.from("meal_programs").select("*").eq("school_id", schoolId).order("name");
    if (selectedYearId) {
      programsQuery = programsQuery.or(`academic_year_id.eq.${selectedYearId},academic_year_id.is.null`);
    }
    const [yRes, pRes, eRes, sRes, rulesRes] = await Promise.all([
      supabase.from("academic_years").select("id, label, is_active").eq("school_id", schoolId).order("start_date", { ascending: true }),
      programsQuery,
      supabase
        .from("meal_enrollments")
        .select("*, student:students(full_name, classroom_id), meal_program:meal_programs(name, academic_year_id)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false }),
      supabase.from("students").select("id, full_name").eq("school_id", schoolId).order("full_name"),
      supabase.from("meal_charge_rules").select("meal_program_id").eq("school_id", schoolId),
    ]);
    const programRows = (pRes.data ?? []) as MealProgramRow[];
    const programIds = new Set(programRows.map((p) => p.id));
    let enrollRows = (eRes.data ?? []) as MealEnrollmentRow[];
    if (selectedYearId) {
      enrollRows = enrollRows.filter((e) => {
        const pid = e.meal_program_id;
        if (programIds.has(pid)) return true;
        const ay = e.meal_program?.academic_year_id;
        return ay == null || ay === selectedYearId;
      });
    }
    setYears((yRes.data ?? []) as typeof years);
    setPrograms(programRows);
    setEnrollments(enrollRows);
    setStudents((sRes.data ?? []) as Array<{ id: string; full_name: string }>);
    setProgramsWithRules(new Set((rulesRes.data ?? []).map((r) => r.meal_program_id).filter(Boolean)));

    if (enrollRows.length > 0) {
      const enrollIds = enrollRows.map((row) => row.id);
      const { data: fees } = await supabase
        .from("meal_fees")
        .select("enrollment_id, is_paid")
        .in("enrollment_id", enrollIds);
      const statusMap: Record<string, EnrollmentFeeStatus> = {};
      for (const row of enrollRows) {
        const matches = (fees ?? []).filter((f) => f.enrollment_id === row.id);
        if (matches.length === 0) statusMap[row.id] = "none";
        else if (matches.every((f) => f.is_paid)) statusMap[row.id] = "paid";
        else statusMap[row.id] = "pending";
      }
      setEnrollmentFeeStatus(statusMap);
    } else {
      setEnrollmentFeeStatus({});
    }
    setLoading(false);
  };

  useEffect(() => {
    if (schoolId) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, selectedYearId]);

  const visibleEnrollments = useMemo(() => {
    let list = enrollments;
    if (isParent) list = list.filter((e) => childIds.includes(e.student_id));
    if (role === "TEACHER") {
      if (homeroomStudentIds.length === 0) return [];
      list = list.filter((e) => homeroomStudentIds.includes(e.student_id));
    }
    return list;
  }, [enrollments, isParent, childIds, role, homeroomStudentIds]);

  const enrollPage = useClientPagination(visibleEnrollments, "meal-enrollments");

  const enrollStudentOptions = useMemo(() => {
    if (isParent) return students.filter((s) => childIds.includes(s.id));
    if (role === "TEACHER") return students.filter((s) => homeroomStudentIds.includes(s.id));
    return students;
  }, [students, isParent, childIds, role, homeroomStudentIds]);

  const openNewProgram = () => {
    setEditProg(null);
    setProgForm({
      name: "",
      academic_year_id: selectedYearId ?? "",
      is_active: true,
    });
    setProgOpen(true);
  };

  const openEditProgram = (p: MealProgramRow) => {
    setEditProg(p);
    setProgForm({
      name: p.name,
      academic_year_id: p.academic_year_id ?? "",
      is_active: p.is_active,
    });
    setProgOpen(true);
  };

  const saveProgram = async () => {
    if (!canManageMealFinance) return;
    if (!schoolId || !progForm.name.trim()) {
      toast.error(t("toast_program_name"));
      return;
    }
    const payload = {
      school_id: schoolId,
      name: progForm.name.trim(),
      academic_year_id: progForm.academic_year_id.trim() || null,
      default_monthly_fee: 0,
      is_active: progForm.is_active,
    };
    if (editProg) {
      const { error } = await supabase.from("meal_programs").update(payload).eq("id", editProg.id);
      if (error) toast.error(error.message);
      else toast.success(t("toast_program_updated"));
    } else {
      const { error } = await supabase.from("meal_programs").insert(payload);
      if (error) toast.error(error.message);
      else toast.success(t("toast_program_created"));
    }
    setProgOpen(false);
    loadAll();
  };

  const handleDeleteProgram = async () => {
    if (!deleteProgId) return;
    const { error } = await supabase.from("meal_programs").delete().eq("id", deleteProgId);
    if (error) toast.error(error.message);
    else toast.success(t("toast_program_removed"));
    setDeleteProgId(null);
    loadAll();
  };

  const openNewEnroll = () => {
    if (programs.length === 0) {
      toast.error(t("toast_need_plan_before_enroll"));
      if (canManageMealFinance) changeMealTab("planos");
      return;
    }
    setEditEnroll(null);
    setEnrollForm({
      student_id: "",
      meal_program_id: programs[0]?.id ?? "",
      notes: "",
      status: "ACTIVE",
    });
    setEnrollOpen(true);
  };

  const openEditEnroll = (e: MealEnrollmentRow) => {
    setEditEnroll(e);
    setEnrollForm({
      student_id: e.student_id,
      meal_program_id: e.meal_program_id,
      notes: e.notes ?? "",
      status: e.status || "ACTIVE",
    });
    setEnrollOpen(true);
  };

  const saveEnrollment = async () => {
    if (!schoolId || !enrollForm.student_id || !enrollForm.meal_program_id) {
      toast.error(t("toast_select_student_plan"));
      return;
    }
    const row = {
      school_id: schoolId,
      student_id: enrollForm.student_id,
      meal_program_id: enrollForm.meal_program_id,
      start_date: editEnroll?.start_date ?? new Date().toISOString().slice(0, 10),
      end_date: null,
      monthly_fee_override: null,
      notes: enrollForm.notes.trim() || null,
      status: enrollForm.status,
    };
    if (editEnroll) {
      const { error } = await supabase.from("meal_enrollments").update(row).eq("id", editEnroll.id);
      if (error) toast.error(error.message);
      else toast.success(t("toast_enrollment_updated"));
    } else {
      const { error } = await supabase.from("meal_enrollments").insert(row);
      if (error) toast.error(error.message);
      else toast.success(t("toast_enrollment_created"));
    }
    setEnrollOpen(false);
    loadAll();
  };

  const handleDeleteEnroll = async () => {
    if (!deleteEnrollId) return;
    const { error } = await supabase.from("meal_enrollments").delete().eq("id", deleteEnrollId);
    if (error) toast.error(error.message);
    else toast.success(t("toast_enrollment_removed"));
    setDeleteEnrollId(null);
    loadAll();
  };

  const enrollmentColSpan = 6;

  return (
    <>
      <div
        className={cn(
          "flex flex-col gap-6",
          native && canEnroll && tab === "inscricoes" && "relative pb-28",
        )}
      >
        {native ? (
          <NativePageHeader title={t("title")} subtitle={t("subtitle_native")} />
        ) : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight text-foreground">
              <Utensils className="h-8 w-8 text-primary" />
              {t("title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("subtitle")}
            </p>
          </div>
          {canManageMealFinance && !native && tab === "planos" && (
            <Button onClick={openNewProgram}>
              <Plus className="mr-2 h-4 w-4" /> {t("new_program")}
            </Button>
          )}
          {canEnroll && !native && tab === "inscricoes" && (
            <Button
              onClick={openNewEnroll}
              title={programs.length === 0 ? t("enroll_disabled_no_plans") : undefined}
            >
              <Plus className="mr-2 h-4 w-4" /> {t("enroll_student")}
            </Button>
          )}
          {canManageChargeRules && !native && tab === "regras" && (
            <Button onClick={() => rulesPanelRef.current?.openNew()}>
              <Plus className="mr-2 h-4 w-4" /> {tRules("new_rule")}
            </Button>
          )}
        </div>
        )}

        <Tabs value={tab} onValueChange={(v) => changeMealTab(v as MealTab)} className="w-full">
          <TabsList className={cn("flex h-auto w-full flex-wrap gap-1", native && NATIVE_TAB_LIST_CLASSNAME)}>
            {canManageMealFinance && <TabsTrigger value="planos">{t("tab_plans")}</TabsTrigger>}
            <TabsTrigger value="inscricoes">
              <Users className="mr-2 h-4 w-4" />
              {t("tab_enrollments")}
            </TabsTrigger>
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

          {canManageMealFinance && (
            <TabsContent value="planos" className="mt-4">
              <Card className="p-4">
                <div>
                  <h2 className="text-lg font-semibold">{t("programs_title")}</h2>
                  <p className="text-sm text-muted-foreground">{t("programs_hint")}</p>
                </div>
                {loading ? (
                  <p className="mt-4 text-sm text-muted-foreground">{t("loading")}</p>
                ) : programs.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">{t("no_programs")}</p>
                ) : native ? (
                  <div className="mt-4 flex flex-col gap-3">
                    {programs.map((p) => {
                      const hasRule = programsWithRules.has(p.id);
                      return (
                        <div key={p.id} className="rounded-2xl border border-border/70 bg-background p-3 shadow-card">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">{p.name}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {p.is_active ? t("status_active") : t("status_inactive")}
                                {" · "}
                                {hasRule ? t("billing_mode_rules") : t("billing_mode_none")}
                              </p>
                            </div>
                            <div className="flex shrink-0 gap-1">
                              <Button size="sm" variant="ghost" onClick={() => openEditProgram(p)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleteProgId(p.id)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <Table className="mt-4">
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("col_name")}</TableHead>
                        <TableHead>{t("col_status")}</TableHead>
                        <TableHead>{t("col_fee")}</TableHead>
                        <TableHead className="text-right">{t("col_actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {programs.map((p) => {
                        const hasRule = programsWithRules.has(p.id);
                        return (
                          <TableRow key={p.id}>
                            <TableCell className="font-medium">{p.name}</TableCell>
                            <TableCell>
                              <Badge variant={p.is_active ? "default" : "secondary"}>
                                {p.is_active ? t("status_active") : t("status_inactive")}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {hasRule ? (
                                <span className="inline-flex rounded-md bg-pastel-blue/40 px-2 py-0.5 text-[10px] font-semibold text-pastel-blue-foreground">
                                  {t("billing_mode_rules")}
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">{t("billing_mode_none")}</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button size="sm" variant="ghost" onClick={() => openEditProgram(p)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleteProgId(p.id)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </TabsContent>
          )}

          {canManageChargeRules && (
            <TabsContent value="regras" className="mt-4">
              <DomainChargeRulesPanel
                ref={rulesPanelRef}
                variant="meal"
                schoolId={schoolId}
                role={role}
                hideCreateButton
              />
            </TabsContent>
          )}

          <TabsContent value="inscricoes" className="mt-4">
            {role === "TEACHER" && homeroomStudentIds.length === 0 && (
              <p className="mb-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                {t("teacher_homeroom_hint")}
              </p>
            )}
            {programs.length === 0 && (
              <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
                {canManageMealFinance ? t("enroll_need_plan_staff") : t("enroll_need_plan_user")}
                {canManageMealFinance && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                      onClick={() => changeMealTab("planos")}
                    >
                      {t("tab_plans")}
                    </button>
                  </>
                )}
              </p>
            )}
            <div className="mb-4">
              <h2 className="text-lg font-semibold">{t("enrollments_title")}</h2>
            </div>
            {loading ? (
              <p className="text-muted-foreground">{t("loading")}</p>
            ) : native ? (
              <div className="space-y-4">
                <div className="grid gap-4">
                  {visibleEnrollments.length === 0 ? (
                    <Card className="p-8 text-center text-muted-foreground">{t("no_enrollments")}</Card>
                  ) : (
                    enrollPage.paged.map((e) => {
                      const feeSt = enrollmentFeeStatus[e.id] ?? "none";
                      return (
                        <Card key={e.id} className="flex flex-col gap-3 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-lg font-semibold">{e.student?.full_name ?? t("em_dash")}</h3>
                              <p className="text-sm text-muted-foreground">{e.meal_program?.name ?? t("em_dash")}</p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <Badge variant={e.status === "ACTIVE" ? "default" : "secondary"}>
                                {e.status === "ACTIVE" ? t("status_active") : e.status}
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
                          <p className="text-sm">
                            <span className="text-muted-foreground">{t("col_start")}: </span>
                            {e.start_date}
                          </p>
                          <div className="mt-1 flex flex-wrap justify-end gap-2 border-t border-border pt-3">
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1"
                              onClick={() => changeMealTab("cobrancas")}
                            >
                              <Wallet className="h-4 w-4" />
                              {t("view_charges")}
                            </Button>
                            {(canManageMealFinance || role === "TEACHER") && (
                              <Button size="sm" variant="outline" onClick={() => openEditEnroll(e)} title={t("enrollment_dialog_edit")}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                            )}
                            {canDeleteEnrollment && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-destructive"
                                onClick={() => setDeleteEnrollId(e.id)}
                                title={t("confirm_delete_enrollment_title")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </Card>
                      );
                    })
                  )}
                </div>
                {visibleEnrollments.length > 0 && (
                  <Card>
                    <ListPaginationFooter
                      pageFrom={enrollPage.pageFrom} pageTo={enrollPage.pageTo} total={visibleEnrollments.length}
                      currentPage={enrollPage.page} totalPages={enrollPage.totalPages}
                      onPrev={enrollPage.goPrev} onNext={enrollPage.goNext} canPrev={enrollPage.canPrev} canNext={enrollPage.canNext}
                    />
                  </Card>
                )}
              </div>
            ) : (
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("col_student")}</TableHead>
                      <TableHead>{t("col_plan")}</TableHead>
                      <TableHead>{t("col_start")}</TableHead>
                      <TableHead>{t("col_status")}</TableHead>
                      <TableHead>{t("col_fee")}</TableHead>
                      <TableHead className="text-right">{t("col_actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleEnrollments.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={enrollmentColSpan} className="py-8 text-center text-muted-foreground">
                          {t("no_enrollments")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      enrollPage.paged.map((e) => {
                        const feeSt = enrollmentFeeStatus[e.id] ?? "none";
                        return (
                          <TableRow key={e.id}>
                            <TableCell className="font-medium">{e.student?.full_name ?? t("em_dash")}</TableCell>
                            <TableCell>{e.meal_program?.name ?? t("em_dash")}</TableCell>
                            <TableCell>{e.start_date}</TableCell>
                            <TableCell>
                              <Badge variant={e.status === "ACTIVE" ? "default" : "secondary"}>{e.status === "ACTIVE" ? t("status_active") : e.status}</Badge>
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
                              <Button size="sm" variant="ghost" onClick={() => changeMealTab("cobrancas")} title={t("view_charges")}>
                                <Wallet className="h-4 w-4" />
                              </Button>
                              {(canManageMealFinance || role === "TEACHER") && (
                                <Button size="sm" variant="outline" className="ml-1" onClick={() => openEditEnroll(e)}>
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              )}
                              {canDeleteEnrollment && (
                                <Button size="sm" variant="outline" className="ml-1 text-destructive" onClick={() => setDeleteEnrollId(e.id)}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
                {visibleEnrollments.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={enrollPage.pageFrom} pageTo={enrollPage.pageTo} total={visibleEnrollments.length}
                    currentPage={enrollPage.page} totalPages={enrollPage.totalPages}
                    onPrev={enrollPage.goPrev} onNext={enrollPage.goNext} canPrev={enrollPage.canPrev} canNext={enrollPage.canNext}
                  />
                )}
              </Card>
            )}
          </TabsContent>

          <TabsContent value="cobrancas" className="mt-4">
            <PagamentosFinanceHub financePage="mealCharges" hidePageChrome />
          </TabsContent>

          <TabsContent value="autorizacoes" className="mt-4">
            <ModuleAuthorizationsPanel
              module="meal"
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

      {canEnroll && native && tab === "inscricoes" && (
        <NativeMobileFabPortal>
          <Button
            type="button"
            className={isParent ? NATIVE_MOBILE_FAB_LABELED_BUTTON_CLASSNAME : NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
            onClick={openNewEnroll}
            title={programs.length === 0 ? t("enroll_disabled_no_plans") : undefined}
          >
            {isParent ? t("enroll_fab") : (
              <>
                <Plus className="h-5 w-5" /> {t("enroll_short")}
              </>
            )}
          </Button>
        </NativeMobileFabPortal>
      )}

      <Dialog open={progOpen} onOpenChange={setProgOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editProg ? t("program_dialog_edit") : t("program_dialog_new")}</DialogTitle>
            <DialogDescription>{t("program_dialog_desc")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label>{t("program_name")}</Label>
              <Input value={progForm.name} onChange={(e) => setProgForm({ ...progForm, name: e.target.value })} placeholder={t("program_name_placeholder")} />
            </div>
            <div className="grid gap-2">
              <Label>{t("program_year")}</Label>
              <Select value={progForm.academic_year_id || "__none"} onValueChange={(v) => setProgForm({ ...progForm, academic_year_id: v === "__none" ? "" : v })}>
                <SelectTrigger><SelectValue placeholder={t("program_year_placeholder")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">{t("program_year_none")}</SelectItem>
                  {years.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.label}{y.is_active ? t("program_year_active_suffix") : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">{t("program_fee_via_rules_hint")}</p>
            <div className="flex items-center gap-2 pt-1">
              <Checkbox
                id="meal-prog-active"
                checked={progForm.is_active}
                onCheckedChange={(c) => setProgForm({ ...progForm, is_active: !!c })}
              />
              <Label htmlFor="meal-prog-active" className="font-normal text-muted-foreground">
                {t("program_active")}
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProgOpen(false)}>{t("cancel")}</Button>
            <Button onClick={() => void saveProgram()}>{t("save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={enrollOpen} onOpenChange={setEnrollOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editEnroll ? t("enrollment_dialog_edit") : t("enrollment_dialog_new")}</DialogTitle>
            <DialogDescription>{t("enrollment_dialog_desc")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label>{t("enrollment_student")}</Label>
              <Select
                value={enrollForm.student_id}
                onValueChange={(v) => setEnrollForm({ ...enrollForm, student_id: v })}
                disabled={!!editEnroll && (role === "TEACHER" || isParent)}
              >
                <SelectTrigger><SelectValue placeholder={t("select_placeholder")} /></SelectTrigger>
                <SelectContent>
                  {enrollStudentOptions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>{t("enrollment_plan")}</Label>
              <Select value={enrollForm.meal_program_id} onValueChange={(v) => setEnrollForm({ ...enrollForm, meal_program_id: v })}>
                <SelectTrigger><SelectValue placeholder={t("plan_placeholder")} /></SelectTrigger>
                <SelectContent>
                  {programs.filter((p) => p.is_active).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>{t("enrollment_notes")}</Label>
              <Input value={enrollForm.notes} onChange={(e) => setEnrollForm({ ...enrollForm, notes: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEnrollOpen(false)}>{t("cancel")}</Button>
            <Button onClick={() => void saveEnrollment()}>{t("save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteProgId} onOpenChange={(o) => !o && setDeleteProgId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirm_delete_program_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirm_delete_program_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteProgram()}>{t("delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteEnrollId} onOpenChange={(o) => !o && setDeleteEnrollId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirm_delete_enrollment_title")}</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteEnroll()}>{t("remove")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default Refeicoes;
