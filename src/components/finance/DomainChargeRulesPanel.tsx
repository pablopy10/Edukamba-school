import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { dateLocaleTag } from "@/lib/i18nDateLocale";
import { backfillDomainFeesForRuleClient } from "@/lib/finance/backfillRecurringCharges";
import { ChargeRulePeriodFields } from "@/components/finance/ChargeRulePeriodFields";
import { ChargeRuleExceptStudentsField } from "@/components/finance/ChargeRuleExceptStudentsField";
import {
  billingMonthKeysFromRule,
  defaultBillingMonthKeys,
  formatBillingPeriodRange,
  rulePeriodPayloadFromMonthKeys,
} from "@/lib/finance/chargeRuleBillingPeriod";
import {
  chargeRuleDueDateForPeriodIndex,
  domainChargeRpcName,
  fetchEnrolledStudentIdsForDomainEntity,
  findDomainFeeForPeriod,
  studentsMatchingDomainChargeRule,
  type DomainChargeRuleRow,
  type DomainFeeLite,
} from "@/lib/finance/chargeRulePeriods";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Eye, Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { cn } from "@/lib/utils";

type FeeRecurrence = "monthly" | "quarterly" | "semester" | "yearly";
type ChargeTargetScope = "all_enrolled" | "classrooms" | "students";

type AcademicYear = { id: string; label: string; is_active: boolean | null; start_date?: string | null; end_date?: string | null };
type StudentLite = { id: string; full_name: string; classroom_id: string | null };
type ClassroomLite = { id: string; name: string; academic_year_id?: string | null };

type ActivityRuleRow = {
  id: string;
  school_id: string;
  academic_year_id: string | null;
  activity_id: string;
  target_scope: string;
  monthly_amount: number;
  due_day: number;
  months_count: number;
  start_month: number;
  end_month: number | null;
  billing_start_date?: string | null;
  billing_end_date?: string | null;
  recurrence: string;
  generate_all_upfront: boolean;
  notes: string | null;
  activity_charge_rule_classrooms?: { classroom_id: string }[] | null;
  activity_charge_rule_students?: { student_id: string }[] | null;
  activity_charge_rule_except_students?: { student_id: string }[] | null;
};

type TransportRuleRow = {
  id: string;
  school_id: string;
  academic_year_id: string | null;
  route_id: string;
  target_scope: string;
  monthly_amount: number;
  due_day: number;
  months_count: number;
  start_month: number;
  end_month: number | null;
  billing_start_date?: string | null;
  billing_end_date?: string | null;
  recurrence: string;
  generate_all_upfront: boolean;
  notes: string | null;
  transport_charge_rule_classrooms?: { classroom_id: string }[] | null;
  transport_charge_rule_students?: { student_id: string }[] | null;
  transport_charge_rule_except_students?: { student_id: string }[] | null;
};

type MealRuleRow = {
  id: string;
  school_id: string;
  academic_year_id: string | null;
  meal_program_id: string;
  target_scope: string;
  monthly_amount: number;
  due_day: number;
  months_count: number;
  start_month: number;
  end_month: number | null;
  billing_start_date?: string | null;
  billing_end_date?: string | null;
  recurrence: string;
  generate_all_upfront: boolean;
  notes: string | null;
  meal_charge_rule_classrooms?: { classroom_id: string }[] | null;
  meal_charge_rule_students?: { student_id: string }[] | null;
  meal_charge_rule_except_students?: { student_id: string }[] | null;
};

type EventRuleRow = {
  id: string;
  school_id: string;
  academic_year_id: string | null;
  event_id: string;
  target_scope: string;
  monthly_amount: number;
  due_day: number;
  months_count: number;
  start_month: number;
  end_month: number | null;
  billing_start_date?: string | null;
  billing_end_date?: string | null;
  recurrence: string;
  generate_all_upfront: boolean;
  notes: string | null;
  event_charge_rule_classrooms?: { classroom_id: string }[] | null;
  event_charge_rule_students?: { student_id: string }[] | null;
  event_charge_rule_except_students?: { student_id: string }[] | null;
};

type RuleRow = ActivityRuleRow | TransportRuleRow | MealRuleRow | EventRuleRow;

type Props = {
  variant: "activity" | "transport" | "meal" | "event";
  schoolId: string | null;
  role: string | null;
  /** When true, hide the in-card create button (parent places it in the page title row). */
  hideCreateButton?: boolean;
};

export type DomainChargeRulesPanelHandle = {
  openNew: () => void;
  canCreate: boolean;
};

const CALENDAR_MONTHS_FALLBACK_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
] as const;

export const DomainChargeRulesPanel = forwardRef<DomainChargeRulesPanelHandle, Props>(function DomainChargeRulesPanel(
  { variant, schoolId, role, hideCreateButton = false },
  ref,
) {
  const { t, i18n } = useTranslation("pages", { keyPrefix: "domain_charge_rules" });
  const { t: tPages } = useTranslation("pages");
  const { t: tCommon } = useTranslation("common");

  const tuitionT = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      tPages(`pagamentos.propinas.${key}`, options ?? ({} as Record<string, unknown>)),
    [tPages],
  );

  const monthNamesLong = useMemo(() => {
    const arr = tCommon("dashboard.calendar_months_long", { returnObjects: true });
    return Array.isArray(arr) && arr.length === 12 ? (arr as string[]) : [...CALENDAR_MONTHS_FALLBACK_PT];
  }, [tCommon, i18n.language]);

  const fmtAoa = useCallback(
    (n: number) => t("amount_aoa", { amount: Math.round(Number(n) || 0).toLocaleString(dateLocaleTag(i18n.language)) }),
    [t, i18n.language],
  );

  const monthNamesShort = useMemo(() => {
    const arr = tCommon("dashboard.chart_months_short", { returnObjects: true });
    return Array.isArray(arr) && arr.length === 12 ? (arr as string[]) : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  }, [tCommon, i18n.language]);

  const recurrenceLabels = useMemo(
    (): Record<FeeRecurrence, string> => ({
      monthly: tPages("pagamentos.recurrence.monthly"),
      quarterly: tPages("pagamentos.recurrence.quarterly"),
      semester: tPages("pagamentos.recurrence.semester"),
      yearly: tPages("pagamentos.recurrence.yearly"),
    }),
    [tPages, i18n.language],
  );

  const formatTarget = (r: RuleRow) => {
    const ts = r.target_scope || "all_enrolled";
    if (ts === "students") {
      const n =
        "activity_id" in r
          ? r.activity_charge_rule_students?.length
          : "route_id" in r
            ? r.transport_charge_rule_students?.length
            : "meal_program_id" in r
              ? r.meal_charge_rule_students?.length
              : r.event_charge_rule_students?.length;
      const count = n ?? 0;
      return t(count === 1 ? "target_students_one" : "target_students_other", { count });
    }
    if (ts === "classrooms") {
      const n =
        "activity_id" in r
          ? r.activity_charge_rule_classrooms?.length
          : "route_id" in r
            ? r.transport_charge_rule_classrooms?.length
            : "meal_program_id" in r
              ? r.meal_charge_rule_classrooms?.length
              : r.event_charge_rule_classrooms?.length;
      const count = n ?? 0;
      return t(count === 1 ? "target_classrooms_one" : "target_classrooms_other", { count });
    }
    return t("target_all_enrolled");
  };

  const formatRecurrenceLabel = (r: string | undefined) => {
    const k = (r as FeeRecurrence) || "monthly";
    return recurrenceLabels[k] ?? String(r ?? "");
  };

  const localeTag = dateLocaleTag(i18n.language);
  const canManage = canValidateSchoolPaymentProofs(role);
  const { selectedYearId: globalYearId } = useAcademicYear();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [activeYearId, setActiveYearId] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomLite[]>([]);
  const [activities, setActivities] = useState<Array<{ id: string; name: string }>>([]);
  const [routes, setRoutes] = useState<Array<{ id: string; name: string }>>([]);
  const [mealPrograms, setMealPrograms] = useState<Array<{ id: string; name: string }>>([]);
  const [schoolEvents, setSchoolEvents] = useState<Array<{ id: string; name: string }>>([]);
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [ruleDialog, setRuleDialog] = useState(false);
  const [ruleWizardStep, setRuleWizardStep] = useState<1 | 2 | 3>(1);
  const [showExceptStudents, setShowExceptStudents] = useState(false);
  const [editingRule, setEditingRule] = useState<RuleRow | null>(null);
  const [ruleForm, setRuleForm] = useState({
    entity_id: "",
    target_scope: "all_enrolled" as ChargeTargetScope,
    classroom_ids: [] as string[],
    student_ids: [] as string[],
    except_student_ids: [] as string[],
    monthly_amount: "0",
    recurrence: "monthly" as FeeRecurrence,
    due_day: "10",
    billing_period_start: "",
    billing_period_end: "",
    notes: "",
    generate_all_upfront: false,
  });
  const [deleteRule, setDeleteRule] = useState<string | null>(null);
  const [dialogEnrolledStudentIds, setDialogEnrolledStudentIds] = useState<Set<string>>(() => new Set());
  const [dialogEnrolledLoading, setDialogEnrolledLoading] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");

  const supportsRuleDetail = variant === "activity" || variant === "transport" || variant === "meal";
  const [ruleDetailOpen, setRuleDetailOpen] = useState(false);
  const [ruleDetailRule, setRuleDetailRule] = useState<DomainChargeRuleRow | null>(null);
  const [ruleDetailYearId, setRuleDetailYearId] = useState<string | null>(null);
  const [ruleDetailGeneratingKey, setRuleDetailGeneratingKey] = useState<string | null>(null);
  const [ruleDetailFees, setRuleDetailFees] = useState<DomainFeeLite[]>([]);
  const [ruleDetailEnrolledIds, setRuleDetailEnrolledIds] = useState<Set<string>>(() => new Set());
  const [ruleDetailFeesLoading, setRuleDetailFeesLoading] = useState(false);

  const loadDialogEnrolledStudents = useCallback(
    async (entityId: string) => {
      if (!schoolId || !entityId || variant === "event") {
        setDialogEnrolledStudentIds(new Set());
        return;
      }
      setDialogEnrolledLoading(true);
      try {
        const enrolled = await fetchEnrolledStudentIdsForDomainEntity(supabase, schoolId, variant, entityId);
        setDialogEnrolledStudentIds(enrolled);
      } catch (err) {
        console.error("Error loading enrolled students for entity:", err);
      } finally {
        setDialogEnrolledLoading(false);
      }
    },
    [schoolId, variant],
  );

  const selectableStudents = useMemo(() => {
    if (variant === "event") return students;
    return students.filter((s) => dialogEnrolledStudentIds.has(s.id));
  }, [students, dialogEnrolledStudentIds, variant]);

  const filteredSelectableStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return selectableStudents;
    return selectableStudents.filter((s) => s.full_name.toLowerCase().includes(q));
  }, [selectableStudents, studentSearch]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const yRes = await supabase.from("academic_years").select("id, label, is_active, start_date, end_date").eq("school_id", schoolId).order("start_date", { ascending: true });
    const yList = (yRes.data ?? []) as AcademicYear[];
    setYears(yList);
    const active = yList.find((y) => y.is_active) ?? yList[0];
    const yearForRules =
      (globalYearId && yList.some((y) => y.id === globalYearId) ? globalYearId : null) ?? active?.id ?? null;
    setActiveYearId(yearForRules);

    const [sRes, cRes] = await Promise.all([
      supabase.from("students").select("id, full_name, classroom_id").eq("school_id", schoolId).order("full_name"),
      supabase.from("classrooms").select("id, name, academic_year_id").eq("school_id", schoolId).order("name"),
    ]);
    setStudents(((sRes.data ?? []) as StudentLite[]).map((s) => ({ ...s, classroom_id: s.classroom_id ?? null })));
    setClassrooms((cRes.data ?? []) as ClassroomLite[]);

    if (variant === "activity") {
      let actsQuery = supabase
        .from("extracurricular_activities")
        .select("id, name")
        .eq("school_id", schoolId)
        .order("name");
      // Só atividades do ano letivo actual (e as sem ano, legadas / transversais).
      if (yearForRules) {
        actsQuery = actsQuery.or(`academic_year_id.eq.${yearForRules},academic_year_id.is.null`);
      }
      let activityRulesQuery = supabase
        .from("activity_charge_rules")
        .select(
          "*, activity_charge_rule_classrooms(classroom_id), activity_charge_rule_students(student_id), activity_charge_rule_except_students(student_id)",
        )
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });
      if (yearForRules) activityRulesQuery = activityRulesQuery.eq("academic_year_id", yearForRules);
      const [{ data: acts }, rRes] = await Promise.all([actsQuery, activityRulesQuery]);
      setActivities((acts ?? []) as Array<{ id: string; name: string }>);
      setRules((rRes.data ?? []) as ActivityRuleRow[]);
    } else if (variant === "transport") {
      let transportRulesQuery = supabase
        .from("transport_charge_rules")
        .select(
          "*, transport_charge_rule_classrooms(classroom_id), transport_charge_rule_students(student_id), transport_charge_rule_except_students(student_id)",
        )
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });
      if (yearForRules) transportRulesQuery = transportRulesQuery.eq("academic_year_id", yearForRules);
      const [{ data: rts }, rRes] = await Promise.all([
        supabase.from("transport_routes").select("id, name").eq("school_id", schoolId).order("name"),
        transportRulesQuery,
      ]);
      setRoutes((rts ?? []) as Array<{ id: string; name: string }>);
      setRules((rRes.data ?? []) as TransportRuleRow[]);
    } else if (variant === "event") {
      let eventRulesQuery = supabase
        .from("event_charge_rules")
        .select(
          "*, event_charge_rule_classrooms(classroom_id), event_charge_rule_students(student_id), event_charge_rule_except_students(student_id)",
        )
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });
      if (yearForRules) eventRulesQuery = eventRulesQuery.eq("academic_year_id", yearForRules);
      const [{ data: evRows }, rRes] = await Promise.all([
        supabase
          .from("events")
          .select("id, title, event_date")
          .eq("school_id", schoolId)
          .order("event_date", { ascending: false })
          .limit(300),
        eventRulesQuery,
      ]);
      const evList = ((evRows ?? []) as Array<{ id: string; title: string; event_date: string }>).map((e) => ({
        id: e.id,
        name: `${e.title?.trim() || "Evento"} (${String(e.event_date ?? "").slice(0, 10)})`,
      }));
      setSchoolEvents(evList);
      setRules((rRes.data ?? []) as EventRuleRow[]);
    } else {
      let mealRulesQuery = supabase
        .from("meal_charge_rules")
        .select(
          "*, meal_charge_rule_classrooms(classroom_id), meal_charge_rule_students(student_id), meal_charge_rule_except_students(student_id)",
        )
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });
      if (yearForRules) mealRulesQuery = mealRulesQuery.eq("academic_year_id", yearForRules);
      let mealProgramsQuery = supabase
        .from("meal_programs")
        .select("id, name")
        .eq("school_id", schoolId)
        .order("name");
      // Só planos do ano letivo actual (e os sem ano, legados / transversais).
      if (yearForRules) {
        mealProgramsQuery = mealProgramsQuery.or(
          `academic_year_id.eq.${yearForRules},academic_year_id.is.null`,
        );
      }
      const [{ data: progs }, rRes] = await Promise.all([mealProgramsQuery, mealRulesQuery]);
      setMealPrograms((progs ?? []) as Array<{ id: string; name: string }>);
      setRules((rRes.data ?? []) as MealRuleRow[]);
    }
    setLoading(false);
  }, [schoolId, variant, globalYearId]);

  useEffect(() => {
    void load();
  }, [load]);

  const classroomsForYear = useMemo(() => {
    if (!activeYearId) return classrooms;
    return classrooms.filter((c) => c.academic_year_id === activeYearId);
  }, [classrooms, activeYearId]);

  const ruleEntityId = (r: RuleRow): string | null => {
    if ("activity_id" in r) return r.activity_id;
    if ("route_id" in r) return r.route_id;
    if ("meal_program_id" in r) return r.meal_program_id;
    return null;
  };

  const loadRuleDetailData = useCallback(
    async (rule: DomainChargeRuleRow, yearId: string) => {
      if (!schoolId || !supportsRuleDetail) return;
      const entityId = ruleEntityId(rule);
      if (!entityId) return;
      setRuleDetailFeesLoading(true);

      const enrolledIds = await fetchEnrolledStudentIdsForDomainEntity(supabase, schoolId, variant, entityId);
      if (variant === "activity") {
        const { data: fees } = await supabase
          .from("activity_fees")
          .select("id, student_id, academic_year_id, month_index, due_date, amount_due, is_paid")
          .eq("school_id", schoolId)
          .eq("activity_id", entityId)
          .eq("academic_year_id", yearId);
        setRuleDetailFees((fees ?? []) as DomainFeeLite[]);
      } else if (variant === "transport") {
        const { data: fees } = await supabase
          .from("transport_fees")
          .select("id, student_id, academic_year_id, month_index, due_date, amount_due, is_paid")
          .eq("school_id", schoolId)
          .eq("route_id", entityId)
          .eq("academic_year_id", yearId);
        setRuleDetailFees((fees ?? []) as DomainFeeLite[]);
      } else if (variant === "meal") {
        const { data: fees } = await supabase
          .from("meal_fees")
          .select("id, student_id, academic_year_id, month_index, due_date, amount_due, is_paid")
          .eq("school_id", schoolId)
          .eq("meal_program_id", entityId)
          .eq("academic_year_id", yearId);
        setRuleDetailFees((fees ?? []) as DomainFeeLite[]);
      }

      setRuleDetailEnrolledIds(enrolledIds);
      setRuleDetailFeesLoading(false);
    },
    [schoolId, variant, supportsRuleDetail],
  );

  const openRuleDetail = useCallback(
    (r: RuleRow) => {
      if (!supportsRuleDetail) return;
      const dr = r as DomainChargeRuleRow;
      setRuleDetailRule(dr);
      const y =
        dr.academic_year_id && years.some((x) => x.id === dr.academic_year_id)
          ? dr.academic_year_id
          : activeYearId;
      const yearId = y ?? years[0]?.id ?? null;
      setRuleDetailYearId(yearId);
      setRuleDetailOpen(true);
      if (yearId) void loadRuleDetailData(dr, yearId);
    },
    [activeYearId, years, loadRuleDetailData, supportsRuleDetail],
  );

  useEffect(() => {
    if (!ruleDetailOpen || !ruleDetailRule || !ruleDetailYearId) return;
    void loadRuleDetailData(ruleDetailRule, ruleDetailYearId);
  }, [ruleDetailYearId, ruleDetailOpen, ruleDetailRule, loadRuleDetailData]);

  const ruleDetailYearStart = useMemo(() => {
    if (!ruleDetailYearId) return null;
    const raw = years.find((x) => x.id === ruleDetailYearId)?.start_date;
    if (typeof raw === "string" && raw.trim().length >= 10) return raw.slice(0, 10);
    return null;
  }, [ruleDetailYearId, years]);

  const ruleDetailRows = useMemo(() => {
    if (!ruleDetailRule || !ruleDetailYearId || !ruleDetailYearStart) return [];
    const elig = studentsMatchingDomainChargeRule(
      ruleDetailRule,
      ruleDetailYearId,
      ruleDetailEnrolledIds,
      students,
      classrooms,
      rules as DomainChargeRuleRow[],
    );
    const rows: Array<{
      key: string;
      studentId: string;
      studentName: string;
      periodIndex: number;
      monthLabel: string;
      dueIso: string;
      fee: DomainFeeLite | null;
      baseEstimate: number;
    }> = [];
    const n = ruleDetailRule.months_count;
    for (const st of elig) {
      for (let p = 0; p < n; p++) {
        const dd = chargeRuleDueDateForPeriodIndex(ruleDetailRule, ruleDetailYearStart, p);
        if (!dd) continue;
        const fee = findDomainFeeForPeriod(ruleDetailFees, st.id, ruleDetailYearId, dd.monthIndex);
        rows.push({
          key: `${st.id}-${p}`,
          studentId: st.id,
          studentName: st.full_name,
          periodIndex: p,
          monthLabel: `${monthNamesLong[dd.monthIndex - 1]} · P${p + 1}`,
          dueIso: dd.dueIso,
          fee,
          baseEstimate: Number(ruleDetailRule.monthly_amount) || 0,
        });
      }
    }
    rows.sort((a, b) => {
      if (!!a.fee !== !!b.fee) return a.fee ? -1 : 1;
      const cmp = a.studentName.localeCompare(b.studentName, "pt");
      if (cmp !== 0) return cmp;
      return a.periodIndex - b.periodIndex;
    });
    return rows;
  }, [
    ruleDetailRule,
    ruleDetailYearId,
    ruleDetailYearStart,
    ruleDetailEnrolledIds,
    students,
    classrooms,
    ruleDetailFees,
    monthNamesLong,
  ]);

  const generateRulePeriodFee = async (studentId: string, periodIndex: number) => {
    if (!ruleDetailRule || !ruleDetailYearId || !schoolId || !supportsRuleDetail) return;
    const k = `${studentId}-${periodIndex}`;
    setRuleDetailGeneratingKey(k);
    const rpc = domainChargeRpcName(variant);
    const { data, error } = await supabase.rpc(rpc as "generate_activity_fee_for_rule_period", {
      _student_id: studentId,
      _academic_year_id: ruleDetailYearId,
      _charge_rule_id: ruleDetailRule.id,
      _period_index: periodIndex,
    });
    setRuleDetailGeneratingKey(null);
    if (error) {
      toast({ title: t("toast_generate_error"), description: error.message, variant: "destructive" });
      return;
    }
    const created = typeof data === "number" ? data : Number(data);
    if (!Number.isFinite(created) || created <= 0) {
      toast({
        title: t("toast_generate_none_title"),
        description: t("toast_generate_none_desc"),
        variant: "destructive",
      });
      return;
    }
    toast({ title: t("toast_charge_created") });
    await loadRuleDetailData(ruleDetailRule, ruleDetailYearId);
  };

  const ruleDetailDesc =
    variant === "activity"
      ? t("rule_detail_desc_activity")
      : variant === "transport"
        ? t("rule_detail_desc_transport")
        : t("rule_detail_desc_meal");

  const openNew = () => {
    setEditingRule(null);
    setRuleWizardStep(1);
    setShowExceptStudents(false);
    setDialogEnrolledStudentIds(new Set());
    setStudentSearch("");
    const activeYear = years.find((y) => y.id === activeYearId);
    const defaults = defaultBillingMonthKeys(activeYear);
    setRuleForm({
      entity_id: "",
      target_scope: "all_enrolled",
      classroom_ids: [],
      student_ids: [],
      except_student_ids: [],
      monthly_amount: "0",
      recurrence: "monthly",
      due_day: "10",
      billing_period_start: defaults.start,
      billing_period_end: defaults.end,
      notes: "",
      generate_all_upfront: false,
    });
    setRuleDialog(true);
  };

  const openEdit = (r: RuleRow) => {
    setEditingRule(r);
    setRuleWizardStep(1);
    setStudentSearch("");
    const ts = (r.target_scope as ChargeTargetScope) || "all_enrolled";
    let entityId = "";
    let classroomIds: string[] = [];
    let studentIds: string[] = [];
    let exceptIds: string[] = [];
    if ("activity_id" in r) {
      entityId = r.activity_id;
      classroomIds = (r.activity_charge_rule_classrooms ?? []).map((x) => x.classroom_id);
      studentIds = (r.activity_charge_rule_students ?? []).map((x) => x.student_id);
      exceptIds = (r.activity_charge_rule_except_students ?? []).map((x) => x.student_id);
    } else if ("route_id" in r) {
      entityId = r.route_id;
      classroomIds = (r.transport_charge_rule_classrooms ?? []).map((x) => x.classroom_id);
      studentIds = (r.transport_charge_rule_students ?? []).map((x) => x.student_id);
      exceptIds = (r.transport_charge_rule_except_students ?? []).map((x) => x.student_id);
    } else if ("meal_program_id" in r) {
      entityId = r.meal_program_id;
      classroomIds = (r.meal_charge_rule_classrooms ?? []).map((x) => x.classroom_id);
      studentIds = (r.meal_charge_rule_students ?? []).map((x) => x.student_id);
      exceptIds = (r.meal_charge_rule_except_students ?? []).map((x) => x.student_id);
    } else if ("event_id" in r) {
      entityId = r.event_id;
      classroomIds = (r.event_charge_rule_classrooms ?? []).map((x) => x.classroom_id);
      studentIds = (r.event_charge_rule_students ?? []).map((x) => x.student_id);
      exceptIds = (r.event_charge_rule_except_students ?? []).map((x) => x.student_id);
    }
    const yearForRule = years.find((y) => y.id === (r.academic_year_id ?? activeYearId));
    const periodKeys = billingMonthKeysFromRule(r, yearForRule);
    setRuleForm({
      entity_id: entityId,
      target_scope: ts,
      classroom_ids: classroomIds,
      student_ids: studentIds,
      except_student_ids: exceptIds,
      monthly_amount: String(r.monthly_amount),
      recurrence: (r.recurrence as FeeRecurrence) || "monthly",
      due_day: String(r.due_day),
      billing_period_start: periodKeys.start,
      billing_period_end: periodKeys.end,
      notes: r.notes ?? "",
      generate_all_upfront: !!r.generate_all_upfront,
    });
    if (entityId) {
      void loadDialogEnrolledStudents(entityId);
    } else {
      setDialogEnrolledStudentIds(new Set());
    }
    setShowExceptStudents(exceptIds.length > 0);
    setRuleDialog(true);
  };

  const validateRuleWizardStep = (step: 1 | 2 | 3): boolean => {
    if (step === 1) {
      if (!ruleForm.entity_id.trim()) {
        toast({
          title: t("toast_pick_entity", { entity: entityLabel }),
          variant: "destructive",
        });
        return false;
      }
      return true;
    }
    if (step === 2) {
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length === 0) {
        toast({ title: t("toast_pick_classroom"), variant: "destructive" });
        return false;
      }
      if (ruleForm.target_scope === "students") {
        const allowed =
          variant === "event"
            ? ruleForm.student_ids
            : ruleForm.student_ids.filter((sid) => dialogEnrolledStudentIds.has(sid));
        if (allowed.length === 0) {
          toast({ title: t("toast_pick_students"), variant: "destructive" });
          return false;
        }
      }
      return true;
    }
    if (!ruleForm.billing_period_start || !ruleForm.billing_period_end) {
      toast({ title: t("toast_pick_period"), variant: "destructive" });
      return false;
    }
    const amount = Number(ruleForm.monthly_amount);
    if (!Number.isFinite(amount) || amount < 0) {
      toast({ title: t("toast_pick_amount"), variant: "destructive" });
      return false;
    }
    return true;
  };

  const goRuleWizardNext = () => {
    if (!validateRuleWizardStep(ruleWizardStep)) return;
    setRuleWizardStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
  };

  const saveRule = async () => {
    if (!schoolId) return;
    if (!validateRuleWizardStep(1) || !validateRuleWizardStep(2) || !validateRuleWizardStep(3)) {
      return;
    }
    if (!ruleForm.billing_period_start || !ruleForm.billing_period_end) {
      toast({ title: t("toast_pick_period"), variant: "destructive" });
      return;
    }
    const periodPayload = rulePeriodPayloadFromMonthKeys(
      ruleForm.billing_period_start,
      ruleForm.billing_period_end,
      ruleForm.recurrence,
    );
    if (!ruleForm.entity_id.trim()) {
      toast({
        title:
          variant === "activity"
            ? "Seleccione uma atividade"
            : variant === "transport"
              ? "Seleccione uma rota"
              : variant === "event"
                ? "Seleccione um evento"
                : "Seleccione um plano de refeições",
        variant: "destructive",
      });
      return;
    }
    if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length === 0) {
      toast({ title: "Seleccione pelo menos uma turma", variant: "destructive" });
      return;
    }
    if (ruleForm.target_scope === "students") {
      const allowedStudentIds =
        variant === "event"
          ? ruleForm.student_ids
          : ruleForm.student_ids.filter((sid) => dialogEnrolledStudentIds.has(sid));
      if (allowedStudentIds.length === 0) {
        toast({
          title: "Nenhum aluno inscrito selecionado",
          description: "Para extracurriculares, transporte e refeições, os alvos de cobranças são apenas os alunos que estiverem inscritos.",
          variant: "destructive",
        });
        return;
      }
      ruleForm.student_ids = allowedStudentIds;
    }
    const base = {
      school_id: schoolId,
      academic_year_id: activeYearId,
      target_scope: ruleForm.target_scope,
      monthly_amount: Number(ruleForm.monthly_amount) || 0,
      due_day: Math.max(1, Math.min(28, Number(ruleForm.due_day) || 10)),
      months_count: periodPayload.months_count,
      start_month: periodPayload.start_month,
      end_month: periodPayload.end_month,
      billing_start_date: periodPayload.billing_start_date,
      billing_end_date: periodPayload.billing_end_date,
      recurrence: ruleForm.recurrence,
      generate_all_upfront: ruleForm.generate_all_upfront,
      notes: ruleForm.notes.trim() || null,
    };

    let ruleId = editingRule?.id ?? "";
    if (variant === "activity") {
      const payload = { ...base, activity_id: ruleForm.entity_id };
      if (editingRule && "activity_id" in editingRule) {
        const { error } = await supabase.from("activity_charge_rules").update(payload).eq("id", editingRule.id);
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = editingRule.id;
      } else {
        const { data: ins, error } = await supabase.from("activity_charge_rules").insert(payload).select("id").single();
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = ins?.id ?? "";
      }
      await supabase.from("activity_charge_rule_classrooms").delete().eq("charge_rule_id", ruleId);
      await supabase.from("activity_charge_rule_students").delete().eq("charge_rule_id", ruleId);
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length > 0) {
        const { error: ce } = await supabase
          .from("activity_charge_rule_classrooms")
          .insert(ruleForm.classroom_ids.map((cid) => ({ charge_rule_id: ruleId, classroom_id: cid })));
        if (ce) {
          toast({ title: t("toast_save_classrooms_error"), description: ce.message, variant: "destructive" });
          return;
        }
      }
      if (ruleForm.target_scope === "students" && ruleForm.student_ids.length > 0) {
        const { error: se } = await supabase
          .from("activity_charge_rule_students")
          .insert(ruleForm.student_ids.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
        if (se) {
          toast({ title: t("toast_save_students_error"), description: se.message, variant: "destructive" });
          return;
        }
      }
      await supabase.from("activity_charge_rule_except_students").delete().eq("charge_rule_id", ruleId);
      {
        const exceptIds = ruleForm.except_student_ids.filter((sid) => !ruleForm.student_ids.includes(sid));
        if (exceptIds.length > 0) {
          const { error: xe } = await supabase
            .from("activity_charge_rule_except_students")
            .insert(exceptIds.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
          if (xe) {
            toast({ title: t("toast_save_students_error"), description: xe.message, variant: "destructive" });
            return;
          }
        }
      }
    } else if (variant === "transport") {
      const payload = { ...base, route_id: ruleForm.entity_id };
      if (editingRule && "route_id" in editingRule) {
        const { error } = await supabase.from("transport_charge_rules").update(payload).eq("id", editingRule.id);
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = editingRule.id;
      } else {
        const { data: ins, error } = await supabase.from("transport_charge_rules").insert(payload).select("id").single();
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = ins?.id ?? "";
      }
      await supabase.from("transport_charge_rule_classrooms").delete().eq("charge_rule_id", ruleId);
      await supabase.from("transport_charge_rule_students").delete().eq("charge_rule_id", ruleId);
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length > 0) {
        const { error: ce } = await supabase
          .from("transport_charge_rule_classrooms")
          .insert(ruleForm.classroom_ids.map((cid) => ({ charge_rule_id: ruleId, classroom_id: cid })));
        if (ce) {
          toast({ title: t("toast_save_classrooms_error"), description: ce.message, variant: "destructive" });
          return;
        }
      }
      if (ruleForm.target_scope === "students" && ruleForm.student_ids.length > 0) {
        const { error: se } = await supabase
          .from("transport_charge_rule_students")
          .insert(ruleForm.student_ids.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
        if (se) {
          toast({ title: t("toast_save_students_error"), description: se.message, variant: "destructive" });
          return;
        }
      }
      await supabase.from("transport_charge_rule_except_students").delete().eq("charge_rule_id", ruleId);
      {
        const exceptIds = ruleForm.except_student_ids.filter((sid) => !ruleForm.student_ids.includes(sid));
        if (exceptIds.length > 0) {
          const { error: xe } = await supabase
            .from("transport_charge_rule_except_students")
            .insert(exceptIds.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
          if (xe) {
            toast({ title: t("toast_save_students_error"), description: xe.message, variant: "destructive" });
            return;
          }
        }
      }
    } else if (variant === "event") {
      const payload = { ...base, event_id: ruleForm.entity_id };
      if (editingRule && "event_id" in editingRule) {
        const { error } = await supabase.from("event_charge_rules").update(payload).eq("id", editingRule.id);
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = editingRule.id;
      } else {
        const { data: ins, error } = await supabase.from("event_charge_rules").insert(payload).select("id").single();
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = ins?.id ?? "";
      }
      await supabase.from("event_charge_rule_classrooms").delete().eq("charge_rule_id", ruleId);
      await supabase.from("event_charge_rule_students").delete().eq("charge_rule_id", ruleId);
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length > 0) {
        const { error: ce } = await supabase
          .from("event_charge_rule_classrooms")
          .insert(ruleForm.classroom_ids.map((cid) => ({ charge_rule_id: ruleId, classroom_id: cid })));
        if (ce) {
          toast({ title: t("toast_save_classrooms_error"), description: ce.message, variant: "destructive" });
          return;
        }
      }
      if (ruleForm.target_scope === "students" && ruleForm.student_ids.length > 0) {
        const { error: se } = await supabase
          .from("event_charge_rule_students")
          .insert(ruleForm.student_ids.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
        if (se) {
          toast({ title: t("toast_save_students_error"), description: se.message, variant: "destructive" });
          return;
        }
      }
      await supabase.from("event_charge_rule_except_students").delete().eq("charge_rule_id", ruleId);
      {
        const exceptIds = ruleForm.except_student_ids.filter((sid) => !ruleForm.student_ids.includes(sid));
        if (exceptIds.length > 0) {
          const { error: xe } = await supabase
            .from("event_charge_rule_except_students")
            .insert(exceptIds.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
          if (xe) {
            toast({ title: t("toast_save_students_error"), description: xe.message, variant: "destructive" });
            return;
          }
        }
      }
    } else {
      const payload = { ...base, meal_program_id: ruleForm.entity_id };
      if (editingRule && "meal_program_id" in editingRule) {
        const { error } = await supabase.from("meal_charge_rules").update(payload).eq("id", editingRule.id);
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = editingRule.id;
      } else {
        const { data: ins, error } = await supabase.from("meal_charge_rules").insert(payload).select("id").single();
        if (error) {
          toast({ title: t("toast_save_error"), description: error.message, variant: "destructive" });
          return;
        }
        ruleId = ins?.id ?? "";
      }
      await supabase.from("meal_charge_rule_classrooms").delete().eq("charge_rule_id", ruleId);
      await supabase.from("meal_charge_rule_students").delete().eq("charge_rule_id", ruleId);
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length > 0) {
        const { error: ce } = await supabase
          .from("meal_charge_rule_classrooms")
          .insert(ruleForm.classroom_ids.map((cid) => ({ charge_rule_id: ruleId, classroom_id: cid })));
        if (ce) {
          toast({ title: t("toast_save_classrooms_error"), description: ce.message, variant: "destructive" });
          return;
        }
      }
      if (ruleForm.target_scope === "students" && ruleForm.student_ids.length > 0) {
        const { error: se } = await supabase
          .from("meal_charge_rule_students")
          .insert(ruleForm.student_ids.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
        if (se) {
          toast({ title: t("toast_save_students_error"), description: se.message, variant: "destructive" });
          return;
        }
      }
      await supabase.from("meal_charge_rule_except_students").delete().eq("charge_rule_id", ruleId);
      {
        const exceptIds = ruleForm.except_student_ids.filter((sid) => !ruleForm.student_ids.includes(sid));
        if (exceptIds.length > 0) {
          const { error: xe } = await supabase
            .from("meal_charge_rule_except_students")
            .insert(exceptIds.map((sid) => ({ charge_rule_id: ruleId, student_id: sid })));
          if (xe) {
            toast({ title: t("toast_save_students_error"), description: xe.message, variant: "destructive" });
            return;
          }
        }
      }
    }

    toast({ title: editingRule ? t("toast_updated") : t("toast_created") });
    setRuleDialog(false);

    if (ruleId && supportsRuleDetail && activeYearId) {
      const domain =
        variant === "activity" ? "activity" : variant === "transport" ? "transport" : "meal";
      const yearStart = years.find((y) => y.id === activeYearId)?.start_date?.slice(0, 10);
      const exceptRows = ruleForm.except_student_ids
        .filter((sid) => !ruleForm.student_ids.includes(sid))
        .map((student_id) => ({ student_id }));
      const savedRule = {
        id: ruleId,
        ...base,
        generate_all_upfront: base.generate_all_upfront,
        activity_id: variant === "activity" ? ruleForm.entity_id : undefined,
        route_id: variant === "transport" ? ruleForm.entity_id : undefined,
        meal_program_id: variant === "meal" ? ruleForm.entity_id : undefined,
        activity_charge_rule_students:
          variant === "activity" && ruleForm.target_scope === "students"
            ? ruleForm.student_ids.map((student_id) => ({ student_id }))
            : [],
        activity_charge_rule_classrooms:
          variant === "activity" && ruleForm.target_scope === "classrooms"
            ? ruleForm.classroom_ids.map((classroom_id) => ({ classroom_id }))
            : [],
        activity_charge_rule_except_students: variant === "activity" ? exceptRows : [],
        transport_charge_rule_students:
          variant === "transport" && ruleForm.target_scope === "students"
            ? ruleForm.student_ids.map((student_id) => ({ student_id }))
            : [],
        transport_charge_rule_classrooms:
          variant === "transport" && ruleForm.target_scope === "classrooms"
            ? ruleForm.classroom_ids.map((classroom_id) => ({ classroom_id }))
            : [],
        transport_charge_rule_except_students: variant === "transport" ? exceptRows : [],
        meal_charge_rule_students:
          variant === "meal" && ruleForm.target_scope === "students"
            ? ruleForm.student_ids.map((student_id) => ({ student_id }))
            : [],
        meal_charge_rule_classrooms:
          variant === "meal" && ruleForm.target_scope === "classrooms"
            ? ruleForm.classroom_ids.map((classroom_id) => ({ classroom_id }))
            : [],
        meal_charge_rule_except_students: variant === "meal" ? exceptRows : [],
      };

      const enrolledIds = await fetchEnrolledStudentIdsForDomainEntity(
        supabase,
        schoolId,
        variant,
        ruleForm.entity_id,
      );

      const eligStudents = studentsMatchingDomainChargeRule(
        savedRule as DomainChargeRuleRow,
        activeYearId,
        enrolledIds,
        students,
        classrooms,
        rules as DomainChargeRuleRow[],
      );

      let generatedCount = 0;
      const { data: autoGenerated, error: backfillErr } = await supabase.rpc(
        "backfill_recurring_charges_for_domain_rule",
        { _domain: domain, _charge_rule_id: ruleId },
      );
      if (!backfillErr) {
        generatedCount = (autoGenerated as number | null) ?? 0;
      }
      const clientCount = await backfillDomainFeesForRuleClient(
        supabase,
        domain,
        savedRule,
        activeYearId,
        yearStart,
        eligStudents.map((s) => s.id),
      );
      generatedCount += clientCount;
      if (backfillErr && generatedCount <= 0) {
        toast({
          title: editingRule ? t("toast_updated") : t("toast_created"),
          description: `Não foi possível gerar cobranças automaticamente: ${backfillErr.message}`,
          variant: "destructive",
        });
      }

      if (generatedCount > 0) {
        toast({
          title: "Cobranças geradas",
          description: `${generatedCount} cobrança(s) criada(s) automaticamente (períodos em atraso e mês corrente).`,
        });
      }
    }

    await load();
  };

  const confirmDelete = async () => {
    if (!deleteRule) return;
    const tableName =
      variant === "activity"
        ? "activity_charge_rules"
        : variant === "transport"
          ? "transport_charge_rules"
          : variant === "event"
            ? "event_charge_rules"
            : "meal_charge_rules";
    const { error } = await supabase.from(tableName).delete().eq("id", deleteRule);
    if (error) toast({ title: t("toast_delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: t("toast_deleted") });
    setDeleteRule(null);
    await load();
  };

  const entityLabel =
    variant === "activity"
      ? t("entity_activity")
      : variant === "transport"
        ? t("entity_transport")
        : variant === "event"
          ? t("entity_event")
          : t("entity_meal");
  const options = variant === "activity" ? activities : variant === "transport" ? routes : variant === "event" ? schoolEvents : mealPrograms;
  const canCreate = canManage && options.length > 0;

  useImperativeHandle(
    ref,
    () => ({
      openNew,
      canCreate,
    }),
    [openNew, canCreate],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className={hideCreateButton ? undefined : "flex flex-col gap-2 md:flex-row md:items-center md:justify-between"}>
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>
              {variant === "activity"
                ? t("desc_activity")
                : variant === "transport"
                  ? t("desc_transport")
                  : variant === "event"
                    ? t("desc_event")
                    : t("desc_meal")}
            </CardDescription>
          </div>
          {canManage && !hideCreateButton && (
            <Button type="button" onClick={openNew} className="gap-2 shrink-0" disabled={options.length === 0}>
              <Plus className="h-4 w-4" /> {t("new_rule")}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-8 w-8 animate-spin" /></div>
          ) : rules.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">{t("empty")}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr className="text-left">
                    <th className="p-3">{entityLabel}</th>
                    <th className="p-3">{t("col_target")}</th>
                    <th className="p-3">{t("col_value_period")}</th>
                    <th className="p-3">{t("col_recurrence")}</th>
                    <th className="p-3">{t("col_school_year")}</th>
                    {canManage && <th className="p-3 text-right">{t("col_actions")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => {
                    const eid =
                      "activity_id" in r
                        ? r.activity_id
                        : "route_id" in r
                          ? r.route_id
                          : "meal_program_id" in r
                            ? r.meal_program_id
                            : r.event_id;
                    const ename =
                      variant === "activity"
                        ? activities.find((x) => x.id === eid)?.name ?? t("em_dash")
                        : variant === "transport"
                          ? routes.find((x) => x.id === eid)?.name ?? t("em_dash")
                          : variant === "event"
                            ? schoolEvents.find((x) => x.id === eid)?.name ?? t("em_dash")
                            : mealPrograms.find((x) => x.id === eid)?.name ?? t("em_dash");
                    const yr = r.academic_year_id ? years.find((y) => y.id === r.academic_year_id)?.label : null;
                    return (
                      <tr key={r.id} className="border-t border-border">
                        <td className="p-3 font-medium">{ename}</td>
                        <td className="p-3">{formatTarget(r)}</td>
                        <td className="p-3">{Number(r.monthly_amount ?? 0).toLocaleString(localeTag)} Kz</td>
                        <td className="p-3">
                          <Badge variant="secondary">{formatRecurrenceLabel(r.recurrence)}</Badge>
                          {r.generate_all_upfront && (
                            <span className="ml-2 text-xs text-muted-foreground">{t("generated_upfront_suffix")}</span>
                          )}
                        </td>
                        <td className="p-3 text-muted-foreground">{yr ?? t("year_active")}</td>
                        {canManage && (
                          <td className="p-3 text-right">
                            {supportsRuleDetail && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="gap-1"
                                onClick={() => openRuleDetail(r)}
                                aria-label={t("aria_details")}
                              >
                                <Eye className="h-4 w-4" />
                              </Button>
                            )}
                            <Button type="button" size="sm" variant="ghost" className="gap-1" onClick={() => openEdit(r)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleteRule(r.id)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={ruleDialog}
        onOpenChange={(open) => {
          setRuleDialog(open);
          if (!open) {
            setRuleWizardStep(1);
            setShowExceptStudents(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingRule ? t("dialog_edit") : t("dialog_new")}</DialogTitle>
            <DialogDescription>{t("dialog_desc")}</DialogDescription>
          </DialogHeader>

          <div className="flex gap-2">
            {([1, 2, 3] as const).map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => {
                  if (step < ruleWizardStep) setRuleWizardStep(step);
                  else if (step > ruleWizardStep) {
                    for (let s = ruleWizardStep; s < step; s++) {
                      if (!validateRuleWizardStep(s as 1 | 2 | 3)) return;
                    }
                    setRuleWizardStep(step);
                  }
                }}
                className={cn(
                  "flex-1 rounded-xl border px-2 py-2 text-center transition-colors",
                  ruleWizardStep === step
                    ? "border-primary bg-primary/10 text-foreground"
                    : step < ruleWizardStep
                      ? "border-border bg-muted/40 text-foreground"
                      : "border-border text-muted-foreground",
                )}
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wide">
                  {step}. {t(`wizard_step_${step}`)}
                </span>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t(`wizard_step_${ruleWizardStep}_hint`, { entity: entityLabel })}</p>

          <div className="grid gap-4 py-1">
            {ruleWizardStep === 1 ? (
              <div className="grid gap-2">
                <Label>{entityLabel}</Label>
                <Select
                  value={ruleForm.entity_id}
                  onValueChange={(v) => {
                    setRuleForm((f) => ({ ...f, entity_id: v, student_ids: [] }));
                    void loadDialogEnrolledStudents(v);
                  }}
                >
                  <SelectTrigger className="bg-background">
                    <SelectValue placeholder={t("choose_entity", { entity: entityLabel })} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {ruleWizardStep === 2 ? (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["all_enrolled", "target_all_enrolled_option", "target_all_enrolled_hint"],
                      ["classrooms", "target_classrooms_option", "target_classrooms_hint"],
                      ["students", "target_students_option", "target_students_hint"],
                    ] as const
                  ).map(([value, titleKey, hintKey]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRuleForm((f) => ({ ...f, target_scope: value }))}
                      className={cn(
                        "rounded-xl border px-3 py-3 text-left transition-colors",
                        ruleForm.target_scope === value
                          ? "border-primary bg-primary/10 shadow-sm"
                          : "border-border bg-background hover:bg-muted/50",
                      )}
                    >
                      <span className="block text-sm font-semibold">{t(titleKey)}</span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                        {t(hintKey, { entity: entityLabel.toLowerCase() })}
                      </span>
                    </button>
                  ))}
                </div>

                {ruleForm.target_scope === "classrooms" && (
                  <div className="grid gap-2">
                    <Label className="flex items-center gap-2">
                      <Users className="h-4 w-4" /> {t("classrooms_label")}
                    </Label>
                    <ScrollArea className="h-44 rounded-md border border-border p-3">
                      {classroomsForYear.map((c) => (
                        <label key={c.id} className="flex cursor-pointer items-center gap-2 py-1">
                          <Checkbox
                            checked={ruleForm.classroom_ids.includes(c.id)}
                            onCheckedChange={(v) =>
                              setRuleForm((f) => ({
                                ...f,
                                classroom_ids: v
                                  ? [...f.classroom_ids, c.id]
                                  : f.classroom_ids.filter((x) => x !== c.id),
                              }))
                            }
                          />
                          <span className="text-sm">{c.name}</span>
                        </label>
                      ))}
                    </ScrollArea>
                  </div>
                )}

                {ruleForm.target_scope === "students" && (
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <Label>{t("students_label")}</Label>
                      {variant !== "event" && ruleForm.entity_id ? (
                        <span className="text-xs text-muted-foreground">
                          {dialogEnrolledLoading ? (
                            <span className="inline-flex items-center gap-1">
                              <Loader2 className="h-3 w-3 animate-spin" /> {t("loading_enrolled")}
                            </span>
                          ) : (
                            t("enrolled_count", { count: selectableStudents.length })
                          )}
                        </span>
                      ) : null}
                    </div>

                    {variant !== "event" && !ruleForm.entity_id ? (
                      <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        {t("select_entity_first", { entity: entityLabel.toLowerCase() })}
                      </div>
                    ) : dialogEnrolledLoading ? (
                      <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("loading_enrolled")}
                      </div>
                    ) : selectableStudents.length === 0 && variant !== "event" ? (
                      <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                        {t("no_enrolled_students", { entity: entityLabel.toLowerCase() })}
                      </div>
                    ) : (
                      <>
                        <Input
                          type="search"
                          placeholder={t("search_enrolled_placeholder")}
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                          className="h-8 bg-background text-xs"
                        />
                        <ScrollArea className="h-44 rounded-md border border-border p-3">
                          {filteredSelectableStudents.length === 0 ? (
                            <p className="py-4 text-center text-xs text-muted-foreground">{t("no_student_found")}</p>
                          ) : (
                            filteredSelectableStudents.map((s) => (
                              <label key={s.id} className="flex cursor-pointer items-center gap-2 py-1">
                                <Checkbox
                                  checked={ruleForm.student_ids.includes(s.id)}
                                  onCheckedChange={(v) =>
                                    setRuleForm((f) => ({
                                      ...f,
                                      student_ids: v
                                        ? [...f.student_ids, s.id]
                                        : f.student_ids.filter((x) => x !== s.id),
                                    }))
                                  }
                                />
                                <span className="text-sm">{s.full_name}</span>
                              </label>
                            ))
                          )}
                        </ScrollArea>
                      </>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    className="text-left text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => setShowExceptStudents((v) => !v)}
                  >
                    {showExceptStudents ? t("hide_except_students") : t("show_except_students")}
                  </button>
                  {showExceptStudents ? (
                    <ChargeRuleExceptStudentsField
                      students={
                        variant === "event"
                          ? students
                          : selectableStudents.length > 0
                            ? selectableStudents
                            : students
                      }
                      selectedIds={ruleForm.except_student_ids}
                      excludeFromListIds={ruleForm.target_scope === "students" ? ruleForm.student_ids : []}
                      onChange={(ids) => setRuleForm((f) => ({ ...f, except_student_ids: ids }))}
                    />
                  ) : null}
                </div>
              </>
            ) : null}

            {ruleWizardStep === 3 ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label>{t("amount_per_period")}</Label>
                    <Input
                      type="number"
                      min={0}
                      className="bg-background"
                      value={ruleForm.monthly_amount}
                      onChange={(e) => setRuleForm((f) => ({ ...f, monthly_amount: e.target.value }))}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>{t("due_day")}</Label>
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      className="bg-background"
                      value={ruleForm.due_day}
                      onChange={(e) => setRuleForm((f) => ({ ...f, due_day: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>{t("recurrence_label")}</Label>
                  <Select
                    value={ruleForm.recurrence}
                    onValueChange={(v) => setRuleForm((f) => ({ ...f, recurrence: v as FeeRecurrence }))}
                  >
                    <SelectTrigger className="bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(recurrenceLabels) as FeeRecurrence[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {recurrenceLabels[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <ChargeRulePeriodFields
                  startValue={ruleForm.billing_period_start}
                  endValue={ruleForm.billing_period_end}
                  onStartChange={(v) => setRuleForm((f) => ({ ...f, billing_period_start: v }))}
                  onEndChange={(v) => setRuleForm((f) => ({ ...f, billing_period_end: v }))}
                  startLabel={t("billing_period_start")}
                  endLabel={t("billing_period_end")}
                  hint={t("periods_hint")}
                />

                <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
                  <div>
                    <Label className="text-sm font-medium">{t("generate_all_upfront_label")}</Label>
                    <p className="text-xs text-muted-foreground">{t("generate_all_upfront_hint")}</p>
                  </div>
                  <Switch
                    checked={ruleForm.generate_all_upfront}
                    onCheckedChange={(v) => setRuleForm((f) => ({ ...f, generate_all_upfront: v }))}
                  />
                </div>

                <div className="grid gap-2">
                  <Label>{t("notes_optional")}</Label>
                  <Textarea
                    rows={2}
                    className="bg-background"
                    value={ruleForm.notes}
                    onChange={(e) => setRuleForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
              </>
            ) : null}
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
            <Button type="button" variant="ghost" onClick={() => setRuleDialog(false)}>
              {t("cancel")}
            </Button>
            <div className="flex flex-wrap justify-end gap-2">
              {ruleWizardStep > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRuleWizardStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
                >
                  {t("wizard_back")}
                </Button>
              ) : null}
              {ruleWizardStep < 3 ? (
                <Button type="button" onClick={goRuleWizardNext}>
                  {t("wizard_next")}
                </Button>
              ) : (
                <Button type="button" onClick={() => void saveRule()}>
                  {editingRule ? t("wizard_save_edit") : t("wizard_save")}
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {supportsRuleDetail && (
        <Dialog
          open={ruleDetailOpen}
          onOpenChange={(o) => {
            setRuleDetailOpen(o);
            if (!o) {
              setRuleDetailRule(null);
              setRuleDetailYearId(null);
              setRuleDetailGeneratingKey(null);
              setRuleDetailFees([]);
              setRuleDetailEnrolledIds(new Set());
            }
          }}
        >
          <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col">
            <DialogHeader>
              <DialogTitle>{t("rule_detail_title")}</DialogTitle>
              <DialogDescription>{ruleDetailDesc}</DialogDescription>
            </DialogHeader>
            {ruleDetailRule ? (
              <div className="grid min-h-0 flex-1 content-start gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/25 p-3 text-sm">
                  <div className="min-w-[200px] space-y-1">
                    <p className="font-medium text-foreground">
                      {t("detail_target_prefix", { target: formatTarget(ruleDetailRule) })}
                    </p>
                    <p className="text-muted-foreground">
                      {t("detail_recurrence_amount_due", {
                        recurrence: formatRecurrenceLabel(ruleDetailRule.recurrence),
                        amount: fmtAoa(Number(ruleDetailRule.monthly_amount)),
                        due: t("due_day_short", { day: ruleDetailRule.due_day }),
                      })}
                    </p>
                    <p className="text-muted-foreground">
                      {t("detail_calendar_line", {
                        start: formatBillingPeriodRange(
                          billingMonthKeysFromRule(
                            ruleDetailRule,
                            years.find((y) => y.id === ruleDetailYearId),
                          ).start,
                          billingMonthKeysFromRule(
                            ruleDetailRule,
                            years.find((y) => y.id === ruleDetailYearId),
                          ).end,
                          monthNamesLong,
                          localeTag,
                        ),
                        end: "",
                        periods: t("period_count", { count: ruleDetailRule.months_count }),
                      })}
                    </p>
                    <p className="text-muted-foreground">
                      {t("detail_all_upfront", {
                        value: ruleDetailRule.generate_all_upfront ? t("yes") : t("no"),
                      })}
                    </p>
                  </div>
                  <div className="grid min-w-[220px] gap-1.5">
                    <Label className="text-xs">{t("school_year_label")}</Label>
                    <Select value={ruleDetailYearId ?? ""} onValueChange={(v) => setRuleDetailYearId(v)}>
                      <SelectTrigger className="bg-card">
                        <SelectValue placeholder={tuitionT("school_year_placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {years.map((y) => (
                          <SelectItem key={y.id} value={y.id}>
                            {y.label}
                            {y.is_active ? t("active_suffix") : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      className="mt-1"
                      disabled={!ruleDetailYearId || ruleDetailFeesLoading || !!ruleDetailGeneratingKey}
                      onClick={async () => {
                        if (!ruleDetailRule || !ruleDetailYearId) return;
                        const pending = ruleDetailRows.filter((r) => !r.fee);
                        if (pending.length === 0) {
                          toast({ title: "Todas as cobranças já foram geradas." });
                          return;
                        }
                        setRuleDetailGeneratingKey("__all__");
                        let total = 0;
                        const rpc = domainChargeRpcName(variant);
                        for (const row of pending) {
                          const { data } = await supabase.rpc(rpc as "generate_activity_fee_for_rule_period", {
                            _student_id: row.studentId,
                            _academic_year_id: ruleDetailYearId,
                            _charge_rule_id: ruleDetailRule.id,
                            _period_index: row.periodIndex,
                          });
                          total += typeof data === "number" ? data : 0;
                        }
                        setRuleDetailGeneratingKey(null);
                        toast({ title: `${total} cobrança(s) gerada(s)` });
                        void loadRuleDetailData(ruleDetailRule, ruleDetailYearId);
                      }}
                    >
                      {ruleDetailGeneratingKey === "__all__" ? "A gerar..." : "Gerar todas"}
                    </Button>
                  </div>
                </div>
                {ruleDetailFeesLoading ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : !ruleDetailYearStart ? (
                  <p className="text-sm text-destructive">{t("year_has_no_start_error")}</p>
                ) : ruleDetailRows.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">{t("rule_detail_empty")}</p>
                ) : (
                  <ScrollArea className="max-h-[min(420px,calc(85vh-14rem))] rounded-lg border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/40 text-left text-muted-foreground">
                          <th className="px-3 py-2.5 font-medium">{tuitionT("detail_tbl_student")}</th>
                          <th className="px-3 py-2.5 font-medium">{tuitionT("detail_tbl_period")}</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">{tuitionT("detail_tbl_due")}</th>
                          <th className="px-3 py-2.5 font-medium">{tuitionT("detail_tbl_amount")}</th>
                          <th className="px-3 py-2.5 font-medium">{tuitionT("detail_tbl_state")}</th>
                          <th className="px-3 py-2.5 text-right font-medium">{tuitionT("detail_tbl_action_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ruleDetailRows.map((row) => {
                          const genKey = `${row.studentId}-${row.periodIndex}`;
                          const busy = ruleDetailGeneratingKey === genKey;
                          return (
                            <tr key={row.key} className="border-b border-border/60 bg-card">
                              <td className="px-3 py-2 font-medium">{row.studentName}</td>
                              <td className="px-3 py-2 text-muted-foreground">{row.monthLabel}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                                {new Date(`${row.dueIso}T12:00:00`).toLocaleDateString(localeTag)}
                              </td>
                              <td className="px-3 py-2">
                                {row.fee ? (
                                  <span className="font-semibold">{fmtAoa(Number(row.fee.amount_due))}</span>
                                ) : (
                                  <span className="text-muted-foreground">{fmtAoa(row.baseEstimate)}</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {row.fee ? (
                                  row.fee.is_paid ? (
                                    <Badge className="bg-pastel-green text-pastel-green-foreground">
                                      {tuitionT("status_paid")}
                                    </Badge>
                                  ) : (
                                    <Badge variant="secondary">{tuitionT("badge_generated")}</Badge>
                                  )
                                ) : (
                                  <Badge variant="outline">{tuitionT("badge_pending_generate")}</Badge>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {!row.fee && canManage ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="gap-1"
                                    disabled={busy}
                                    onClick={() => void generateRulePeriodFee(row.studentId, row.periodIndex)}
                                  >
                                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                                    {t("generate_one")}
                                  </Button>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollArea>
                )}
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setRuleDetailOpen(false)}>
                {t("close")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog open={!!deleteRule} onOpenChange={(o) => !o && setDeleteRule(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("delete_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>{t("delete_confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
});
