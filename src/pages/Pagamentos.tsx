import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Loader2, Plus, Pencil, Trash2, PlayCircle, Bell, Search, CheckCircle2, XCircle, Eye, FileText, Upload, Bus,
  GraduationCap, FileDown, Utensils, CalendarDays, MoreVertical, Ban, Receipt, ExternalLink, Wallet, Copy,
} from "lucide-react";
import { isMobileAppExperience, showPageKpiCards } from "@/lib/nativeApp";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { GRADE_LEVELS } from "@/lib/grade-levels";
import { useAuth } from "@/hooks/useAuth";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { useHomeroomStudentIds } from "@/hooks/useHomeroomStudentIds";
import { useParentChildren } from "@/hooks/useParentChildren";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { PageLoadingSkeleton } from "@/components/dashboard/PageLoadingSkeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useUserRole } from "@/hooks/useUserRole";
import { canCancelFiscalInvoice, canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import type { GuardianPaymentMode } from "@/lib/guardianPayment";
import { encarregadosUsamAnexo, normalizeGuardianPaymentMode } from "@/lib/guardianPayment";
import {
  formatEmitFiscalInvoicesFailureDescription,
  invokeEmitFiscalInvoices,
  type EmitFiscalInvoicesResult,
} from "@/lib/fiscal/invokeEmitFiscalInvoices";
import { emitFiscalInvoiceDirect } from "@/lib/fiscal/emitFiscalInvoiceDirect";
import { invokeIssueFiscalDocumentForPayment } from "@/lib/fiscal/invokeIssueFiscalDocument";
import { invokeEmitPaymentReceipt } from "@/lib/fiscal/invokeEmitPaymentReceipt";
import { sendNotificationWithPush } from "@/lib/notifications/sendNotificationWithPush";
import { chargePortalAbsoluteUrl } from "@/lib/chargePortalLinks";
import { downloadFiscalInvoicePdfById, guardianInvoiceViewPath, openFiscalInvoiceForGuardian, openFiscalInvoicePdfInNewTab, shouldOpenInvoiceInAppView } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { invokeCancelFiscalInvoice } from "@/lib/fiscal/invokeCancelFiscalInvoice";
import { invokeEstornoRE } from "@/lib/fiscal/invokeEstornoRE";
import { suggestDocTypeForPayment } from "@/lib/fiscal/fiscalGuards";
import { invokeCreditNote } from "@/lib/fiscal/invokeCreditNote";
import { downloadCreditNotePdfById } from "@/lib/fiscal/downloadCreditNotePdf";
import { CreditNoteBadge } from "@/components/fiscal/CreditNoteBadge";
import { CreditNoteModal } from "@/components/fiscal/CreditNoteModal";
import { processStudentPayment, type ExcessMode } from "@/lib/fiscal/processStudentPayment";
import { getStudentCreditBalance } from "@/lib/fiscal/studentCreditService";
import { applyStudentCreditToCharge } from "@/lib/fiscal/applyStudentCreditToCharge";
import { ApplyStudentCreditDialog } from "@/components/finance/ApplyStudentCreditDialog";
import {
  ChargesList,
  type ChargeListMenuItem,
  type ChargeListRow,
  type ChargeListStatus,
} from "@/components/finance/ChargesList";
import {
  FISCAL_CANCELLATION_REASON_CODES,
  type FiscalCancellationReasonCode,
  resolveCancellationReasonText,
} from "@/lib/fiscal/cancellationReasons";
import {
  CREDIT_NOTE_REASON_CODES,
  type CreditNoteReasonCode,
  resolveCreditNoteReasonText,
} from "@/lib/fiscal/creditNoteReasons";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { uploadFileToR2, R2UploadError } from "@/lib/r2/uploadFileToR2";
import { openFileUrl } from "@/lib/r2/resolveFileUrl";
import { ChargeRulePeriodFields } from "@/components/finance/ChargeRulePeriodFields";
import { ChargeRuleExceptStudentsField } from "@/components/finance/ChargeRuleExceptStudentsField";
import { backfillTuitionFeesForRuleClient } from "@/lib/finance/backfillRecurringCharges";
import {
  billingMonthKeysFromRule,
  chargeRuleDueDateForPeriodIndex,
  defaultBillingMonthKeys,
  formatBillingPeriodRange,
  rulePeriodPayloadFromMonthKeys,
} from "@/lib/finance/chargeRuleBillingPeriod";
import { cn } from "@/lib/utils";

type StaffValidatedInsertResult = { error: string | null; paymentId?: string };

type FeeTargetScope = "grade_level" | "classrooms" | "students";
type FeeRecurrence = "monthly" | "quarterly" | "semester" | "yearly";

const CALENDAR_MONTHS_FALLBACK_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
] as const;

function recurrenceStepMonths(r: FeeRecurrence): number {
  if (r === "quarterly") return 3;
  if (r === "semester") return 6;
  if (r === "yearly") return 12;
  return 1;
}

type FeeRule = {
  id: string;
  school_id: string;
  academic_year_id: string | null;
  grade_level: string | null;
  monthly_amount: number;
  due_day: number;
  months_count: number;
  start_month: number;
  end_month: number | null;
  billing_start_date?: string | null;
  billing_end_date?: string | null;
  notes: string | null;
  target_scope: string;
  recurrence: string;
  generate_all_upfront: boolean;
  fee_rule_classrooms?: { classroom_id: string }[] | null;
  fee_rule_students?: { student_id: string }[] | null;
  fee_rule_except_students?: { student_id: string }[] | null;
};

function formatFeeRuleTarget(r: FeeRule, tuitionT: (key: string, options?: Record<string, unknown>) => string): string {
  const ts = r.target_scope || "grade_level";
  const nStudents = r.fee_rule_students?.length ?? 0;
  if (ts === "students") return tuitionT("fee_target_student", { count: nStudents });
  const nRooms = r.fee_rule_classrooms?.length ?? 0;
  if (ts === "classrooms") return tuitionT("fee_target_class", { count: nRooms });
  return r.grade_level ?? "—";
}

function formatRecurrenceLabel(r: string | undefined, labels: Record<FeeRecurrence, string>): string {
  const k = (r as FeeRecurrence) || "monthly";
  return labels[k] ?? String(r ?? "");
}

type AcademicYear = { id: string; label: string; is_active: boolean | null; start_date?: string | null; end_date?: string | null };
type StudentLite = { id: string; full_name: string; classroom_id: string | null };
type ClassroomLite = { id: string; name: string; academic_year_id?: string | null; grade_level?: string | null };

type FeeListRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  month_index: number | null;
  student_id: string | null;
  academic_year_id: string | null;
  late_fee_amount?: number | null;
  interest_amount?: number | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
};

function feeTotalDue(fee: { amount_due: number; late_fee_amount?: number | null; interest_amount?: number | null }) {
  return (Number(fee.amount_due) || 0) + (Number(fee.late_fee_amount) || 0) + (Number(fee.interest_amount) || 0);
}

/** Alunos abrangidos por esta regra no ano lectivo seleccionado (pré-visualização; a RPC valida prioridade entre regras). */
function studentsMatchingFeeRule(
  rule: FeeRule,
  yearId: string | null | undefined,
  studentList: StudentLite[],
  roomList: ClassroomLite[],
): StudentLite[] {
  if (!yearId) return [];
  if (rule.academic_year_id && rule.academic_year_id !== yearId) return [];

  const yearClsIds = new Set(roomList.filter((c) => c.academic_year_id === yearId).map((c) => c.id));
  const ts = rule.target_scope || "grade_level";

  const exceptIds = new Set((rule.fee_rule_except_students ?? []).map((x) => x.student_id));

  if (ts === "students") {
    const allow = new Set((rule.fee_rule_students ?? []).map((x) => x.student_id));
    return studentList.filter((s) => allow.has(s.id) && !exceptIds.has(s.id));
  }

  if (ts === "classrooms") {
    const allowCls = new Set((rule.fee_rule_classrooms ?? []).map((x) => x.classroom_id));
    return studentList.filter(
      (s) =>
        !exceptIds.has(s.id) &&
        !!(s.classroom_id && allowCls.has(s.classroom_id) && yearClsIds.has(s.classroom_id)),
    );
  }

  const gl = rule.grade_level;
  if (!gl) return [];
  const clsGrade = new Map(
    roomList.filter((c) => c.academic_year_id === yearId).map((c) => [c.id, c.grade_level ?? null]),
  );
  return studentList.filter((s) => {
    if (exceptIds.has(s.id)) return false;
    if (!s.classroom_id || !yearClsIds.has(s.classroom_id)) return false;
    return clsGrade.get(s.classroom_id) === gl;
  });
}

function findTuitionFeeForPeriod(
  fees: FeeListRow[],
  studentId: string,
  yearId: string | null | undefined,
  monthIndex: number,
  dueIso: string,
): FeeListRow | null {
  if (!yearId) return null;
  const hits = fees.filter(
    (f) => f.student_id === studentId && f.academic_year_id === yearId && Number(f.month_index) === monthIndex,
  );
  if (hits.length === 0) return null;
  const exact = hits.find((f) => (f.due_date ?? "").slice(0, 10) === dueIso);
  return exact ?? hits[0] ?? null;
}

type PaymentListRow = {
  id: string;
  student_fee_id: string | null;
  activity_fee_id: string | null;
  transport_fee_id: string | null;
  meal_fee_id?: string | null;
  enrollment_fee_id?: string | null;
  event_fee_id?: string | null;
  amount_paid: number;
  method: string | null;
  status: string;
  proof_url: string | null;
  payment_date: string | null;
  notes: string | null;
  rejection_reason: string | null;
  submitted_by: string | null;
  invoice_id?: string | null;
  has_credit_note?: boolean | null;
  credit_note_id?: string | null;
  credit_note_number?: string | null;
  credited_amount?: number | null;
  credited_at?: string | null;
};

type InvoiceListItem = {
  invoiceId: string;
  documentNumber: string;
  invoiceStatus: "N" | "A";
  pdfUrl?: string | null;
  creditStatus?: "NONE" | "PARTIALLY_CREDITED" | "FULLY_CREDITED" | null;
  creditedAmount?: number | null;
  creditNoteId?: string | null;
  creditNoteNumber?: string | null;
  creditReason?: string | null;
  /** Abate de crédito do aluno aplicado nesta fatura (Kz). */
  studentCreditApplied?: number | null;
};

/** Extrai montante de «Abate de crédito: 1.500 Kz» nas notas do pagamento. */
function parseStudentCreditFromNotes(notes: string | null | undefined): number {
  if (!notes) return 0;
  const m = /Abate de cr[eé]dito:\s*([\d.\s]+(?:,\d+)?)/i.exec(notes);
  if (!m?.[1]) return 0;
  const raw = m[1].replace(/\s/g, "");
  if (raw.includes(",")) {
    return Math.max(0, Number(raw.replace(/\./g, "").replace(",", ".")) || 0);
  }
  const parts = raw.split(".");
  if (parts.length > 1 && parts[parts.length - 1].length === 3) {
    return Math.max(0, Number(parts.join("")) || 0);
  }
  return Math.max(0, Number(raw) || 0);
}


type ActivityFeeRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  month_index: number | null;
  student_id: string;
  activity_id: string;
  enrollment_id: string;
  academic_year_id: string | null;
  late_fee_amount?: number | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
  activity?: { id: string; name: string; category: string | null } | null;
};

type TransportFeeRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  month_index: number | null;
  student_id: string;
  route_id: string;
  enrollment_id: string;
  academic_year_id: string | null;
  late_fee_amount?: number | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
  route?: { id: string; name: string } | null;
};

type MealFeeRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  month_index: number | null;
  student_id: string;
  meal_program_id: string;
  enrollment_id: string;
  academic_year_id: string | null;
  late_fee_amount?: number | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
  meal_program?: { id: string; name: string } | null;
};

type EventFeeRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  month_index: number | null;
  student_id: string;
  event_id: string;
  academic_year_id: string | null;
  late_fee_amount?: number | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
  event?: { id: string; title: string; event_date: string } | null;
};

type EnrollmentFeeRow = {
  id: string;
  amount_due: number;
  due_date: string;
  is_paid: boolean | null;
  fee_type: "NEW" | "RENEWAL";
  student_id: string;
  enrollment_id: string | null;
  academic_year_id: string | null;
  invoice_id?: string | null;
  student?: {
    id: string;
    full_name: string;
    parent_id: string | null;
    classroom_id: string | null;
    classroom?: { id: string; name: string } | null;
  } | null;
  academic_year?: { id: string; label: string } | null;
};

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

/** Particiona lista de IDs para consultas `.in(...)` dentro dos limites do PostgREST. */
function chunkBySize<T>(items: readonly T[], size: number): T[][] {
  if (size <= 0) return [items.slice()];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type PagamentosFinancePageMode =
  | "all"
  | "tuition"
  | "activityCharges"
  | "transportCharges"
  | "mealCharges"
  | "eventCharges"
  | "enrollmentCharges";

/** `tuition` = página Propinas. `all` = hub Financeiro. Demais modos: listas embutidas nos módulos de produto. */
export function PagamentosFinanceHub({
  financePage,
  hidePageChrome = false,
  reloadToken = 0,
}: {
  financePage: PagamentosFinancePageMode;
  /** Esconde título/subtítulo da página (hub Financeiro ou banner do módulo). */
  hidePageChrome?: boolean;
  /** Incrementar para forçar novo fetch (ex.: após recuperar cobrança). */
  reloadToken?: number;
}) {
  const { t: tPages } = useTranslation("pages");
  const { t: tCommon, i18n } = useTranslation("common");
  const native = isMobileAppExperience();
  const navigate = useNavigate();

  const monthNamesLong = useMemo(() => {
    const arr = tCommon("dashboard.calendar_months_long", { returnObjects: true });
    return Array.isArray(arr) && arr.length === 12 ? (arr as string[]) : [...CALENDAR_MONTHS_FALLBACK_PT];
  }, [tCommon, i18n.language]);

  const recurrenceLabels = useMemo(
    (): Record<FeeRecurrence, string> => ({
      monthly: tPages("pagamentos.recurrence.monthly"),
      quarterly: tPages("pagamentos.recurrence.quarterly"),
      semester: tPages("pagamentos.recurrence.semester"),
      yearly: tPages("pagamentos.recurrence.yearly"),
    }),
    [tPages],
  );

  const dateLocaleTag =
    i18n.language?.startsWith("fr") ? "fr-FR" : i18n.language?.startsWith("pt") ? "pt-PT" : "en-GB";

  const tuitionT = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      tPages(`pagamentos.propinas.${key}`, options ?? ({} as Record<string, unknown>)),
    [tPages],
  );

  const embeddedT = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      tPages(`pagamentos_embedded.${key}`, options ?? ({} as Record<string, unknown>)),
    [tPages],
  );

  const allChargesMode = financePage === "all";
  const tuitionOnly = financePage === "tuition";
  const activityChargesOnly = financePage === "activityCharges";
  const transportChargesOnly = financePage === "transportCharges";
  const mealChargesOnly = financePage === "mealCharges";
  const eventChargesOnly = financePage === "eventCharges";
  const enrollmentChargesOnly = financePage === "enrollmentCharges";
  const chargesEmbeddedOnly =
    activityChargesOnly ||
    transportChargesOnly ||
    mealChargesOnly ||
    eventChargesOnly ||
    enrollmentChargesOnly;
  const showTuitionFees = tuitionOnly || allChargesMode;
  const showActivityFees = activityChargesOnly || allChargesMode;
  const showTransportFees = transportChargesOnly || allChargesMode;
  const showMealFees = mealChargesOnly || allChargesMode;
  const showEventFees = eventChargesOnly || allChargesMode;
  const showEnrollmentFees = enrollmentChargesOnly || allChargesMode;
  const showTuitionRules = tuitionOnly && !hidePageChrome;

  const embeddedVariantKey = activityChargesOnly
    ? "activity"
    : transportChargesOnly
      ? "transport"
      : mealChargesOnly
        ? "meal"
        : eventChargesOnly
          ? "event"
          : enrollmentChargesOnly
            ? "enrollment"
            : null;
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [usaFaturacaoExterna, setUsaFaturacaoExterna] = useState(false);
  const { role } = useUserRole();
  const { user } = useAuth();
  const teacherUserId = user?.id ?? null;
  const { ids: homeroomStudentIds, loading: homeroomStudentsLoading } = useHomeroomStudentIds(
    schoolId,
    role,
    teacherUserId,
  );
  const canValidatePaymentProofs = canValidateSchoolPaymentProofs(role);
  const canCancelInvoice = canCancelFiscalInvoice(role);

  const fiscalT = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      tPages(`pagamentos.fiscal_invoice.${key}`, options ?? ({} as Record<string, unknown>)),
    [tPages],
  );
  const {
    isParent,
    childIds,
    allChildIds,
    children: parentChildren,
    classroomIds: parentClassroomIds,
    loading: parentLoading,
  } = useParentChildren();
  const { selectedYearId: globalAcademicYearId } = useAcademicYear();
  const [searchParams] = useSearchParams();
  const [tuitionTab, setTuitionTab] = useState<"fees" | "rules">("fees");
  const [allModeChargesTab, setAllModeChargesTab] = useState("fees");
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [activeYearId, setActiveYearId] = useState<string | null>(null);
  const [rules, setRules] = useState<FeeRule[]>([]);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [loading, setLoading] = useState(true);

  const [ruleDialog, setRuleDialog] = useState(false);
  const [ruleWizardStep, setRuleWizardStep] = useState<1 | 2 | 3>(1);
  const [showTuitionExceptStudents, setShowTuitionExceptStudents] = useState(false);
  const [editingRule, setEditingRule] = useState<FeeRule | null>(null);
  const [ruleStudentSearch, setRuleStudentSearch] = useState("");
  const [ruleForm, setRuleForm] = useState({
    target_scope: "grade_level" as FeeTargetScope,
    grade_level: "",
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

  const [ruleDetailOpen, setRuleDetailOpen] = useState(false);
  const [ruleDetailRule, setRuleDetailRule] = useState<FeeRule | null>(null);
  const [ruleDetailYearId, setRuleDetailYearId] = useState<string | null>(null);
  const [ruleDetailGeneratingKey, setRuleDetailGeneratingKey] = useState<string | null>(null);

  const [allFees, setAllFees] = useState<FeeListRow[]>([]);
  const [feeFilter, setFeeFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [feeClassroomFilter, setFeeClassroomFilter] = useState<string>("all");
  const [feeSearch, setFeeSearch] = useState("");
  const [remindingFeeId, setRemindingFeeId] = useState<string | null>(null);
  const [classrooms, setClassrooms] = useState<ClassroomLite[]>([]);
  const [payments, setPayments] = useState<PaymentListRow[]>([]);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [emittingFtFeeId, setEmittingFtFeeId] = useState<string | null>(null);
  const [bulkValidating, setBulkValidating] = useState(false);
  const [bulkRemindingTuition, setBulkRemindingTuition] = useState(false);
  const [bulkSelectedActivityFeeIds, setBulkSelectedActivityFeeIds] = useState<Set<string>>(() => new Set());
  const [bulkSelectedTransportFeeIds, setBulkSelectedTransportFeeIds] = useState<Set<string>>(() => new Set());
  const [bulkSelectedMealFeeIds, setBulkSelectedMealFeeIds] = useState<Set<string>>(() => new Set());
  const [bulkSelectedEnrollmentFeeIds, setBulkSelectedEnrollmentFeeIds] = useState<Set<string>>(() => new Set());
  const [bulkSelectedEventFeeIds, setBulkSelectedEventFeeIds] = useState<Set<string>>(() => new Set());
  /** Propinas (student_fees): selecção na lista principal e em «Comprovativos a validar». */
  const [bulkSelectedTuitionFeeIds, setBulkSelectedTuitionFeeIds] = useState<Set<string>>(() => new Set());
  const [guardianPaymentMode, setGuardianPaymentMode] = useState<GuardianPaymentMode>("proof_attachment");
  const [schoolBankIban, setSchoolBankIban] = useState<string | null>(null);
  const [rejectDialog, setRejectDialog] = useState<PaymentListRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const usarAnexoEncarregado = encarregadosUsamAnexo(guardianPaymentMode);

  // Activity fees (extracurriculares)
  const [allActivityFees, setAllActivityFees] = useState<ActivityFeeRow[]>([]);
  const [activityPayments, setActivityPayments] = useState<PaymentListRow[]>([]);
  const [actFilter, setActFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [actActivityFilter, setActActivityFilter] = useState<string>("all");
  const [actSearch, setActSearch] = useState("");
  const [activitiesList, setActivitiesList] = useState<Array<{ id: string; name: string }>>([]);
  const [remindingActFeeId, setRemindingActFeeId] = useState<string | null>(null);

  // Transport fees
  const [allTransportFees, setAllTransportFees] = useState<TransportFeeRow[]>([]);
  const [transportPayments, setTransportPayments] = useState<PaymentListRow[]>([]);
  const [trFilter, setTrFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [trRouteFilter, setTrRouteFilter] = useState<string>("all");
  const [trSearch, setTrSearch] = useState("");
  const [routesList, setRoutesList] = useState<Array<{ id: string; name: string }>>([]);
  const [remindingTrFeeId, setRemindingTrFeeId] = useState<string | null>(null);

  const [allMealFees, setAllMealFees] = useState<MealFeeRow[]>([]);
  const [mealPayments, setMealPayments] = useState<PaymentListRow[]>([]);
  const [meFilter, setMeFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [meProgramFilter, setMeProgramFilter] = useState<string>("all");
  const [meSearch, setMeSearch] = useState("");
  const [mealProgramsList, setMealProgramsList] = useState<Array<{ id: string; name: string }>>([]);
  const [remindingMeFeeId, setRemindingMeFeeId] = useState<string | null>(null);

  const [allEventFees, setAllEventFees] = useState<EventFeeRow[]>([]);
  const [eventPayments, setEventPayments] = useState<PaymentListRow[]>([]);
  const [evFilter, setEvFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [evEventFilter, setEvEventFilter] = useState<string>("all");
  const [evSearch, setEvSearch] = useState("");
  const [eventsList, setEventsList] = useState<Array<{ id: string; title: string }>>([]);
  const [remindingEvFeeId, setRemindingEvFeeId] = useState<string | null>(null);

  // Enrollment fees (matrículas / renovações)
  const [allEnrollmentFees, setAllEnrollmentFees] = useState<EnrollmentFeeRow[]>([]);
  const [enrollmentPayments, setEnrollmentPayments] = useState<PaymentListRow[]>([]);
  const [enFilter, setEnFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [enTypeFilter, setEnTypeFilter] = useState<"all" | "NEW" | "RENEWAL">("all");
  const [enSearch, setEnSearch] = useState("");
  const [remindingEnFeeId, setRemindingEnFeeId] = useState<string | null>(null);

  /** Fatura fiscal (FACTURA‑RECIBO) por id de pagamento e por id de cobrança — para ícone/link na lista. */
  const [invoiceByPaymentId, setInvoiceByPaymentId] = useState<Record<string, InvoiceListItem>>({});
  const [invoiceByFeeId, setInvoiceByFeeId] = useState<Record<string, InvoiceListItem>>({});
  /** Abate de crédito do aluno por pagamento (fallback quando ainda não há fatura). */
  const [studentCreditByPaymentId, setStudentCreditByPaymentId] = useState<Record<string, number>>({});
  const [creditNoteModalTarget, setCreditNoteModalTarget] = useState<{
    invoiceId: string;
    documentNumber: string;
    grossTotal: number;
    alreadyCredited?: number;
    items?: Array<{ description: string; amount: number; ivaPct?: number }>;
  } | null>(null);
  const [downloadingInvoicePdfId, setDownloadingInvoicePdfId] = useState<string | null>(null);
  const [cancelInvoiceDialog, setCancelInvoiceDialog] = useState<{
    invoiceId: string;
    documentNumber: string;
    paymentId?: string;
    feeId?: string;
  } | null>(null);

  const [cancelReasonCode, setCancelReasonCode] = useState<FiscalCancellationReasonCode>("data_error_nif");
  const [cancelReasonOther, setCancelReasonOther] = useState("");
  const [cancellingInvoiceId, setCancellingInvoiceId] = useState<string | null>(null);

  // Credit Note dialog states
  const [creditNoteDialog, setCreditNoteDialog] = useState<{
    invoiceId: string;
    documentNumber: string;
    paymentId: string;
    grossTotal: number;
  } | null>(null);
  const [creditNoteReasonCode, setCreditNoteReasonCode] = useState<CreditNoteReasonCode>("data_error");
  const [creditNoteReasonOther, setCreditNoteReasonOther] = useState("");
  const [creditNotePartialAmount, setCreditNotePartialAmount] = useState("");
  const [emittingCreditNoteId, setEmittingCreditNoteId] = useState<string | null>(null);

  // Staff "registar pagamento" dialog (works for both tuition and activity fees)
  const [recordDialog, setRecordDialog] = useState<
    | { kind: "fee"; fee: FeeListRow }
    | { kind: "activity"; fee: ActivityFeeRow }
    | { kind: "transport"; fee: TransportFeeRow }
    | { kind: "meal"; fee: MealFeeRow }
    | { kind: "event"; fee: EventFeeRow }
    | { kind: "enrollment"; fee: EnrollmentFeeRow }
    | null
  >(null);
  const recordSteps = useDialogSteps(!!recordDialog);
  const [recordFile, setRecordFile] = useState<File | null>(null);
  const [recordAmount, setRecordAmount] = useState("");
  const [recordMethod, setRecordMethod] = useState("transferencia");
  const [recordNotes, setRecordNotes] = useState("");
  const [recordUploading, setRecordUploading] = useState(false);
  const [recordExcessMode, setRecordExcessMode] = useState<ExcessMode | null>(null);
  const [recordCreditBalance, setRecordCreditBalance] = useState(0);
  const [recordApplyCredit, setRecordApplyCredit] = useState(true);
  const [recordCreditAmount, setRecordCreditAmount] = useState("");
  /** Só emite FR no registo presencial se o utilizador autorizar */
  const [recordEmitInvoice, setRecordEmitInvoice] = useState(false);

  const creditPromptResolveRef = useRef<((amount: number) => void) | null>(null);
  const [creditPrompt, setCreditPrompt] = useState<{
    available: number;
    chargeAmount: number;
    lateFeeAmount?: number;
    studentName?: string | null;
  } | null>(null);

  /** Encarregado: pagar todas as propinas pendentes de todos os filhos numa só operação. */
  const [familyPayAllOpen, setFamilyPayAllOpen] = useState(false);
  const [familyPayAllFees, setFamilyPayAllFees] = useState<FeeListRow[]>([]);
  const [familyPayAllLoading, setFamilyPayAllLoading] = useState(false);
  const [familyPayAllFile, setFamilyPayAllFile] = useState<File | null>(null);
  const [familyPayAllMethod, setFamilyPayAllMethod] = useState("transferencia");
  const [familyPayAllNotes, setFamilyPayAllNotes] = useState("");
  const [familyPayAllUploading, setFamilyPayAllUploading] = useState(false);

  // Status change dialog
  const [statusChangeDialog, setStatusChangeDialog] = useState<
    | { kind: "fee"; fee: FeeListRow; payment: PaymentListRow | null }
    | { kind: "activity"; fee: ActivityFeeRow; payment: PaymentListRow | null }
    | { kind: "transport"; fee: TransportFeeRow; payment: PaymentListRow | null }
    | { kind: "meal"; fee: MealFeeRow; payment: PaymentListRow | null }
    | { kind: "event"; fee: EventFeeRow; payment: PaymentListRow | null }
    | { kind: "enrollment"; fee: EnrollmentFeeRow; payment: PaymentListRow | null }
    | null
  >(null);
  const [newStatus, setNewStatus] = useState<"paid" | "unpaid" | "rejected">("paid");
  const [statusChanging, setStatusChanging] = useState(false);
  /** Só emite fatura ao marcar como pago se o utilizador autorizar */
  const [statusEmitInvoice, setStatusEmitInvoice] = useState(false);
  const [statusCreditBalance, setStatusCreditBalance] = useState(0);
  const [statusApplyCredit, setStatusApplyCredit] = useState(true);
  const [statusCreditAmount, setStatusCreditAmount] = useState("");
  const [statusCreditLoading, setStatusCreditLoading] = useState(false);

  type ChargeKind = "fee" | "activity" | "transport" | "meal" | "event" | "enrollment";
  type EditableChargeFee =
    | FeeListRow
    | ActivityFeeRow
    | TransportFeeRow
    | MealFeeRow
    | EventFeeRow
    | EnrollmentFeeRow;
  const [editChargeDialog, setEditChargeDialog] = useState<{
    kind: ChargeKind;
    fee: EditableChargeFee;
  } | null>(null);
  const [editChargeAmount, setEditChargeAmount] = useState("");
  const [editChargeDueDate, setEditChargeDueDate] = useState("");
  const [editChargeSaving, setEditChargeSaving] = useState(false);
  const [deleteChargeDialog, setDeleteChargeDialog] = useState<{
    kind: ChargeKind;
    fee: EditableChargeFee;
  } | null>(null);
  const [deleteChargeSaving, setDeleteChargeSaving] = useState(false);

  // Details dialog
  const [detailsDialog, setDetailsDialog] = useState<
    | { kind: "fee"; fee: FeeListRow; payment: PaymentListRow | null }
    | { kind: "activity"; fee: ActivityFeeRow; payment: PaymentListRow | null }
    | { kind: "transport"; fee: TransportFeeRow; payment: PaymentListRow | null }
    | { kind: "meal"; fee: MealFeeRow; payment: PaymentListRow | null }
    | { kind: "event"; fee: EventFeeRow; payment: PaymentListRow | null }
    | { kind: "enrollment"; fee: EnrollmentFeeRow; payment: PaymentListRow | null }
    | null
  >(null);
  const [parentDetailsFile, setParentDetailsFile] = useState<File | null>(null);
  const [parentDetailsUploading, setParentDetailsUploading] = useState(false);

  const prepareStatusChangeCredit = async (
    studentId: string | null | undefined,
    dueAmount: number,
  ) => {
    setStatusEmitInvoice(false);
    setStatusApplyCredit(true);
    setStatusCreditBalance(0);
    setStatusCreditAmount("");
    if (!studentId || isParent) return;
    setStatusCreditLoading(true);
    try {
      const bal = await getStudentCreditBalance(studentId);
      setStatusCreditBalance(bal);
      const apply = Math.min(bal, Math.max(0, dueAmount));
      setStatusCreditAmount(apply > 0.01 ? String(apply) : "");
    } finally {
      setStatusCreditLoading(false);
    }
  };

  const openStatusChangeForFee = (fee: FeeListRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "fee", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, feeTotalDue(fee));
  };
  const openStatusChangeForActivity = (fee: ActivityFeeRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "activity", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, feeTotalDue(fee));
  };
  const openStatusChangeForTransport = (fee: TransportFeeRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "transport", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, feeTotalDue(fee));
  };
  const openStatusChangeForMeal = (fee: MealFeeRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "meal", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, feeTotalDue(fee));
  };
  const openStatusChangeForEvent = (fee: EventFeeRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "event", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, feeTotalDue(fee));
  };
  const openStatusChangeForEnrollment = (fee: EnrollmentFeeRow, payment: PaymentListRow | null) => {
    setStatusChangeDialog({ kind: "enrollment", fee, payment });
    setNewStatus(fee.is_paid ? "paid" : "unpaid");
    void prepareStatusChangeCredit(fee.student_id ?? fee.student?.id, Number(fee.amount_due) || 0);
  };

  const removeLateFeeFromCharge = async (
    kind: Exclude<ChargeKind, "enrollment">,
    fee: EditableChargeFee,
  ) => {
    if (fee.is_paid) {
      toast({ title: embeddedT("remove_late_fee_blocked_paid"), variant: "destructive" });
      return;
    }
    const late = Number((fee as { late_fee_amount?: number | null }).late_fee_amount) || 0;
    if (!(late > 0.01)) return;
    const table =
      kind === "fee"
        ? "student_fees"
        : kind === "activity"
          ? "activity_fees"
          : kind === "transport"
            ? "transport_fees"
            : kind === "meal"
              ? "meal_fees"
              : "event_fees";
    const { error } = await supabase
      .from(table)
      .update({ late_fee_amount: 0, late_fee_applied_at: null } as never)
      .eq("id", fee.id);
    if (error) {
      toast({ title: embeddedT("remove_late_fee_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: embeddedT("remove_late_fee_done") });
    await fetchAll();
  };

  const openEditCharge = (kind: ChargeKind, fee: EditableChargeFee) => {
    if (fee.is_paid) {
      toast({
        title: embeddedT("edit_charge_blocked_paid"),
        variant: "destructive",
      });
      return;
    }
    setEditChargeDialog({ kind, fee });
    setEditChargeAmount(String(Number(fee.amount_due) || 0));
    setEditChargeDueDate(String(fee.due_date || "").slice(0, 10));
  };

  const openDeleteCharge = (kind: ChargeKind, fee: EditableChargeFee) => {
    if (fee.is_paid) {
      toast({
        title: embeddedT("delete_charge_blocked_paid"),
        variant: "destructive",
      });
      return;
    }
    setDeleteChargeDialog({ kind, fee });
  };

  const submitEditCharge = async () => {
    if (!editChargeDialog) return;
    const amount = Number(editChargeAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      toast({ title: embeddedT("edit_charge_invalid_amount"), variant: "destructive" });
      return;
    }
    const due = editChargeDueDate.trim().slice(0, 10);
    if (!due) {
      toast({ title: embeddedT("edit_charge_invalid_due"), variant: "destructive" });
      return;
    }
    setEditChargeSaving(true);
    try {
      const { data, error } = await supabase.rpc("update_pending_charge" as never, {
        p_kind: editChargeDialog.kind,
        p_fee_id: editChargeDialog.fee.id,
        p_amount_due: amount,
        p_due_date: due,
      } as never);
      if (error) {
        toast({ title: embeddedT("edit_charge_error"), description: error.message, variant: "destructive" });
        return;
      }
      const payload = data as { ok?: boolean } | null;
      if (payload && payload.ok === false) {
        toast({ title: embeddedT("edit_charge_error"), variant: "destructive" });
        return;
      }
      toast({ title: embeddedT("edit_charge_saved") });
      setEditChargeDialog(null);
      await fetchAll();
    } finally {
      setEditChargeSaving(false);
    }
  };

  const confirmDeleteCharge = async () => {
    if (!deleteChargeDialog) return;
    setDeleteChargeSaving(true);
    try {
      const { error } = await supabase.rpc("delete_pending_charge" as never, {
        p_kind: deleteChargeDialog.kind,
        p_fee_id: deleteChargeDialog.fee.id,
      } as never);
      if (error) {
        toast({ title: embeddedT("delete_charge_error"), description: error.message, variant: "destructive" });
        return;
      }
      toast({ title: embeddedT("delete_charge_done") });
      setDeleteChargeDialog(null);
      await fetchAll();
    } finally {
      setDeleteChargeSaving(false);
    }
  };

  const openDetailsForFee = (fee: FeeListRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "fee", fee, payment });
  };
  const openDetailsForActivity = (fee: ActivityFeeRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "activity", fee, payment });
  };
  const openDetailsForTransport = (fee: TransportFeeRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "transport", fee, payment });
  };
  const openDetailsForMeal = (fee: MealFeeRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "meal", fee, payment });
  };
  const openDetailsForEvent = (fee: EventFeeRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "event", fee, payment });
  };
  const openDetailsForEnrollment = (fee: EnrollmentFeeRow, payment: PaymentListRow | null) => {
    setParentDetailsFile(null);
    setDetailsDialog({ kind: "enrollment", fee, payment });
  };

  const submitStatusChange = async () => {
    if (!statusChangeDialog || !schoolId) return;
    const kind = statusChangeDialog.kind;
    const fee = statusChangeDialog.fee;
    const targetStatus = newStatus;
    const emitInvoice = statusEmitInvoice;
    const applyCreditFlag = statusApplyCredit;
    const creditAmountWanted = Number(String(statusCreditAmount).replace(",", ".")) || 0;
    const creditBalSnapshot = statusCreditBalance;

    let table = "";
    let feeId = "";
    if (kind === "fee") {
      table = "student_fees";
      feeId = (fee as FeeListRow).id;
    } else if (kind === "activity") {
      table = "activity_fees";
      feeId = (fee as ActivityFeeRow).id;
    } else if (kind === "transport") {
      table = "transport_fees";
      feeId = (fee as TransportFeeRow).id;
    } else if (kind === "meal") {
      table = "meal_fees";
      feeId = (fee as MealFeeRow).id;
    } else if (kind === "event") {
      table = "event_fees";
      feeId = (fee as EventFeeRow).id;
    } else if (kind === "enrollment") {
      table = "enrollment_fees";
      feeId = (fee as EnrollmentFeeRow).id;
    }

    const isPaid = targetStatus === "paid";
    const due =
      kind === "enrollment"
        ? Number(fee.amount_due) || 0
        : feeTotalDue(
            fee as {
              amount_due: number;
              late_fee_amount?: number | null;
              interest_amount?: number | null;
            },
          );
    const studentId =
      (fee as { student_id?: string }).student_id ?? fee.student?.id ?? null;

    setStatusChangeDialog(null);

    if (!isPaid) {
      setStatusChanging(true);
      try {
        const { error } = await supabase.from(table).update({ is_paid: false }).eq("id", feeId);
        if (error) {
          toast({ title: "Erro", description: error.message, variant: "destructive" });
          return;
        }
        toast({ title: "Sucesso", description: "Estado do pagamento alterado com sucesso." });
        await fetchAll();
      } finally {
        setStatusChanging(false);
      }
      return;
    }

    let existingPay: PaymentListRow | undefined = undefined;
    if (kind === "fee") existingPay = latestPaymentByFee.get(feeId);
    else if (kind === "activity") existingPay = activityPayments.find((p) => p.activity_fee_id === feeId);
    else if (kind === "transport") existingPay = transportPayments.find((p) => p.transport_fee_id === feeId);
    else if (kind === "meal") existingPay = mealPayments.find((p) => p.meal_fee_id === feeId);
    else if (kind === "event") existingPay = eventPayments.find((p) => p.event_fee_id === feeId);
    else if (kind === "enrollment") existingPay = enrollmentPayments.find((p) => p.enrollment_fee_id === feeId);

    setStatusChanging(true);
    try {
      let creditApplied = 0;
      if (
        applyCreditFlag &&
        studentId &&
        creditBalSnapshot > 0.01 &&
        creditAmountWanted > 0.01
      ) {
        const toApply = Math.min(creditAmountWanted, creditBalSnapshot, due);
        if (toApply > 0.01) {
          const res = await applyStudentCreditToCharge({
            schoolId,
            studentId,
            amount: toApply,
            guardianId: fee.student?.parent_id,
            paymentId: existingPay?.id ?? null,
            reducePaymentAmount: !!existingPay?.id,
            notes: `Abate de crédito: ${toApply.toLocaleString("pt-PT")} Kz`,
          });
          if (!res.ok) {
            toast({ title: "Erro ao abater crédito", description: res.error, variant: "destructive" });
            return;
          }
          creditApplied = res.applied;
        }
      }

      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id ?? null;
      let payId: string | null = null;
      const netDue = Math.max(0, Math.round((due - creditApplied) * 100) / 100);

      if (existingPay?.id) {
        payId = existingPay.id;
        const payUpdate: Record<string, unknown> = {
          amount: netDue,
          amount_paid: netDue,
        };
        if (existingPay.status !== "validado") {
          payUpdate.status = "validado";
          payUpdate.validated_by = userId;
          payUpdate.validated_at = new Date().toISOString();
        }
        await supabase.from("payments").update(payUpdate).eq("id", existingPay.id);
        const { error: feeErr } = await supabase.from(table).update({ is_paid: true }).eq("id", feeId);
        if (feeErr) {
          toast({ title: "Erro ao atualizar cobrança", description: feeErr.message, variant: "destructive" });
          return;
        }
      } else {
        const insRes = await insertStaffValidatedCharge(kind, fee, userId, {
          amountOverride: netDue,
          creditAlreadyApplied: creditApplied,
        });
        if (insRes.error) {
          toast({ title: "Erro ao registar pagamento", description: insRes.error, variant: "destructive" });
          return;
        }
        payId = insRes.paymentId ?? null;
      }

      if (payId && netDue > 0.01 && emitInvoice) {
        await emitFtAfterValidation([payId]);
        toast({ title: "Sucesso", description: "Pagamento registado e fatura emitida com sucesso." });
      } else {
        toast({
          title: "Sucesso",
          description:
            creditApplied > 0
              ? netDue > 0.01
                ? `Pagamento registado com abate de ${creditApplied.toLocaleString("pt-PT")} Kz de crédito.`
                : "Cobrança liquidada com crédito do aluno."
              : emitInvoice
                ? "Pagamento registado com sucesso."
                : "Pagamento registado. Pode emitir a fatura depois, se necessário.",
        });
      }
      await fetchAll();
    } finally {
      setStatusChanging(false);
    }
  };


  const resetRecordExtras = async (studentId: string | null | undefined, dueAmount: number) => {
    setRecordFile(null);
    setRecordAmount(String(dueAmount));
    setRecordMethod("numerario");
    setRecordNotes("");
    setRecordExcessMode(null);
    setRecordEmitInvoice(false);
    setRecordApplyCredit(true);
    const bal = studentId ? await getStudentCreditBalance(studentId) : 0;
    setRecordCreditBalance(bal);
    const apply = Math.min(bal, dueAmount);
    setRecordCreditAmount(apply > 0 ? String(apply) : "");
  };

  const openRecordForFee = async (fee: FeeListRow) => {
    setRecordDialog({ kind: "fee", fee });
    await resetRecordExtras(fee.student_id, feeTotalDue(fee));
  };
  const openRecordForActivity = async (fee: ActivityFeeRow) => {
    setRecordDialog({ kind: "activity", fee });
    await resetRecordExtras(fee.student_id, feeTotalDue(fee));
  };
  const openRecordForTransport = async (fee: TransportFeeRow) => {
    setRecordDialog({ kind: "transport", fee });
    await resetRecordExtras(fee.student_id, feeTotalDue(fee));
  };
  const openRecordForMeal = async (fee: MealFeeRow) => {
    setRecordDialog({ kind: "meal", fee });
    await resetRecordExtras(fee.student_id, feeTotalDue(fee));
  };
  const openRecordForEvent = async (fee: EventFeeRow) => {
    setRecordDialog({ kind: "event", fee });
    await resetRecordExtras(fee.student_id, feeTotalDue(fee));
  };
  const openRecordForEnrollment = async (fee: EnrollmentFeeRow) => {
    setRecordDialog({ kind: "enrollment", fee });
    await resetRecordExtras(fee.student_id, Number(fee.amount_due) || 0);
  };

  /** Diálogo obrigatório se houver crédito; devolve montante a abater (0 = sem abate). */
  const promptStudentCreditIfAny = async (
    studentId: string | null | undefined,
    chargeAmount: number,
    studentName?: string | null,
    lateFeeAmount?: number | null,
  ): Promise<number> => {
    if (isParent || !studentId || !(chargeAmount > 0)) return 0;
    const available = await getStudentCreditBalance(studentId);
    if (!(available > 0.01)) return 0;
    return new Promise<number>((resolve) => {
      creditPromptResolveRef.current = resolve;
      // Aguardar o unmount de diálogos Radix (focus trap) antes de abrir o overlay
      window.setTimeout(() => {
        setCreditPrompt({
          available,
          chargeAmount,
          lateFeeAmount: Number(lateFeeAmount) || 0,
          studentName: studentName ?? null,
        });
      }, 120);
    });
  };

  const finishCreditPrompt = (amount: number) => {
    const resolve = creditPromptResolveRef.current;
    creditPromptResolveRef.current = null;
    setCreditPrompt(null);
    resolve?.(amount);
  };

  const chargeDueForFee = (
    kind: "fee" | "activity" | "transport" | "meal" | "event" | "enrollment",
    fee: FeeListRow | ActivityFeeRow | TransportFeeRow | MealFeeRow | EventFeeRow | EnrollmentFeeRow,
  ) =>
    kind === "enrollment"
      ? Number(fee.amount_due) || 0
      : feeTotalDue(
          fee as {
            amount_due: number;
            late_fee_amount?: number | null;
            interest_amount?: number | null;
          },
        );

  const lateFeeOf = (
    fee: FeeListRow | ActivityFeeRow | TransportFeeRow | MealFeeRow | EventFeeRow | EnrollmentFeeRow,
  ) => Number((fee as { late_fee_amount?: number | null }).late_fee_amount) || 0;

  const promptAndApplyCredit = async (opts: {
    studentId: string | null | undefined;
    chargeAmount: number;
    studentName?: string | null;
    guardianId?: string | null;
    paymentId?: string | null;
    reducePaymentAmount?: boolean;
    lateFeeAmount?: number | null;
  }): Promise<{ ok: boolean; creditApplied: number }> => {
    if (!schoolId || !opts.studentId) return { ok: true, creditApplied: 0 };
    const credit = await promptStudentCreditIfAny(
      opts.studentId,
      opts.chargeAmount,
      opts.studentName,
      opts.lateFeeAmount,
    );
    if (!(credit > 0.01)) return { ok: true, creditApplied: 0 };
    const res = await applyStudentCreditToCharge({
      schoolId,
      studentId: opts.studentId,
      amount: credit,
      guardianId: opts.guardianId,
      paymentId: opts.paymentId,
      reducePaymentAmount: opts.reducePaymentAmount !== false && !!opts.paymentId,
      notes: `Abate de crédito: ${credit.toLocaleString("pt-PT")} Kz`,
    });
    if (!res.ok) {
      toast({ title: "Erro ao abater crédito", description: res.error, variant: "destructive" });
      return { ok: false, creditApplied: 0 };
    }
    return { ok: true, creditApplied: res.applied };
  };

  const openFamilyPayAll = async () => {
    if (!isParent || allChildIds.length === 0) return;
    setFamilyPayAllOpen(true);
    setFamilyPayAllFile(null);
    setFamilyPayAllMethod("transferencia");
    setFamilyPayAllNotes("");
    setFamilyPayAllLoading(true);
    const { data, error } = await supabase
      .from("student_fees")
      .select(
        "id, amount_due, due_date, is_paid, month_index, student_id, academic_year_id, late_fee_amount, interest_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name))",
      )
      .in("student_id", allChildIds)
      .eq("is_paid", false)
      .order("due_date", { ascending: true });
    setFamilyPayAllLoading(false);
    if (error) {
      toast({ title: "Erro a carregar pendentes", description: error.message, variant: "destructive" });
      setFamilyPayAllFees([]);
      return;
    }
    setFamilyPayAllFees((data as unknown as FeeListRow[]) ?? []);
  };

  const submitFamilyPayAll = async () => {
    if (!schoolId || familyPayAllFees.length === 0) return;
    if (usarAnexoEncarregado && !familyPayAllFile) {
      toast({ title: "Selecione um ficheiro", description: "É necessário anexar o comprovativo.", variant: "destructive" });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) {
      toast({ title: "Sessão expirada", variant: "destructive" });
      return;
    }
    setFamilyPayAllUploading(true);
    let proofPath: string | null = null;
    if (familyPayAllFile) {
      try {
        proofPath = await uploadFileToR2(familyPayAllFile, { prefix: "payment-proofs" });
      } catch (e) {
        setFamilyPayAllUploading(false);
        const msg = e instanceof R2UploadError ? e.message : e instanceof Error ? e.message : "Upload failed";
        toast({ title: "Erro a enviar ficheiro", description: msg, variant: "destructive" });
        return;
      }
    }
    const paymentMethodUpper =
      familyPayAllMethod === "multicaixa"
        ? "MULTICAIXA_EXPRESS"
        : familyPayAllMethod === "numerario"
          ? "NUMERARIO"
          : "TRANSFERENCIA";
    const noteBase = familyPayAllNotes?.trim()
      ? familyPayAllNotes.trim()
      : `Pagamento família (${familyPayAllFees.length} cobranças)`;
    let ok = 0;
    let fail = 0;
    for (const fee of familyPayAllFees) {
      const amount = feeTotalDue(fee);
      const parentId = fee.student?.parent_id ?? userId;
      const { error: insErr } = await supabase.from("payments").insert({
        amount,
        amount_paid: amount,
        student_id: fee.student_id,
        payer_id: parentId,
        payment_method: paymentMethodUpper,
        method: familyPayAllMethod,
        proof_url: proofPath,
        status: "pendente",
        submitted_by: userId,
        school_id: schoolId,
        notes: noteBase,
        student_fee_id: fee.id,
        activity_fee_id: null,
        transport_fee_id: null,
        meal_fee_id: null,
        event_fee_id: null,
        enrollment_fee_id: null,
      });
      if (insErr) fail += 1;
      else ok += 1;
    }
    setFamilyPayAllUploading(false);
    setFamilyPayAllOpen(false);
    toast({
      title: ok > 0 ? "Comprovativos enviados para validação" : "Falha ao submeter",
      description: fail > 0 ? `${ok} ok, ${fail} com erro.` : `${ok} cobrança(s) de ${parentChildren.length} filho(s).`,
      variant: fail > 0 && ok === 0 ? "destructive" : undefined,
    });
    await fetchAll();
  };

  const submitStaffPayment = async () => {
    if (!recordDialog || !schoolId) return;
    const exigeAnexo = isParent ? usarAnexoEncarregado : guardianPaymentMode === "proof_attachment";
    if (exigeAnexo && !recordFile) {
      toast({ title: "Selecione um ficheiro", description: "É necessário anexar o comprovativo.", variant: "destructive" });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) { toast({ title: "Sessão expirada", variant: "destructive" }); return; }

    const kind = recordDialog.kind;
    const fee = recordDialog.fee;
    const studentId =
      kind === "fee"
        ? (fee as FeeListRow).student_id
        : kind === "activity"
        ? (fee as ActivityFeeRow).student_id
        : kind === "transport"
        ? (fee as TransportFeeRow).student_id
        : kind === "meal"
        ? (fee as MealFeeRow).student_id
        : kind === "event"
        ? (fee as EventFeeRow).student_id
        : (fee as EnrollmentFeeRow).student_id;
    const valorServico =
      kind === "enrollment"
        ? Number(fee.amount_due) || 0
        : feeTotalDue(
            fee as {
              amount_due: number;
              late_fee_amount?: number | null;
              interest_amount?: number | null;
            },
          );
    const valorEntregue = Number(recordAmount) || valorServico;
    const excessModeSnapshot = recordExcessMode;
    const emitInvoiceSnapshot = recordEmitInvoice;
    const fileSnapshot = recordFile;
    const methodSnapshot = recordMethod;
    const notesSnapshot = recordNotes;
    const studentName = fee.student?.full_name ?? null;
    const parentIdEarly = fee.student?.parent_id ?? null;
    const lateFeeAmount = lateFeeOf(fee);

    // Fechar o diálogo de registo antes do crédito (Radix focus trap bloqueava o overlay)
    if (!isParent) setRecordDialog(null);

    let creditToApply = 0;
    if (!isParent) {
      creditToApply = await promptStudentCreditIfAny(
        studentId,
        valorServico,
        studentName,
        lateFeeAmount,
      );
    }
    const netDue = Math.round((valorServico - creditToApply) * 100) / 100;
    const excess = Math.round((valorEntregue - netDue) * 100) / 100;
    // Se o abate de crédito criou excedente e não havia escolha, trata como troco
    let resolvedExcessMode = excessModeSnapshot;
    if (
      !isParent &&
      excess > 0.01 &&
      resolvedExcessMode !== "change" &&
      resolvedExcessMode !== "advance"
    ) {
      if (creditToApply > 0.01) {
        resolvedExcessMode = "change";
      } else {
        toast({
          title: "Escolha o destino do excedente",
          description: "Devolver troco ou guardar como adiantamento (FA). Reabra o registo de pagamento.",
          variant: "destructive",
        });
        return;
      }
    }

    setRecordUploading(true);
    let proofPath: string | null = null;
    if (fileSnapshot) {
      try {
        proofPath = await uploadFileToR2(fileSnapshot, { prefix: "payment-proofs" });
      } catch (e) {
        setRecordUploading(false);
        const msg = e instanceof R2UploadError ? e.message : e instanceof Error ? e.message : "Upload failed";
        toast({ title: "Erro a enviar ficheiro", description: msg, variant: "destructive" });
        return;
      }
    }
    const parentId = parentIdEarly;
    const paymentMethodUpper =
      methodSnapshot === "multicaixa_express" || methodSnapshot === "multicaixa"
        ? "MULTICAIXA_EXPRESS"
        : methodSnapshot === "tpa"
        ? "TPA"
        : methodSnapshot === "numerario"
        ? "NUMERARIO"
        : "TRANSFERENCIA";

    // Staff presencial: troco / FA / abate de crédito; FR só se autorizado
    if (!isParent) {
      const result = await processStudentPayment({
        schoolId,
        studentId,
        userId,
        kind,
        feeId: fee.id,
        valorServico,
        valorEntregue,
        excessMode: excess > 0.01 ? resolvedExcessMode : null,
        creditToApply,
        emitFr: emitInvoiceSnapshot,
        paymentMethod: paymentMethodUpper,
        method: methodSnapshot,
        notes: notesSnapshot || null,
        proofUrl: proofPath,
        guardianId: parentId,
        studentName,
      });
      setRecordUploading(false);
      if (!result.ok) {
        toast({ title: "Erro a registar pagamento", description: result.error, variant: "destructive" });
        return;
      }
      setRecordDialog(null);
      const bits: string[] = [];
      if (result.frDocumentNumber) bits.push(`FR ${result.frDocumentNumber}`);
      if (result.faDocumentNumber) bits.push(`FA ${result.faDocumentNumber}`);
      if (result.changeReturned && result.changeReturned > 0) {
        bits.push(`troco ${result.changeReturned.toLocaleString("pt-PT")} Kz`);
      }
      if (result.creditApplied && result.creditApplied > 0) {
        bits.push(`crédito ${result.creditApplied.toLocaleString("pt-PT")} Kz`);
      }
      toast({
        title: result.frDocumentNumber
          ? "Pagamento registado e FR emitida"
          : "Pagamento registado",
        description: bits.length
          ? bits.join(" · ")
          : emitInvoiceSnapshot
            ? undefined
            : "Pode emitir a fatura depois, se necessário.",
      });
      await fetchAll();
      return;
    }

    const amount = valorEntregue;
    const insertPayload = {
      amount: amount,
      amount_paid: amount,
      student_id: studentId,
      payer_id: parentId || userId || null,
      payment_method: paymentMethodUpper,
      method: methodSnapshot,
      proof_url: proofPath,
      status: "pendente",
      submitted_by: userId,
      school_id: schoolId,
      notes: notesSnapshot || null,
      student_fee_id: kind === "fee" ? fee.id : null,
      activity_fee_id: kind === "activity" ? fee.id : null,
      transport_fee_id: kind === "transport" ? fee.id : null,
      meal_fee_id: kind === "meal" ? fee.id : null,
      event_fee_id: kind === "event" ? fee.id : null,
      enrollment_fee_id: kind === "enrollment" ? fee.id : null,
    };
    const { error: insErr } = await supabase.from("payments").insert(insertPayload).select("id").single();
    if (insErr) {
      setRecordUploading(false);
      toast({ title: "Erro a registar pagamento", description: insErr.message, variant: "destructive" });
      return;
    }
    setRecordUploading(false);
    setRecordDialog(null);
    toast({ title: "Comprovativo enviado para validação" });
    await fetchAll();
  };

  /**
   * Regista na escola um pagamento já válido quando não há comprovativo pendente (ex.: validação em lote).
   */
  const insertStaffValidatedCharge = async (
    kind: "fee" | "activity" | "transport" | "meal" | "event" | "enrollment",
    fee: FeeListRow | ActivityFeeRow | TransportFeeRow | MealFeeRow | EventFeeRow | EnrollmentFeeRow,
    userId: string | null,
    opts?: { amountOverride?: number; creditAlreadyApplied?: number },
  ): Promise<StaffValidatedInsertResult> => {
    if (!schoolId) return { error: "Sem escola" };
    if (!userId) return { error: "Sessão inválida" };
    const dueDefault = chargeDueForFee(kind, fee);
    const creditAlready = Math.max(0, Number(opts?.creditAlreadyApplied) || 0);
    const amount =
      opts?.amountOverride != null
        ? Math.max(0, Number(opts.amountOverride) || 0)
        : Math.max(0, dueDefault - creditAlready);
    const studentId =
      (fee as { student_id?: string; student?: { id?: string; parent_id?: string | null } }).student_id ??
      fee.student?.id ??
      null;
    const parentId = fee.student?.parent_id ?? null;
    const noteParts = ["Validação em lote (sem comprovativo pendente)"];
    if (creditAlready > 0.01) {
      noteParts.push(`Abate de crédito: ${creditAlready.toLocaleString("pt-PT")} Kz`);
    }
    const { data: payRow, error: insErr } = await supabase.from("payments").insert({
      amount: amount,
      amount_paid: amount,
      student_id: studentId,
      payer_id: parentId || null,
      payment_method: "TRANSFERENCIA",
      method: "transferencia",
      proof_url: null,
      status: "validado",
      submitted_by: userId,
      validated_by: userId,
      validated_at: new Date().toISOString(),
      school_id: schoolId,
      notes: noteParts.join(" · "),
      student_fee_id: kind === "fee" ? fee.id : null,
      activity_fee_id: kind === "activity" ? fee.id : null,
      transport_fee_id: kind === "transport" ? fee.id : null,
      meal_fee_id: kind === "meal" ? fee.id : null,
      event_fee_id: kind === "event" ? fee.id : null,
      enrollment_fee_id: kind === "enrollment" ? fee.id : null,
    }).select("id").single();
    if (insErr) return { error: insErr.message };
    if (!payRow?.id) return { error: "Pagamento não criado." };
    const { error: feeErr } =
      kind === "fee"
        ? await supabase.from("student_fees").update({ is_paid: true }).eq("id", fee.id)
        : kind === "activity"
          ? await supabase.from("activity_fees").update({ is_paid: true }).eq("id", fee.id)
          : kind === "transport"
            ? await supabase.from("transport_fees").update({ is_paid: true }).eq("id", fee.id)
            : kind === "meal"
              ? await supabase.from("meal_fees").update({ is_paid: true }).eq("id", fee.id)
              : kind === "event"
                ? await supabase.from("event_fees").update({ is_paid: true }).eq("id", fee.id)
                : await supabase.from("enrollment_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return { error: feeErr.message };
    if (parentId) {
      let title = "Pagamento registado";
      let description = "";
      let link = chargePortalAbsoluteUrl(
        kind === "fee"
          ? "fee"
          : kind === "activity"
            ? "activity"
            : kind === "transport"
              ? "transport"
              : kind === "meal"
                ? "meal"
                : kind === "event"
                  ? "event"
                  : "enrollment",
      );

      if (kind === "fee") {
        const f = fee as FeeListRow;
        const monthLabel = f.month_index ? monthNamesLong[f.month_index - 1] : "";
        title = `Pagamento registado — ${monthLabel}`.trim();
        description = `A escola registou o pagamento da propina de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      } else if (kind === "activity") {
        const f = fee as ActivityFeeRow;
        title = `Pagamento registado — ${f.activity?.name ?? "atividade"}`;
        description = `A escola registou o pagamento da atividade ${f.activity?.name ?? ""} de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      } else if (kind === "transport") {
        const f = fee as TransportFeeRow;
        const monthLabel = f.month_index ? monthNamesLong[f.month_index - 1] : "";
        title = `Pagamento de transporte registado — ${monthLabel}`.trim();
        description = `A escola registou o pagamento do transporte (${f.route?.name ?? "rota"}) de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      } else if (kind === "meal") {
        const f = fee as MealFeeRow;
        const monthLabel = f.month_index ? monthNamesLong[f.month_index - 1] : "";
        title = `Pagamento de refeições registado — ${monthLabel}`.trim();
        description = `A escola registou o pagamento do plano ${f.meal_program?.name ?? "refeições"} de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      } else if (kind === "event") {
        const f = fee as EventFeeRow;
        title = `Pagamento de evento registado`;
        description = `A escola registou o pagamento do evento «${f.event?.title ?? "evento"}» de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      } else {
        const f = fee as EnrollmentFeeRow;
        const label = f.fee_type === "RENEWAL" ? "renovação de matrícula" : "matrícula";
        title = `Pagamento de ${label} registado`;
        description = `A escola registou o pagamento da ${label} de ${f.student?.full_name ?? "o aluno"} (${fmtAOA(amount)}).`;
      }

      await sendNotificationWithPush({
        recipient_id: parentId,
        school_id: schoolId,
        title,
        description,
        category: "pagamento",
        link,
      });
    }
    return { error: null, paymentId: payRow.id };
  };

  const fetchAll = async () => {
    setLoading(true);
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .single();
    const sId = effectiveSchoolIdFromProfile(profile);
    setSchoolId(sId);
    if (!sId) { setLoading(false); return; }

    // Carregar flag de faturação externa
    const { data: billingFlags } = await supabase.rpc("get_school_billing_flags", { _school_id: sId });
    const flagsRow = (Array.isArray(billingFlags) ? billingFlags[0] : billingFlags) as
      | { usa_faturacao_externa?: boolean }
      | null
      | undefined;
    if (flagsRow) {
      setUsaFaturacaoExterna(!!flagsRow.usa_faturacao_externa);
    } else {
    const { data: schoolRow } = await supabase
      .from("schools")
      .select("usa_faturacao_externa")
      .eq("id", sId)
      .maybeSingle();
    setUsaFaturacaoExterna(schoolRow?.usa_faturacao_externa ?? false);
    }

    const yRes = await supabase.from("academic_years").select("id, label, is_active, start_date, end_date").eq("school_id", sId).order("start_date", { ascending: true });

    if (yRes.error) toast({ title: "Erro a carregar anos letivos", description: yRes.error.message, variant: "destructive" });

    const yList = (yRes.data ?? []) as AcademicYear[];
    setYears(yList);
    const active = yList.find((y) => y.is_active) ?? yList[0];
    const yearForRules =
      (globalAcademicYearId && yList.some((y) => y.id === globalAcademicYearId) ? globalAcademicYearId : null) ??
      active?.id ??
      null;
    setActiveYearId(yearForRules);

    if (showTuitionRules) {
      let rulesQuery = supabase
        .from("fee_rules")
        .select("*, fee_rule_classrooms(classroom_id), fee_rule_students(student_id), fee_rule_except_students(student_id)")
        .eq("school_id", sId)
        .order("created_at", { ascending: false });
      if (yearForRules) rulesQuery = rulesQuery.eq("academic_year_id", yearForRules);
      const rRes = await rulesQuery;
      if (rRes.error) toast({ title: "Erro a carregar regras", description: rRes.error.message, variant: "destructive" });
      setRules((rRes.data ?? []) as FeeRule[]);
    } else {
      setRules([]);
    }

    const [sRes, cRes] = await Promise.all([
      supabase.from("students").select("id, full_name, classroom_id").eq("school_id", sId).order("full_name"),
      supabase.from("classrooms").select("id, name, academic_year_id, grade_level").eq("school_id", sId).order("name"),
    ]);
    setStudents(
      ((sRes.data ?? []) as Array<{ id: string; full_name: string; classroom_id?: string | null }>).map((s) => ({
        id: s.id,
        full_name: s.full_name,
        classroom_id: s.classroom_id ?? null,
      })),
    );
    setClassrooms((cRes.data ?? []) as ClassroomLite[]);

    const { data: payPrefsRow } = await supabase
      .from("school_payment_prefs")
      .select("guardian_payment_mode, bank_iban")
      .eq("school_id", sId)
      .maybeSingle();
    setGuardianPaymentMode(normalizeGuardianPaymentMode(payPrefsRow?.guardian_payment_mode));
    setSchoolBankIban(payPrefsRow?.bank_iban?.trim() || null);

    const studentIds = (sRes.data ?? []).map((s) => s.id);
    const scopedStudentIds =
      role === "TEACHER" && chargesEmbeddedOnly
        ? studentIds.filter((id) => homeroomStudentIds.includes(id))
        : isParent
          ? studentIds.filter((id) => childIds.includes(id))
          : studentIds;

    const restrictChargeQueriesToStudents =
      isParent || (role === "TEACHER" && chargesEmbeddedOnly);

    /** Propinas (lista + comprovativos) vs outras cobranças: no modo `all` carrega tudo; senão só o tipo da página. */
    if (scopedStudentIds.length > 0) {
      if (allChargesMode) {
        const actSelect =
          "id, amount_due, due_date, is_paid, month_index, student_id, activity_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), activity:extracurricular_activities(id, name, category)";
        const trSelect =
          "id, amount_due, due_date, is_paid, month_index, student_id, route_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), route:transport_routes(id, name)";
        const meSelect =
          "id, amount_due, due_date, is_paid, month_index, student_id, meal_program_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), meal_program:meal_programs(id, name)";
        const evSelect =
          "id, amount_due, due_date, is_paid, month_index, student_id, event_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), event:events(id, title, event_date)";
        const enSelect =
          "id, amount_due, due_date, is_paid, fee_type, student_id, enrollment_id, academic_year_id, invoice_id, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), academic_year:academic_years(id, label)";

        const [
          { data: feesData },
          { data: actFees },
          { data: actsList },
          { data: trFees },
          { data: rtsList },
          { data: meFees },
          { data: progs },
          { data: evFees },
          { data: evtsList },
          { data: enFees },
        ] = await Promise.all([
          supabase
            .from("student_fees")
            .select("id, amount_due, due_date, is_paid, month_index, student_id, academic_year_id, late_fee_amount, interest_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name))")
            .in("student_id", scopedStudentIds)
            .order("due_date", { ascending: true }),
          supabase.from("activity_fees").select(actSelect).eq("school_id", sId).order("due_date", { ascending: true }),
          supabase.from("extracurricular_activities").select("id, name").eq("school_id", sId).order("name"),
          supabase.from("transport_fees").select(trSelect).eq("school_id", sId).order("due_date", { ascending: true }),
          supabase.from("transport_routes").select("id, name").eq("school_id", sId).order("name"),
          supabase.from("meal_fees").select(meSelect).eq("school_id", sId).order("due_date", { ascending: true }),
          supabase.from("meal_programs").select("id, name").eq("school_id", sId).order("name"),
          supabase.from("event_fees").select(evSelect).eq("school_id", sId).order("due_date", { ascending: true }),
          supabase.from("events").select("id, title").eq("school_id", sId).order("event_date", { ascending: false }),
          supabase.from("enrollment_fees").select(enSelect).eq("school_id", sId).order("due_date", { ascending: true }),
        ]);

        setAllFees((feesData ?? []) as unknown as FeeListRow[]);
        setAllActivityFees((actFees ?? []) as unknown as ActivityFeeRow[]);
        setActivitiesList((actsList ?? []) as Array<{ id: string; name: string }>);
        setAllTransportFees((trFees ?? []) as unknown as TransportFeeRow[]);
        setRoutesList((rtsList ?? []) as Array<{ id: string; name: string }>);
        setAllMealFees((meFees ?? []) as unknown as MealFeeRow[]);
        setMealProgramsList((progs ?? []) as Array<{ id: string; name: string }>);
        setAllEventFees((evFees ?? []) as unknown as EventFeeRow[]);
        setEventsList((evtsList ?? []) as Array<{ id: string; title: string }>);
        setAllEnrollmentFees((enFees ?? []) as unknown as EnrollmentFeeRow[]);

        const feeIds = (feesData ?? []).map((f) => f.id);
        const actFeeIds = (actFees ?? []).map((f: { id: string }) => f.id);
        const trFeeIds = (trFees ?? []).map((f: { id: string }) => f.id);
        const meFeeIds = (meFees ?? []).map((f: { id: string }) => f.id);
        const evFeeIds = (evFees ?? []).map((f: { id: string }) => f.id);
        const enFeeIds = (enFees ?? []).map((f: { id: string }) => f.id);

        const paySelect =
          "id, student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, event_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at";

        const [tuitionPays, actPays, trPays, mePays, evPays, enPays] = await Promise.all([
          feeIds.length
            ? supabase.from("payments").select(paySelect).in("student_fee_id", feeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
          actFeeIds.length
            ? supabase.from("payments").select(paySelect).in("activity_fee_id", actFeeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
          trFeeIds.length
            ? supabase.from("payments").select(paySelect).in("transport_fee_id", trFeeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
          meFeeIds.length
            ? supabase.from("payments").select(paySelect).in("meal_fee_id", meFeeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
          evFeeIds.length
            ? supabase.from("payments").select(paySelect).in("event_fee_id", evFeeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
          enFeeIds.length
            ? supabase.from("payments").select(paySelect).in("enrollment_fee_id", enFeeIds).order("payment_date", { ascending: false })
            : Promise.resolve({ data: [] as PaymentListRow[] }),
        ]);

        setPayments((tuitionPays.data ?? []) as PaymentListRow[]);
        setActivityPayments((actPays.data ?? []) as PaymentListRow[]);
        setTransportPayments((trPays.data ?? []) as PaymentListRow[]);
        setMealPayments((mePays.data ?? []) as PaymentListRow[]);
        setEventPayments((evPays.data ?? []) as PaymentListRow[]);
        setEnrollmentPayments((enPays.data ?? []) as PaymentListRow[]);
      } else if (tuitionOnly) {
        const { data: feesData } = await supabase
          .from("student_fees")
          .select("id, amount_due, due_date, is_paid, month_index, student_id, academic_year_id, late_fee_amount, interest_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name))")
          .in("student_id", scopedStudentIds)
          .order("due_date", { ascending: true });
        setAllFees((feesData ?? []) as unknown as FeeListRow[]);

        const feeIds = (feesData ?? []).map((f) => f.id);
        if (feeIds.length > 0) {
          const { data: payRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("student_fee_id", feeIds)
            .order("payment_date", { ascending: false });
          setPayments((payRows ?? []) as PaymentListRow[]);
        } else {
          setPayments([]);
        }

        setAllActivityFees([]);
        setActivityPayments([]);
        setActivitiesList([]);
        setAllTransportFees([]);
        setTransportPayments([]);
        setRoutesList([]);
        setAllMealFees([]);
        setMealPayments([]);
        setMealProgramsList([]);
        setAllEnrollmentFees([]);
        setEnrollmentPayments([]);
        setAllEventFees([]);
        setEventPayments([]);
        setEventsList([]);
      } else if (activityChargesOnly) {
        setAllFees([]);
        setPayments([]);
        setAllTransportFees([]);
        setTransportPayments([]);
        setRoutesList([]);
        setAllMealFees([]);
        setMealPayments([]);
        setMealProgramsList([]);
        setAllEnrollmentFees([]);
        setEnrollmentPayments([]);
        setAllEventFees([]);
        setEventPayments([]);
        setEventsList([]);

        const [{ data: actFees }, { data: actsList }] = await Promise.all([
          (restrictChargeQueriesToStudents
            ? supabase
                .from("activity_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, activity_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), activity:extracurricular_activities(id, name, category)")
                .eq("school_id", sId)
                .in("student_id", scopedStudentIds)
                .order("due_date", { ascending: true })
            : supabase
                .from("activity_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, activity_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), activity:extracurricular_activities(id, name, category)")
                .eq("school_id", sId)
                .order("due_date", { ascending: true })
          ),
          supabase.from("extracurricular_activities").select("id, name").eq("school_id", sId).order("name"),
        ]);
        setAllActivityFees((actFees ?? []) as unknown as ActivityFeeRow[]);
        setActivitiesList((actsList ?? []) as Array<{ id: string; name: string }>);
        const actFeeIds = (actFees ?? []).map((f: { id: string }) => f.id);
        if (actFeeIds.length > 0) {
          const { data: actPayRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("activity_fee_id", actFeeIds)
            .order("payment_date", { ascending: false });
          setActivityPayments((actPayRows ?? []) as PaymentListRow[]);
        } else {
          setActivityPayments([]);
        }
      } else if (transportChargesOnly) {
        setAllFees([]);
        setPayments([]);
        setAllActivityFees([]);
        setActivitiesList([]);
        setActivityPayments([]);
        setAllEnrollmentFees([]);
        setEnrollmentPayments([]);
        setAllMealFees([]);
        setMealPayments([]);
        setMealProgramsList([]);
        setAllEventFees([]);
        setEventPayments([]);
        setEventsList([]);
        const [{ data: trFees }, { data: rtsList }] = await Promise.all([
          (restrictChargeQueriesToStudents
            ? supabase
                .from("transport_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, route_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), route:transport_routes(id, name)")
                .eq("school_id", sId)
                .in("student_id", scopedStudentIds)
                .order("due_date", { ascending: true })
            : supabase
                .from("transport_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, route_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), route:transport_routes(id, name)")
                .eq("school_id", sId)
                .order("due_date", { ascending: true })
          ),
          supabase.from("transport_routes").select("id, name").eq("school_id", sId).order("name"),
        ]);
        setAllTransportFees((trFees ?? []) as unknown as TransportFeeRow[]);
        setRoutesList((rtsList ?? []) as Array<{ id: string; name: string }>);
        const trFeeIds = (trFees ?? []).map((f: { id: string }) => f.id);
        if (trFeeIds.length > 0) {
          const { data: trPayRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("transport_fee_id", trFeeIds)
            .order("payment_date", { ascending: false });
          setTransportPayments((trPayRows ?? []) as PaymentListRow[]);
        } else {
          setTransportPayments([]);
        }
      } else if (mealChargesOnly) {
        setAllFees([]);
        setPayments([]);
        setAllActivityFees([]);
        setActivitiesList([]);
        setActivityPayments([]);
        setAllTransportFees([]);
        setTransportPayments([]);
        setRoutesList([]);
        setAllEnrollmentFees([]);
        setEnrollmentPayments([]);
        setAllEventFees([]);
        setEventPayments([]);
        setEventsList([]);
        const [{ data: meFees }, { data: progs }] = await Promise.all([
          (restrictChargeQueriesToStudents
            ? supabase
                .from("meal_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, meal_program_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), meal_program:meal_programs(id, name)")
                .eq("school_id", sId)
                .in("student_id", scopedStudentIds)
                .order("due_date", { ascending: true })
            : supabase
                .from("meal_fees")
                .select("id, amount_due, due_date, is_paid, month_index, student_id, meal_program_id, enrollment_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), meal_program:meal_programs(id, name)")
                .eq("school_id", sId)
                .order("due_date", { ascending: true })
          ),
          supabase.from("meal_programs").select("id, name").eq("school_id", sId).order("name"),
        ]);
        setAllMealFees((meFees ?? []) as unknown as MealFeeRow[]);
        setMealProgramsList((progs ?? []) as Array<{ id: string; name: string }>);
        const meFeeIds = (meFees ?? []).map((f: { id: string }) => f.id);
        if (meFeeIds.length > 0) {
          const { data: mePayRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("meal_fee_id", meFeeIds)
            .order("payment_date", { ascending: false });
          setMealPayments((mePayRows ?? []) as PaymentListRow[]);
        } else {
          setMealPayments([]);
        }
      } else if (eventChargesOnly) {
        setAllFees([]);
        setPayments([]);
        setAllActivityFees([]);
        setActivitiesList([]);
        setActivityPayments([]);
        setAllTransportFees([]);
        setTransportPayments([]);
        setRoutesList([]);
        setAllMealFees([]);
        setMealPayments([]);
        setMealProgramsList([]);
        setAllEnrollmentFees([]);
        setEnrollmentPayments([]);

        const evSelect =
          "id, amount_due, due_date, is_paid, month_index, student_id, event_id, academic_year_id, late_fee_amount, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), event:events(id, title, event_date)";
        const [{ data: evFees }, { data: evtsList }] = await Promise.all([
          (restrictChargeQueriesToStudents
            ? supabase.from("event_fees").select(evSelect).eq("school_id", sId).in("student_id", scopedStudentIds).order("due_date", { ascending: true })
            : supabase.from("event_fees").select(evSelect).eq("school_id", sId).order("due_date", { ascending: true })),
          supabase.from("events").select("id, title").eq("school_id", sId).order("event_date", { ascending: false }),
        ]);
        setAllEventFees((evFees ?? []) as unknown as EventFeeRow[]);
        setEventsList((evtsList ?? []) as Array<{ id: string; title: string }>);
        const evFeeIds = (evFees ?? []).map((f: { id: string }) => f.id);
        if (evFeeIds.length > 0) {
          const { data: evPayRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, event_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("event_fee_id", evFeeIds)
            .order("payment_date", { ascending: false });
          setEventPayments((evPayRows ?? []) as PaymentListRow[]);
        } else {
          setEventPayments([]);
        }
      } else if (enrollmentChargesOnly) {
        setAllFees([]);
        setPayments([]);
        setAllActivityFees([]);
        setActivitiesList([]);
        setActivityPayments([]);
        setAllTransportFees([]);
        setTransportPayments([]);
        setRoutesList([]);
        setAllMealFees([]);
        setMealPayments([]);
        setMealProgramsList([]);
        setAllEventFees([]);
        setEventPayments([]);
        setEventsList([]);

        const { data: enFees } = await (restrictChargeQueriesToStudents
          ? supabase
              .from("enrollment_fees")
              .select("id, amount_due, due_date, is_paid, fee_type, student_id, enrollment_id, academic_year_id, invoice_id, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), academic_year:academic_years(id, label)")
              .eq("school_id", sId)
              .in("student_id", scopedStudentIds)
              .order("due_date", { ascending: true })
          : supabase
              .from("enrollment_fees")
              .select("id, amount_due, due_date, is_paid, fee_type, student_id, enrollment_id, academic_year_id, invoice_id, student:students(id, full_name, parent_id, classroom_id, classroom:classrooms(id, name)), academic_year:academic_years(id, label)")
              .eq("school_id", sId)
              .order("due_date", { ascending: true })
        );
        setAllEnrollmentFees((enFees ?? []) as unknown as EnrollmentFeeRow[]);

        const enFeeIds = (enFees ?? []).map((f: { id: string }) => f.id);
        if (enFeeIds.length > 0) {
          const { data: enPayRows } = await supabase
            .from("payments")
            .select("id, student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, amount_paid, method, status, proof_url, payment_date, notes, rejection_reason, submitted_by, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at")
            .in("enrollment_fee_id", enFeeIds)
            .order("payment_date", { ascending: false });
          setEnrollmentPayments((enPayRows ?? []) as PaymentListRow[]);
        } else {
          setEnrollmentPayments([]);
        }
      }
    } else {
      setAllFees([]);
      setPayments([]);
      setAllActivityFees([]);
      setActivitiesList([]);
      setActivityPayments([]);
      setAllTransportFees([]);
      setTransportPayments([]);
      setAllEnrollmentFees([]);
      setEnrollmentPayments([]);
      setRoutesList([]);
      setAllMealFees([]);
      setMealPayments([]);
      setMealProgramsList([]);
      setAllEventFees([]);
      setEventPayments([]);
      setEventsList([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (parentLoading) return;
    if (chargesEmbeddedOnly && role === "TEACHER" && homeroomStudentsLoading) return;
    void fetchAll();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [
    parentLoading,
    homeroomStudentsLoading,
    isParent,
    childIds.join(","),
    homeroomStudentIds.join(","),
    role,
    tuitionOnly,
    financePage,
    reloadToken,
    globalAcademicYearId,
  ]);

  useEffect(() => {
    if (!tuitionOnly) return;
    const tab = (searchParams.get("tab") || "").toLowerCase();
    if ((tab === "rules" || tab === "regras") && showTuitionRules && !isParent) setTuitionTab("rules");
    else if (tab === "fees" || tab === "propinas" || tab === "cobrancas" || tab === "pagamentos") setTuitionTab("fees");
  }, [searchParams, tuitionOnly, showTuitionRules, isParent]);

  useEffect(() => {
    if (tuitionOnly && (isParent || !showTuitionRules) && tuitionTab === "rules") setTuitionTab("fees");
  }, [tuitionOnly, isParent, showTuitionRules, tuitionTab]);

  // Lock classroom filter to parent's child classroom
  useEffect(() => {
    if (!isParent) return;
    if (parentClassroomIds.length > 0) {
      setFeeClassroomFilter(parentClassroomIds[0]);
    }
  }, [isParent, parentClassroomIds.join(",")]);

  // Fee rules
  const openNewRule = () => {
    setEditingRule(null);
    setRuleWizardStep(1);
    setShowTuitionExceptStudents(false);
    setRuleStudentSearch("");
    const activeYear = years.find((y) => y.id === activeYearId);
    const defaults = defaultBillingMonthKeys(activeYear);
    setRuleForm({
      target_scope: "grade_level",
      grade_level: "",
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
  const openEditRule = (r: FeeRule) => {
    setEditingRule(r);
    setRuleWizardStep(1);
    setRuleStudentSearch("");
    const ts = (r.target_scope as FeeTargetScope) || "grade_level";
    const yearForRule = years.find((y) => y.id === (r.academic_year_id ?? activeYearId));
    const periodKeys = billingMonthKeysFromRule(r, yearForRule);
    const exceptIds = (r.fee_rule_except_students ?? []).map((x) => x.student_id);
    setRuleForm({
      target_scope: ts,
      grade_level: r.grade_level ?? "",
      classroom_ids: (r.fee_rule_classrooms ?? []).map((x) => x.classroom_id),
      student_ids: (r.fee_rule_students ?? []).map((x) => x.student_id),
      except_student_ids: exceptIds,
      monthly_amount: String(r.monthly_amount),
      recurrence: (r.recurrence as FeeRecurrence) || "monthly",
      due_day: String(r.due_day),
      billing_period_start: periodKeys.start,
      billing_period_end: periodKeys.end,
      notes: r.notes ?? "",
      generate_all_upfront: !!r.generate_all_upfront,
    });
    setShowTuitionExceptStudents(exceptIds.length > 0);
    setRuleDialog(true);
  };

  const validateTuitionRuleWizardStep = (step: 1 | 2 | 3): boolean => {
    if (step === 1) {
      if (ruleForm.target_scope === "grade_level" && !ruleForm.grade_level.trim()) {
        toast({ title: tuitionT("toast_pick_grade_level"), variant: "destructive" });
        return false;
      }
      if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length === 0) {
        toast({ title: tuitionT("toast_pick_classroom"), variant: "destructive" });
        return false;
      }
      if (ruleForm.target_scope === "students" && ruleForm.student_ids.length === 0) {
        toast({ title: tuitionT("toast_pick_students"), variant: "destructive" });
        return false;
      }
      return true;
    }
    if (step === 2) {
      if (!ruleForm.billing_period_start || !ruleForm.billing_period_end) {
        toast({ title: tuitionT("toast_pick_period"), variant: "destructive" });
        return false;
      }
      const amount = Number(ruleForm.monthly_amount);
      if (!Number.isFinite(amount) || amount < 0) {
        toast({ title: tuitionT("toast_pick_amount"), variant: "destructive" });
        return false;
      }
      return true;
    }
    return true;
  };

  const goTuitionRuleWizardNext = () => {
    if (!validateTuitionRuleWizardStep(ruleWizardStep)) return;
    setRuleWizardStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
  };

  const saveRule = async () => {
    if (!schoolId) return;
    if (
      !validateTuitionRuleWizardStep(1) ||
      !validateTuitionRuleWizardStep(2) ||
      !validateTuitionRuleWizardStep(3)
    ) {
      return;
    }
    if (!ruleForm.billing_period_start || !ruleForm.billing_period_end) {
      toast({ title: tuitionT("toast_pick_period"), variant: "destructive" });
      return;
    }
    const periodPayload = rulePeriodPayloadFromMonthKeys(
      ruleForm.billing_period_start,
      ruleForm.billing_period_end,
      ruleForm.recurrence,
    );
    if (ruleForm.target_scope === "grade_level" && !ruleForm.grade_level.trim()) {
      toast({ title: tuitionT("toast_pick_grade_level"), variant: "destructive" });
      return;
    }
    if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length === 0) {
      toast({ title: tuitionT("toast_pick_classroom"), variant: "destructive" });
      return;
    }
    if (ruleForm.target_scope === "students" && ruleForm.student_ids.length === 0) {
      toast({ title: tuitionT("toast_pick_students"), variant: "destructive" });
      return;
    }
    const payload = {
      school_id: schoolId,
      academic_year_id: activeYearId,
      target_scope: ruleForm.target_scope,
      grade_level:
        ruleForm.target_scope === "grade_level" ? ruleForm.grade_level.trim() : null,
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
    if (editingRule) {
      const { error } = await supabase.from("fee_rules").update(payload).eq("id", editingRule.id);
      if (error) {
        toast({ title: "Erro a guardar", description: error.message, variant: "destructive" });
        return;
      }
      ruleId = editingRule.id;
    } else {
      const { data: ins, error } = await supabase.from("fee_rules").insert(payload).select("id").single();
      if (error) {
        toast({ title: "Erro a guardar", description: error.message, variant: "destructive" });
        return;
      }
      ruleId = ins?.id ?? "";
    }
    if (!ruleId) {
      toast({ title: "Erro a guardar", description: "ID da regra em falta.", variant: "destructive" });
      return;
    }
    await supabase.from("fee_rule_classrooms").delete().eq("fee_rule_id", ruleId);
    await supabase.from("fee_rule_students").delete().eq("fee_rule_id", ruleId);
    await supabase.from("fee_rule_except_students").delete().eq("fee_rule_id", ruleId);
    if (ruleForm.target_scope === "classrooms" && ruleForm.classroom_ids.length > 0) {
      const { error: ce } = await supabase.from("fee_rule_classrooms").insert(
        ruleForm.classroom_ids.map((cid) => ({ fee_rule_id: ruleId, classroom_id: cid })),
      );
      if (ce) {
        toast({ title: "Erro ao guardar turmas", description: ce.message, variant: "destructive" });
        return;
      }
    }
    if (ruleForm.target_scope === "students" && ruleForm.student_ids.length > 0) {
      const { error: se } = await supabase.from("fee_rule_students").insert(
        ruleForm.student_ids.map((sid) => ({ fee_rule_id: ruleId, student_id: sid })),
      );
      if (se) {
        toast({ title: "Erro ao guardar alunos", description: se.message, variant: "destructive" });
        return;
      }
    }
    {
      const exceptIds = ruleForm.except_student_ids.filter((sid) => !ruleForm.student_ids.includes(sid));
      if (exceptIds.length > 0) {
        const { error: xe } = await supabase.from("fee_rule_except_students").insert(
          exceptIds.map((sid) => ({ fee_rule_id: ruleId, student_id: sid })),
        );
        if (xe) {
          toast({ title: "Erro ao guardar Excepto", description: xe.message, variant: "destructive" });
          return;
        }
      }
    }
    toast({ title: editingRule ? "Regra actualizada" : "Regra criada" });
    setRuleDialog(false);

    // Gerar automaticamente propinas para períodos em atraso e mês corrente
    if (activeYearId) {
      const yearStart = years.find((y) => y.id === activeYearId)?.start_date?.slice(0, 10);
      const savedRule: FeeRule = {
        id: ruleId,
        school_id: schoolId,
        academic_year_id: activeYearId,
        grade_level: payload.grade_level,
        monthly_amount: payload.monthly_amount,
        due_day: payload.due_day,
        months_count: payload.months_count,
        start_month: payload.start_month,
        end_month: payload.end_month,
        billing_start_date: payload.billing_start_date,
        billing_end_date: payload.billing_end_date,
        recurrence: payload.recurrence,
        generate_all_upfront: payload.generate_all_upfront,
        target_scope: payload.target_scope,
        notes: payload.notes,
        fee_rule_classrooms:
          ruleForm.target_scope === "classrooms"
            ? ruleForm.classroom_ids.map((cid) => ({ classroom_id: cid }))
            : [],
        fee_rule_students:
          ruleForm.target_scope === "students"
            ? ruleForm.student_ids.map((sid) => ({ student_id: sid }))
            : [],
        fee_rule_except_students: ruleForm.except_student_ids
          .filter((sid) => !ruleForm.student_ids.includes(sid))
          .map((sid) => ({ student_id: sid })),
      };
      const eligStudents = studentsMatchingFeeRule(savedRule, activeYearId, students, classrooms);

      let generatedCount = 0;
      const { data: autoGenerated, error: backfillErr } = await supabase.rpc(
        "backfill_recurring_charges_for_fee_rule",
        { _fee_rule_id: ruleId },
      );
      if (!backfillErr) {
        generatedCount = (autoGenerated as number | null) ?? 0;
      }
      const clientCount = await backfillTuitionFeesForRuleClient(
        supabase,
        savedRule,
        activeYearId,
        yearStart,
        eligStudents.map((s) => s.id),
      );
      generatedCount += clientCount;
      if (backfillErr && generatedCount <= 0) {
        toast({
          title: "Regra guardada",
          description: `Não foi possível gerar cobranças automaticamente: ${backfillErr.message}`,
          variant: "destructive",
        });
      }

      if (generatedCount > 0) {
        toast({
          title: "Cobranças geradas",
          description: `${generatedCount} cobrança(s) criada(s) automaticamente (meses anteriores e corrente).`,
        });
      }
    }

    fetchAll();
  };
  const confirmDeleteRule = async () => {
    if (!deleteRule) return;
    const { error } = await supabase.from("fee_rules").delete().eq("id", deleteRule);
    if (error) toast({ title: "Erro a apagar", description: error.message, variant: "destructive" });
    else toast({ title: "Regra apagada" });
    setDeleteRule(null);
    fetchAll();
  };

  const classroomsForRulePicker = useMemo(() => {
    if (!activeYearId) return classrooms;
    return classrooms.filter((c) => c.academic_year_id === activeYearId);
  }, [classrooms, activeYearId]);

  const openRuleDetail = useCallback(
    (r: FeeRule) => {
      setRuleDetailRule(r);
      const y =
        r.academic_year_id && years.some((x) => x.id === r.academic_year_id)
          ? r.academic_year_id
          : activeYearId;
      setRuleDetailYearId(y ?? years[0]?.id ?? null);
      setRuleDetailOpen(true);
    },
    [activeYearId, years],
  );

  const ruleDetailYearStart = useMemo(() => {
    if (!ruleDetailYearId) return null;
    const raw = years.find((x) => x.id === ruleDetailYearId)?.start_date;
    if (typeof raw === "string" && raw.trim().length >= 10) return raw.slice(0, 10);
    return null;
  }, [ruleDetailYearId, years]);

  const ruleDetailRows = useMemo(() => {
    if (!ruleDetailRule || !ruleDetailYearId || !ruleDetailYearStart) return [];
    const elig = studentsMatchingFeeRule(ruleDetailRule, ruleDetailYearId, students, classrooms);
    const rows: Array<{
      key: string;
      studentId: string;
      studentName: string;
      periodIndex: number;
      monthLabel: string;
      dueIso: string;
      fee: FeeListRow | null;
      baseEstimate: number;
    }> = [];
    const n = ruleDetailRule.months_count;
    for (const st of elig) {
      for (let p = 0; p < n; p++) {
        const dd = chargeRuleDueDateForPeriodIndex(ruleDetailRule, ruleDetailYearStart, p);
        if (!dd) continue;
        const fee = findTuitionFeeForPeriod(allFees, st.id, ruleDetailYearId, dd.monthIndex, dd.dueIso);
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
  }, [ruleDetailRule, ruleDetailYearId, ruleDetailYearStart, students, classrooms, allFees, monthNamesLong]);

  const generateRulePeriodFee = async (studentId: string, periodIndex: number) => {
    if (!ruleDetailRule || !ruleDetailYearId || !schoolId) return;
    const k = `${studentId}-${periodIndex}`;
    setRuleDetailGeneratingKey(k);
    const { data, error } = await supabase.rpc("generate_student_fee_for_rule_period", {
      _student_id: studentId,
      _academic_year_id: ruleDetailYearId,
      _fee_rule_id: ruleDetailRule.id,
      _period_index: periodIndex,
    });
    setRuleDetailGeneratingKey(null);
    if (error) {
      toast({ title: "Erro ao gerar", description: error.message, variant: "destructive" });
      return;
    }
    const created = typeof data === "number" ? data : Number(data);
    if (!Number.isFinite(created) || created <= 0) {
      toast({
        title: "Não foi possível gerar",
        description:
          "Já existe propina neste período para o aluno, ou outra regra tem prioridade (ex.: específica por aluno) sobre esta.",
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Propina criada" });
    await fetchAll();
  };

  const filteredFees = useMemo(() => {
    const now = Date.now();
    const search = feeSearch.trim().toLowerCase();
    return allFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (feeClassroomFilter !== "all" && f.student?.classroom_id !== feeClassroomFilter) return false;
      if (feeFilter === "paid" && !f.is_paid) return false;
      if (feeFilter === "pending" && f.is_paid) return false;
      if (feeFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (search && !(f.student?.full_name ?? "").toLowerCase().includes(search)) return false;
      return true;
    });
  }, [allFees, feeFilter, globalAcademicYearId, feeClassroomFilter, feeSearch]);

  const feesPage = useClientPagination(
    filteredFees,
    `fees|${feeFilter}|${globalAcademicYearId ?? ""}|${feeClassroomFilter}|${feeSearch}`,
  );

  const feeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allFees.forEach((f) => {
      const due = feeTotalDue(f);
      if (f.is_paid) paid += due;
      else {
        pending += due;
        if (new Date(f.due_date).getTime() < now) overdue += due;
      }
    });
    return { paid, pending, overdue };
  }, [allFees]);

  const latestPaymentByFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    payments.forEach((p) => {
      if (!p.student_fee_id) return;
      if (!map.has(p.student_fee_id)) map.set(p.student_fee_id, p);
    });
    return map;
  }, [payments]);

  const validatedPaymentIdsForInvoiceFetch = useMemo(() => {
    const ids = new Set<string>();
    for (const p of payments) if (p.status === "validado") ids.add(p.id);
    for (const p of activityPayments) if (p.status === "validado") ids.add(p.id);
    for (const p of transportPayments) if (p.status === "validado") ids.add(p.id);
    for (const p of mealPayments) if (p.status === "validado") ids.add(p.id);
    for (const p of eventPayments) if (p.status === "validado") ids.add(p.id);
    for (const p of enrollmentPayments) if (p.status === "validado") ids.add(p.id);
    return [...ids].sort();
  }, [payments, activityPayments, transportPayments, mealPayments, eventPayments, enrollmentPayments]);

  useEffect(() => {
    let cancelled = false;

    async function loadInvoicesForPayments() {
      if (!schoolId) {
        if (!cancelled) {
          setInvoiceByPaymentId({});
          setInvoiceByFeeId({});
          setStudentCreditByPaymentId({});
        }
        return;
      }

      const nextPay: Record<string, InvoiceListItem> = {};
      const nextFee: Record<string, InvoiceListItem> = {};
      const nextCreditByPay: Record<string, number> = {};
      /** Uma FT só pode aparecer numa cobrança — evita partilhar o mesmo nº entre meses. */
      const feeOwnerByInvoiceId = new Map<string, string>();
      const paymentOwnerByInvoiceId = new Map<string, string>();

      const claimFeeInvoice = (feeId: string, invItem: InvoiceListItem, force = false): boolean => {
        if (!feeId || !invItem.invoiceId) return false;
        const owner = feeOwnerByInvoiceId.get(invItem.invoiceId);
        if (owner && owner !== feeId) return false;
        if (!force && nextFee[feeId] && nextFee[feeId].invoiceId !== invItem.invoiceId) return false;
        nextFee[feeId] = invItem;
        feeOwnerByInvoiceId.set(invItem.invoiceId, feeId);
        return true;
      };

      // 1. Carregar faturas da escola
      const { data: recentInvoices } = await supabase
        .from("invoices")
        .select(
          "id, payment_id, student_id, document_number, invoice_status, pdf_url, credit_status, credited_amount, doc_type, original_invoice_id, credit_reason, line_description, gross_total, enrollment_fee_id",
        )
        .eq("school_id", schoolId)
        .order("doc_number", { ascending: false })
        .limit(600);

      const ncByOriginalInvoiceId = new Map<
        string,
        { id: string; documentNumber: string; grossTotal: number; reason?: string }
      >();
      for (const row of recentInvoices ?? []) {
        const dType = (row as { doc_type?: string }).doc_type?.toUpperCase();
        const origId = (row as { original_invoice_id?: string | null }).original_invoice_id;
        if (dType === "NC" && origId) {
          ncByOriginalInvoiceId.set(origId, {
            id: row.id as string,
            documentNumber: String(row.document_number ?? "").trim(),
            grossTotal: Number(row.gross_total || 0),
            reason: (row as { credit_reason?: string | null }).credit_reason ?? undefined,
          });
        }
      }

      const invMap = new Map<string, InvoiceListItem>();
      const creditByInvoiceId = new Map<string, number>();

      for (const row of recentInvoices ?? []) {
        const payId = row.payment_id as string | null;
        const efId = (row as { enrollment_fee_id?: string | null }).enrollment_fee_id;
        const st = String(row.invoice_status ?? "N").trim().toUpperCase();
        const linkedNC = ncByOriginalInvoiceId.get(row.id as string);
        const credStatus = (row as { credit_status?: string }).credit_status as
          | "NONE"
          | "PARTIALLY_CREDITED"
          | "FULLY_CREDITED"
          | undefined;
        const credAmount = Number(
          (row as { credited_amount?: number }).credited_amount ?? linkedNC?.grossTotal ?? 0,
        );

        const item: InvoiceListItem = {
          invoiceId: row.id as string,
          documentNumber: String(row.document_number ?? "").trim(),
          invoiceStatus: (st === "A" ? "A" : "N") as "N" | "A",
          pdfUrl: (row as { pdf_url?: string | null }).pdf_url ?? null,
          creditStatus: credStatus || (linkedNC ? "FULLY_CREDITED" : "NONE"),
          creditedAmount: credAmount,
          creditNoteId: linkedNC?.id || null,
          creditNoteNumber: linkedNC?.documentNumber || null,
          creditReason: (row as { credit_reason?: string | null }).credit_reason || linkedNC?.reason || null,
        };
        invMap.set(row.id as string, item);
        if (payId?.trim()) {
          nextPay[payId] = item;
          paymentOwnerByInvoiceId.set(item.invoiceId, payId);
        }
        if (efId?.trim()) {
          claimFeeInvoice(efId, item, true);
        }
      }

      // 1b. Abates de crédito do aluno por fatura aplicada
      const { data: creditDebits } = await supabase
        .from("student_credit_ledger" as never)
        .select("amount, applied_invoice_id, notes, reason")
        .eq("school_id", schoolId)
        .eq("direction", "debit")
        .limit(3000);

      for (const row of (creditDebits as Array<{
        amount?: number;
        applied_invoice_id?: string | null;
        notes?: string | null;
        reason?: string | null;
      }> | null) ?? []) {
        const amt = Math.max(0, Number(row.amount) || 0);
        if (!(amt > 0.01)) continue;
        if (row.applied_invoice_id) {
          creditByInvoiceId.set(
            row.applied_invoice_id,
            (creditByInvoiceId.get(row.applied_invoice_id) || 0) + amt,
          );
        }
      }
      for (const [invId, amt] of creditByInvoiceId) {
        const item = invMap.get(invId);
        if (item) item.studentCreditApplied = amt;
      }

      // 2. Pagamentos: só aceitar invoice_id se a fatura pertencer a este pagamento
      const { data: payRowsWithInvoice } = await supabase
        .from("payments")
        .select(
          "id, student_fee_id, activity_fee_id, transport_fee_id, meal_fee_id, event_fee_id, enrollment_fee_id, invoice_id, status, notes, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at",
        )
        .eq("school_id", schoolId);

      for (const p of payRowsWithInvoice ?? []) {
        const creditFromNotes = parseStudentCreditFromNotes(p.notes);
        if (creditFromNotes > 0.01) {
          nextCreditByPay[p.id] = Math.max(nextCreditByPay[p.id] || 0, creditFromNotes);
        }

        let invItem: InvoiceListItem | undefined;
        if (p.invoice_id) {
          const candidate = invMap.get(p.invoice_id);
          const ownerPay = paymentOwnerByInvoiceId.get(p.invoice_id);
          // Só ligar se a FT for deste pagamento (ou ainda sem dono)
          if (candidate && (!ownerPay || ownerPay === p.id)) {
            invItem = candidate;
            paymentOwnerByInvoiceId.set(p.invoice_id, p.id);
          }
        }
        if (!invItem && nextPay[p.id]) {
          invItem = nextPay[p.id];
        }
        if (!invItem && p.invoice_id) {
          invItem = {
            invoiceId: p.invoice_id,
            documentNumber: "FT",
            invoiceStatus: "N",
          };
        }
        if (!invItem) continue;

        if (p.has_credit_note) {
          invItem = {
            ...invItem,
            creditNoteId: p.credit_note_id || invItem.creditNoteId,
            creditNoteNumber: p.credit_note_number || invItem.creditNoteNumber,
            creditedAmount: p.credited_amount || invItem.creditedAmount,
            creditStatus: invItem.creditStatus === "NONE" ? "PARTIALLY_CREDITED" : invItem.creditStatus,
          };
        }
        if (creditFromNotes > 0.01) {
          invItem = {
            ...invItem,
            studentCreditApplied: Math.max(Number(invItem.studentCreditApplied) || 0, creditFromNotes),
          };
        }
        nextPay[p.id] = invItem;
        // Ligação directa pagamento → cobrança (1:1) — prioridade máxima
        if (p.student_fee_id) claimFeeInvoice(p.student_fee_id, invItem, true);
        if (p.activity_fee_id) claimFeeInvoice(p.activity_fee_id, invItem, true);
        if (p.transport_fee_id) claimFeeInvoice(p.transport_fee_id, invItem, true);
        if (p.meal_fee_id) claimFeeInvoice(p.meal_fee_id, invItem, true);
        if (p.event_fee_id) claimFeeInvoice(p.event_fee_id, invItem, true);
        if (p.enrollment_fee_id) claimFeeInvoice(p.enrollment_fee_id, invItem, true);
      }

      // 3. enrollment_fees.invoice_id directo
      const { data: enFeesWithInvoice } = await supabase
        .from("enrollment_fees")
        .select("id, invoice_id")
        .eq("school_id", schoolId)
        .not("invoice_id", "is", null);

      for (const ef of enFeesWithInvoice ?? []) {
        if (ef.invoice_id && invMap.has(ef.invoice_id)) {
          claimFeeInvoice(ef.id, invMap.get(ef.invoice_id)!);
        }
      }

      // 4. billing_items.invoice_id → cobrança legada (só se FT ainda livre)
      const { data: billedItems } = await supabase
        .from("billing_items")
        .select("legacy_fee_id, invoice_id, status")
        .eq("school_id", schoolId)
        .not("invoice_id", "is", null)
        .not("legacy_fee_id", "is", null)
        .in("status", ["INVOICED", "PAID"]);

      for (const bi of billedItems ?? []) {
        const feeId = bi.legacy_fee_id as string | null;
        const invId = bi.invoice_id as string | null;
        if (!feeId || !invId) continue;
        const invItem = invMap.get(invId);
        if (invItem) {
          claimFeeInvoice(feeId, invItem);
        } else if (!nextFee[feeId] && !feeOwnerByInvoiceId.has(invId)) {
          claimFeeInvoice(feeId, {
            invoiceId: invId,
            documentNumber: "FT",
            invoiceStatus: "N",
          });
        }
      }

      // 5. payment_billing_items: só preencher cobranças ainda sem FT e FT ainda sem dono
      const { data: pbiRows } = await supabase
        .from("payment_billing_items")
        .select("billing_item_id, payment_id")
        .eq("school_id", schoolId)
        .limit(2000);

      const pbiBillingIds = [
        ...new Set((pbiRows ?? []).map((r) => r.billing_item_id).filter(Boolean)),
      ] as string[];
      const pbiPayIds = [...new Set((pbiRows ?? []).map((r) => r.payment_id).filter(Boolean))] as string[];

      const legacyByBillingId = new Map<string, string>();
      if (pbiBillingIds.length) {
        const { data: biLegacy } = await supabase
          .from("billing_items")
          .select("id, legacy_fee_id")
          .in("id", pbiBillingIds)
          .not("legacy_fee_id", "is", null);
        for (const bi of biLegacy ?? []) {
          if (bi.id && bi.legacy_fee_id) legacyByBillingId.set(bi.id, bi.legacy_fee_id);
        }
      }

      const invoiceIdByPaymentId = new Map<string, string>();
      for (const [pid, inv] of Object.entries(nextPay)) {
        if (inv.invoiceId) invoiceIdByPaymentId.set(pid, inv.invoiceId);
      }
      const missingPayIds = pbiPayIds.filter((id) => !invoiceIdByPaymentId.has(id));
      if (missingPayIds.length) {
        const { data: payInv } = await supabase
          .from("payments")
          .select("id, invoice_id")
          .in("id", missingPayIds)
          .not("invoice_id", "is", null);
        for (const p of payInv ?? []) {
          if (!p.id || !p.invoice_id) continue;
          const ownerPay = paymentOwnerByInvoiceId.get(p.invoice_id);
          if (ownerPay && ownerPay !== p.id) continue;
          invoiceIdByPaymentId.set(p.id, p.invoice_id);
        }
      }

      for (const row of pbiRows ?? []) {
        const feeId = row.billing_item_id ? legacyByBillingId.get(row.billing_item_id) : undefined;
        const invId = row.payment_id ? invoiceIdByPaymentId.get(row.payment_id) : undefined;
        if (!feeId || !invId || nextFee[feeId]) continue;
        const invItem = invMap.get(invId) || nextPay[row.payment_id as string];
        if (invItem) {
          claimFeeInvoice(feeId, invItem);
        } else if (!feeOwnerByInvoiceId.has(invId)) {
          claimFeeInvoice(feeId, {
            invoiceId: invId,
            documentNumber: "FT",
            invoiceStatus: "N",
          });
        }
      }

      if (!cancelled) {
        setInvoiceByPaymentId(nextPay);
        setInvoiceByFeeId(nextFee);
        setStudentCreditByPaymentId(nextCreditByPay);
      }
    }

    void loadInvoicesForPayments();
    return () => {
      cancelled = true;
    };
  }, [schoolId, validatedPaymentIdsForInvoiceFetch]);

  const pendingValidations = useMemo(() => {
    return allFees
      .map((f) => ({ fee: f, payment: latestPaymentByFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: FeeListRow; payment: PaymentListRow }>;
  }, [allFees, latestPaymentByFee]);

  /** Gera FT (AGT) ou comprovativo interno após validação; falhas não revertem o pagamento. */
  const emitFtAfterValidation = async (
    paymentIds: string[],
  ): Promise<{ ok: boolean; results?: EmitFiscalInvoicesResult[]; message?: string }> => {
    const ids = [...new Set(paymentIds.filter(Boolean))];
    if (!ids.length) return { ok: true, results: [] };

    let useExternalBilling = usaFaturacaoExterna;
    if (schoolId) {
      const { data: billingFlags, error: flagsErr } = await supabase.rpc("get_school_billing_flags", {
        _school_id: schoolId,
      });
      if (!flagsErr && billingFlags) {
        const row = (Array.isArray(billingFlags) ? billingFlags[0] : billingFlags) as
          | { usa_faturacao_externa?: boolean }
          | null
          | undefined;
        useExternalBilling = !!row?.usa_faturacao_externa;
        if (useExternalBilling !== usaFaturacaoExterna) {
          setUsaFaturacaoExterna(useExternalBilling);
        }
      }
    }

    // Se usa faturação externa, notifica os comprovativos/webhook em background mas NÃO bloqueia a emissão fiscal AGT do Edukamba
    if (useExternalBilling) {
      void invokeEmitPaymentReceipt(ids);
    }

    // Fluxo principal: emitir FT fiscal certificada pela AGT
    const fx = await invokeEmitFiscalInvoices(ids);
    const emitted = fx.results?.filter((r) => r.status === "emitted" && r.invoice_id?.trim()) ?? [];
    const skipped = fx.results?.filter((r) => r.status === "skipped") ?? [];
    const errored = fx.results?.filter((r) => r.status === "error") ?? [];

    if (emitted.length > 0) {
      setInvoiceByPaymentId((prev) => {
        const next = { ...prev };
        for (const r of emitted) {
          const pid = r.payment_id?.trim();
          const iid = r.invoice_id?.trim();
          if (!pid || !iid) continue;
          next[pid] = {
            invoiceId: iid,
            documentNumber: r.document_number?.trim() ?? "",
            invoiceStatus: "N",
          };
        }
        return next;
      });

      setInvoiceByFeeId((prev) => {
        const next = { ...prev };
        for (const r of emitted) {
          const pid = r.payment_id?.trim();
          const iid = r.invoice_id?.trim();
          if (!pid || !iid) continue;
          const p = payments.find((x) => x.id === pid) ||
                    activityPayments.find((x) => x.id === pid) ||
                    transportPayments.find((x) => x.id === pid) ||
                    mealPayments.find((x) => x.id === pid) ||
                    eventPayments.find((x) => x.id === pid) ||
                    enrollmentPayments.find((x) => x.id === pid);
          const fid = p?.student_fee_id || p?.activity_fee_id || p?.transport_fee_id || p?.meal_fee_id || p?.event_fee_id || p?.enrollment_fee_id;
          if (fid) {
            next[fid] = {
              invoiceId: iid,
              documentNumber: r.document_number?.trim() ?? "",
              invoiceStatus: "N",
            };
          }
        }
        return next;
      });

      const firstDoc = emitted[0].document_number || "Fatura fiscal";
      toast({
        title: "Fatura emitida com sucesso",
        description: emitted.length === 1 ? `${firstDoc} gerada e enviada ao encarregado.` : `${emitted.length} faturas geradas com sucesso.`,
      });
    }

    const showFiscalFailureToast = () => {
      toast({
        title: "Fatura fiscal (AGT)",
        description: formatEmitFiscalInvoicesFailureDescription(fx.results, {
          includeSkipped: emitted.length === 0,
          topLevelMessage: fx.message,
        }),
        variant: "destructive",
      });
    };

    if (!fx.ok && !fx.results?.length) {
      showFiscalFailureToast();
      return fx;
    }

    if (errored.length > 0) {
      showFiscalFailureToast();
    } else if (skipped.length > 0 && emitted.length === 0) {
      showFiscalFailureToast();
    }

    if (emitted.length > 0) {
      toast({
        title: emitted.length > 1 ? "Faturas emitidas" : "Fatura emitida",
        description: (
          <div className="flex flex-col gap-2 pt-0.5">
            <p className="text-sm text-muted-foreground">Transfira o PDF (FACTURA‑RECIBO) para cada documento.</p>
            <ul className="list-none space-y-1.5 text-sm">
              {emitted.map((r) => (
                <li key={`${r.invoice_id}_${r.payment_id}`}>
                  <button
                    type="button"
                    className="block w-fit text-left font-medium text-primary underline underline-offset-2 hover:no-underline"
                    onClick={() => {
                      void (async () => {
                        const id = r.invoice_id?.trim();
                        if (!id) return;
                        try {
                          await downloadFiscalInvoicePdfById(id);
                          toast({
                            title: "PDF transferido",
                            description: r.document_number?.trim()
                              ? `FACTURA‑RECIBO ${r.document_number.trim()} guardada.`
                              : "Guarde ou partilhe o ficheiro conforme necessário.",
                          });
                        } catch (e: unknown) {
                          const msg = e instanceof Error ? e.message : String(e);
                          toast({ title: "Erro ao gerar PDF", description: msg, variant: "destructive" });
                        }
                      })();
                    }}
                  >
                    {r.document_number?.trim() || "Transferir PDF"} — FACTURA‑RECIBO
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ),
      });
    }
    return fx;
  };

  const finalizeStudentFeeValidation = async (fee: FeeListRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("student_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      const monthLabel = fee.month_index ? monthNamesLong[fee.month_index - 1] : "";
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento validado — ${monthLabel}`.trim(),
        description: `O pagamento da propina de ${fee.student.full_name} (${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    return null;
  };

  const finalizeActivityFeeValidation = async (fee: ActivityFeeRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("activity_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento validado — ${fee.activity?.name ?? "atividade"}`,
        description: `O pagamento da atividade ${fee.activity?.name ?? ""} de ${fee.student.full_name} (${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    return null;
  };

  const finalizeTransportFeeValidation = async (fee: TransportFeeRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("transport_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de transporte validado`,
        description: `O pagamento do transporte (${fee.route?.name ?? "rota"}) de ${fee.student.full_name} (${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    return null;
  };

  const finalizeMealFeeValidation = async (fee: MealFeeRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("meal_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de refeições validado`,
        description: `O pagamento do plano ${fee.meal_program?.name ?? "refeições"} de ${fee.student.full_name} (${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    return null;
  };

  const finalizeEventFeeValidation = async (fee: EventFeeRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("event_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de evento validado`,
        description: `O pagamento do evento «${fee.event?.title ?? "evento"}» (${fee.student?.full_name ?? "aluno"}, ${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/eventos?tab=cobrancas",
      });
    }
    return null;
  };

  const finalizeEnrollmentFeeValidation = async (fee: EnrollmentFeeRow, payment: PaymentListRow, userId: string | null): Promise<string | null> => {
    if (!schoolId) return "Sem escola";
    const { error: payErr } = await supabase
      .from("payments")
      .update({ status: "validado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: null })
      .eq("id", payment.id);
    if (payErr) return payErr.message;
    const { error: feeErr } = await supabase.from("enrollment_fees").update({ is_paid: true }).eq("id", fee.id);
    if (feeErr) return feeErr.message;
    if (fee.student?.parent_id) {
      const label = fee.fee_type === "RENEWAL" ? "renovação de matrícula" : "matrícula";
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de ${label} validado`,
        description: `O pagamento da ${label} de ${fee.student.full_name} (${fmtAOA(Number(payment.amount_paid))}) foi validado pela escola. Obrigado!`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    return null;
  };

  const setBulkActivityFeeChecked = (feeId: string, checked: boolean) => {
    setBulkSelectedActivityFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(feeId);
      else next.delete(feeId);
      return next;
    });
  };

  const setBulkTransportFeeChecked = (feeId: string, checked: boolean) => {
    setBulkSelectedTransportFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(feeId);
      else next.delete(feeId);
      return next;
    });
  };

  const setBulkMealFeeChecked = (feeId: string, checked: boolean) => {
    setBulkSelectedMealFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(feeId);
      else next.delete(feeId);
      return next;
    });
  };

  const setBulkEventFeeChecked = (feeId: string, checked: boolean) => {
    setBulkSelectedEventFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(feeId);
      else next.delete(feeId);
      return next;
    });
  };

  const setBulkEnrollmentFeeChecked = (feeId: string, checked: boolean) => {
    setBulkSelectedEnrollmentFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(feeId);
      else next.delete(feeId);
      return next;
    });
  };

  const setBulkTuitionFeeChecked = (studentFeeId: string, checked: boolean) => {
    setBulkSelectedTuitionFeeIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(studentFeeId);
      else next.delete(studentFeeId);
      return next;
    });
  };

  const bulkValidateFees = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedTuitionFeeIds]
      .map((id) => allFees.find((f) => f.id === id))
      .filter((f): f is FeeListRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione propinas não pagas para validação em lote (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeStudentFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("fee", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedTuitionFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  const viewProof = async (path: string) => {
    try {
      await openFileUrl(path, "payment-proofs");
    } catch (e) {
      toast({
        title: "Erro a abrir comprovativo",
        description: e instanceof Error ? e.message : "Sem URL",
        variant: "destructive",
      });
    }
  };

  const copySchoolIban = async () => {
    if (!schoolBankIban) return;
    try {
      await navigator.clipboard.writeText(schoolBankIban);
      toast({ title: embeddedT("iban_copied") });
    } catch {
      toast({ title: embeddedT("iban_copy_error"), variant: "destructive" });
    }
  };

  const submitParentDetailsProof = async () => {
    if (!detailsDialog || !schoolId || !isParent) return;
    if (!usarAnexoEncarregado) return;
    if (!parentDetailsFile) {
      toast({ title: "Selecione um ficheiro", description: "É necessário anexar o comprovativo.", variant: "destructive" });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id;
    if (!userId) {
      toast({ title: "Sessão expirada", variant: "destructive" });
      return;
    }

    const kind = detailsDialog.kind;
    const fee = detailsDialog.fee;
    const studentId = fee.student_id;
    const valorServico = chargeDueForFee(kind, fee);
    const parentId = fee.student?.parent_id ?? null;

    setParentDetailsUploading(true);
    let proofPath: string | null = null;
    try {
      proofPath = await uploadFileToR2(parentDetailsFile, { prefix: "payment-proofs" });
    } catch (e) {
      setParentDetailsUploading(false);
      const msg = e instanceof R2UploadError ? e.message : e instanceof Error ? e.message : "Upload failed";
      toast({ title: "Erro a enviar ficheiro", description: msg, variant: "destructive" });
      return;
    }

    const insertPayload = {
      amount: valorServico,
      amount_paid: valorServico,
      student_id: studentId,
      payer_id: parentId || userId || null,
      payment_method: "TRANSFERENCIA",
      method: "transferencia",
      proof_url: proofPath,
      status: "pendente",
      submitted_by: userId,
      school_id: schoolId,
      notes: null,
      student_fee_id: kind === "fee" ? fee.id : null,
      activity_fee_id: kind === "activity" ? fee.id : null,
      transport_fee_id: kind === "transport" ? fee.id : null,
      meal_fee_id: kind === "meal" ? fee.id : null,
      event_fee_id: kind === "event" ? fee.id : null,
      enrollment_fee_id: kind === "enrollment" ? fee.id : null,
    };
    const { error: insErr } = await supabase.from("payments").insert(insertPayload).select("id").single();
    setParentDetailsUploading(false);
    if (insErr) {
      toast({ title: "Erro a registar pagamento", description: insErr.message, variant: "destructive" });
      return;
    }
    setParentDetailsFile(null);
    setDetailsDialog(null);
    toast({ title: "Comprovativo enviado para validação" });
    await fetchAll();
  };

  const validatePayment = async (fee: FeeListRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = feeTotalDue(fee);
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeStudentFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const confirmReject = async () => {
    if (!rejectDialog || !schoolId || !canValidatePaymentProofs) return;
    const payment = rejectDialog;
    const fee = payment.student_fee_id ? allFees.find((f) => f.id === payment.student_fee_id) : null;
    const actFee = payment.activity_fee_id ? allActivityFees.find((f) => f.id === payment.activity_fee_id) : null;
    const trFee = payment.transport_fee_id ? allTransportFees.find((f) => f.id === payment.transport_fee_id) : null;
    const meFee = payment.meal_fee_id ? allMealFees.find((f) => f.id === payment.meal_fee_id) : null;
    const evFee = payment.event_fee_id ? allEventFees.find((f) => f.id === payment.event_fee_id) : null;
    const enFee = payment.enrollment_fee_id ? allEnrollmentFees.find((f) => f.id === payment.enrollment_fee_id) : null;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const { error } = await supabase
      .from("payments")
      .update({ status: "rejeitado", validated_by: userId, validated_at: new Date().toISOString(), rejection_reason: rejectReason || null })
      .eq("id", payment.id);
    if (error) {
      setValidatingId(null);
      toast({ title: "Erro a rejeitar", description: error.message, variant: "destructive" });
      return;
    }
    if (fee?.student?.parent_id) {
      const monthLabel = fee.month_index ? monthNamesLong[fee.month_index - 1] : "";
      const followUp = usarAnexoEncarregado
        ? "Por favor reenvie o comprovativo correto."
        : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: fee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento rejeitado — ${monthLabel}`.trim(),
        description: `O comprovativo de pagamento de ${fee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    if (actFee?.student?.parent_id) {
      const followUp = usarAnexoEncarregado ? "Por favor reenvie o comprovativo correto." : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: actFee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento rejeitado — ${actFee.activity?.name ?? "atividade"}`,
        description: `O comprovativo de pagamento da atividade ${actFee.activity?.name ?? ""} de ${actFee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    if (trFee?.student?.parent_id) {
      const followUp = usarAnexoEncarregado ? "Por favor reenvie o comprovativo correto." : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: trFee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de transporte rejeitado`,
        description: `O comprovativo de pagamento do transporte (${trFee.route?.name ?? "rota"}) de ${trFee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    if (meFee?.student?.parent_id) {
      const followUp = usarAnexoEncarregado ? "Por favor reenvie o comprovativo correto." : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: meFee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de refeições rejeitado`,
        description: `O comprovativo de pagamento do plano ${meFee.meal_program?.name ?? "refeições"} de ${meFee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    if (evFee?.student?.parent_id) {
      const followUp = usarAnexoEncarregado ? "Por favor reenvie o comprovativo correto." : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: evFee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de evento rejeitado`,
        description: `O comprovativo do evento «${evFee.event?.title ?? "evento"}» de ${evFee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/eventos?tab=cobrancas",
      });
    }
    if (enFee?.student?.parent_id) {
      const lbl = enFee.fee_type === "RENEWAL" ? "renovação de matrícula" : "matrícula";
      const followUp = usarAnexoEncarregado ? "Por favor reenvie o comprovativo correto." : "Para regularizar o pagamento, dirija-se à escola.";
      await supabase.from("notifications").insert({
        recipient_id: enFee.student.parent_id,
        school_id: schoolId,
        title: `Pagamento de ${lbl} rejeitado`,
        description: `O comprovativo do pagamento da ${lbl} de ${enFee.student.full_name} foi rejeitado. ${rejectReason ? `Motivo: ${rejectReason}. ` : ""}${followUp}`,
        category: "pagamento",
        link: "https://www.edukamba.com/propinas",
      });
    }
    setValidatingId(null);
    setRejectDialog(null);
    setRejectReason("");
    toast({ title: "Pagamento rejeitado", description: "O encarregado foi notificado." });
    await fetchAll();
  };

  const sendReminder = async (fee: FeeListRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingFeeId(fee.id);
    const monthLabel = fee.month_index ? monthNamesLong[fee.month_index - 1] : "";
    const title = `Lembrete de propina ${monthLabel}`.trim();
    const description = `A propina de ${fee.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(feeTotalDue(fee))} venceu em ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    });
    if (!error && (fee.student_id ?? fee.student?.id)) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id ?? fee.student?.id, title, description, link: `https://www.edukamba.com/propinas` },
      });
    }
    setRemindingFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const sendBulkReminders = async () => {
    const targets = filteredFees.filter((f) => !f.is_paid && f.student?.parent_id);
    if (targets.length === 0) {
      toast({ title: "Sem destinatários", description: "Não há propinas em dívida com encarregado associado." });
      return;
    }
    const rows = targets.map((f) => ({
      recipient_id: f.student!.parent_id!,
      school_id: schoolId!,
      title: `Lembrete de propina ${f.month_index ? monthNamesLong[f.month_index - 1] : ""}`.trim(),
      description: `A propina de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(feeTotalDue(f))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      targets.forEach((f, i) => {
        const studentId = f.student_id ?? f.student?.id;
        if (!studentId) return;
        void supabase.functions.invoke("send-cobrar-email", {
          body: {
            student_id: studentId,
            title: rows[i].title,
            description: rows[i].description,
            link: "https://www.edukamba.com/propinas",
          },
        });
      });
    }
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${rows.length} lembrete(s) enviado(s)` });
  };

  /** Cobrar (lembrete + email) só para as propinas actualmente seleccionadas na lista. */
  const sendBulkRemindersForSelectedTuitionFees = async () => {
    if (!schoolId) return;
    const fees = [...bulkSelectedTuitionFeeIds]
      .map((id) => allFees.find((f) => f.id === id))
      .filter((f): f is FeeListRow => !!f && !f.is_paid && !!f.student?.parent_id);
    if (fees.length === 0) {
      toast({
        title: "Sem destinatários",
        description: "Seleccione propinas não pagas com encarregado associado.",
        variant: "destructive",
      });
      return;
    }
    setBulkRemindingTuition(true);
    const rows = fees.map((f) => {
      const monthLabel = f.month_index ? monthNamesLong[f.month_index - 1] : "";
      const title = `Lembrete de propina ${monthLabel}`.trim();
      const description = `A propina de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(feeTotalDue(f))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
      return {
        recipient_id: f.student!.parent_id!,
        school_id: schoolId,
        title,
        description,
        category: "pagamento_lembrete",
        link: "https://www.edukamba.com/propinas",
      };
    });
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      fees.forEach((f, i) => {
        const studentId = f.student_id ?? f.student?.id;
        if (studentId) {
          void supabase.functions.invoke("send-cobrar-email", {
            body: {
              student_id: studentId,
              title: rows[i].title,
              description: rows[i].description,
              link: "https://www.edukamba.com/propinas",
            },
          });
        }
      });
    }
    setBulkRemindingTuition(false);
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${fees.length} cobrança(s) enviada(s)`, description: "Lembrete no portal e email quando configurado." });
  };

  // ===== Activity fees logic =====
  const filteredActivityFees = useMemo(() => {
    const now = Date.now();
    const search = actSearch.trim().toLowerCase();
    return allActivityFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (actActivityFilter !== "all" && f.activity_id !== actActivityFilter) return false;
      if (actFilter === "paid" && !f.is_paid) return false;
      if (actFilter === "pending" && f.is_paid) return false;
      if (actFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (search && !(f.student?.full_name ?? "").toLowerCase().includes(search) && !(f.activity?.name ?? "").toLowerCase().includes(search)) return false;
      return true;
    });
  }, [allActivityFees, actFilter, globalAcademicYearId, actActivityFilter, actSearch]);

  const actPage = useClientPagination(
    filteredActivityFees,
    `act|${actFilter}|${globalAcademicYearId ?? ""}|${actActivityFilter}|${actSearch}`,
  );

  const activityFeeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allActivityFees.forEach((f) => {
      const due = feeTotalDue(f);
      if (f.is_paid) paid += due;
      else {
        pending += due;
        if (new Date(f.due_date).getTime() < now) overdue += due;
      }
    });
    return { paid, pending, overdue };
  }, [allActivityFees]);

  const latestPaymentByActivityFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    activityPayments.forEach((p) => {
      if (!p.activity_fee_id) return;
      if (!map.has(p.activity_fee_id)) map.set(p.activity_fee_id, p);
    });
    return map;
  }, [activityPayments]);

  const pendingActivityValidations = useMemo(() => {
    return allActivityFees
      .map((f) => ({ fee: f, payment: latestPaymentByActivityFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: ActivityFeeRow; payment: PaymentListRow }>;
  }, [allActivityFees, latestPaymentByActivityFee]);

  const validateActivityPayment = async (fee: ActivityFeeRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = feeTotalDue(fee);
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeActivityFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const bulkValidateActivityFeesList = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedActivityFeeIds]
      .map((id) => allActivityFees.find((f) => f.id === id))
      .filter((f): f is ActivityFeeRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione cobranças extracurriculares não pagas (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByActivityFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeActivityFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("activity", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedActivityFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  const sendActivityReminder = async (fee: ActivityFeeRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingActFeeId(fee.id);
    const title = `Lembrete — ${fee.activity?.name ?? "Atividade"}`;
    const description = `A cobrança da atividade ${fee.activity?.name ?? ""} de ${fee.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(fee.amount_due))} venceu em ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    });
    if (!error) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id, title, description, link: `https://www.edukamba.com/propinas` },
      });
    }
    setRemindingActFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const sendActivityBulkReminders = async () => {
    const targets = filteredActivityFees.filter((f) => !f.is_paid && f.student?.parent_id);
    if (targets.length === 0) {
      toast({ title: "Sem destinatários", description: "Não há cobranças em dívida com encarregado associado." });
      return;
    }
    const rows = targets.map((f) => ({
      recipient_id: f.student!.parent_id!,
      school_id: schoolId!,
      title: `Lembrete — ${f.activity?.name ?? "Atividade"}`,
      description: `A cobrança da atividade ${f.activity?.name ?? ""} de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(f.amount_due))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      targets.forEach((f, i) => {
        void supabase.functions.invoke("send-cobrar-email", {
          body: {
            student_id: f.student_id,
            title: rows[i].title,
            description: rows[i].description,
            link: "https://www.edukamba.com/propinas",
          },
        });
      });
    }
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${rows.length} lembrete(s) enviado(s)` });
  };

  // ===== Transport fees logic =====
  const filteredTransportFees = useMemo(() => {
    const now = Date.now();
    const search = trSearch.trim().toLowerCase();
    return allTransportFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (trRouteFilter !== "all" && f.route_id !== trRouteFilter) return false;
      if (trFilter === "paid" && !f.is_paid) return false;
      if (trFilter === "pending" && f.is_paid) return false;
      if (trFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (search && !(f.student?.full_name ?? "").toLowerCase().includes(search) && !(f.route?.name ?? "").toLowerCase().includes(search)) return false;
      return true;
    });
  }, [allTransportFees, trFilter, globalAcademicYearId, trRouteFilter, trSearch]);

  const trPage = useClientPagination(
    filteredTransportFees,
    `tr|${trFilter}|${globalAcademicYearId ?? ""}|${trRouteFilter}|${trSearch}`,
  );

  const transportFeeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allTransportFees.forEach((f) => {
      const due = feeTotalDue(f);
      if (f.is_paid) paid += due;
      else {
        pending += due;
        if (new Date(f.due_date).getTime() < now) overdue += due;
      }
    });
    return { paid, pending, overdue };
  }, [allTransportFees]);

  const latestPaymentByTransportFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    transportPayments.forEach((p) => {
      if (!p.transport_fee_id) return;
      if (!map.has(p.transport_fee_id)) map.set(p.transport_fee_id, p);
    });
    return map;
  }, [transportPayments]);

  const pendingTransportValidations = useMemo(() => {
    return allTransportFees
      .map((f) => ({ fee: f, payment: latestPaymentByTransportFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: TransportFeeRow; payment: PaymentListRow }>;
  }, [allTransportFees, latestPaymentByTransportFee]);

  const validateTransportPayment = async (fee: TransportFeeRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = feeTotalDue(fee);
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeTransportFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const bulkValidateTransportFeesList = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedTransportFeeIds]
      .map((id) => allTransportFees.find((f) => f.id === id))
      .filter((f): f is TransportFeeRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione mensalidades de transporte não pagas (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByTransportFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeTransportFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("transport", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedTransportFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  const sendTransportReminder = async (fee: TransportFeeRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingTrFeeId(fee.id);
    const title = `Lembrete — Transporte (${fee.route?.name ?? "rota"})`;
    const description = `A cobrança do transporte de ${fee.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(fee.amount_due))} venceu em ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    });
    if (!error) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id, title, description, link: `https://www.edukamba.com/propinas` },
      });
    }
    setRemindingTrFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const sendTransportBulkReminders = async () => {
    const targets = filteredTransportFees.filter((f) => !f.is_paid && f.student?.parent_id);
    if (targets.length === 0) {
      toast({ title: "Sem destinatários", description: "Não há cobranças em dívida com encarregado associado." });
      return;
    }
    const rows = targets.map((f) => ({
      recipient_id: f.student!.parent_id!,
      school_id: schoolId!,
      title: `Lembrete — Transporte (${f.route?.name ?? "rota"})`,
      description: `A cobrança do transporte de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(f.amount_due))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      targets.forEach((f, i) => {
        void supabase.functions.invoke("send-cobrar-email", {
          body: {
            student_id: f.student_id,
            title: rows[i].title,
            description: rows[i].description,
            link: "https://www.edukamba.com/propinas",
          },
        });
      });
    }
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${rows.length} lembrete(s) enviado(s)` });
  };

  // ===== Meal fees logic =====
  const filteredMealFees = useMemo(() => {
    const now = Date.now();
    const search = meSearch.trim().toLowerCase();
    return allMealFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (meProgramFilter !== "all" && f.meal_program_id !== meProgramFilter) return false;
      if (meFilter === "paid" && !f.is_paid) return false;
      if (meFilter === "pending" && f.is_paid) return false;
      if (meFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (
        search &&
        !(f.student?.full_name ?? "").toLowerCase().includes(search) &&
        !(f.meal_program?.name ?? "").toLowerCase().includes(search)
      )
        return false;
      return true;
    });
  }, [allMealFees, meFilter, globalAcademicYearId, meProgramFilter, meSearch]);

  const mealPage = useClientPagination(
    filteredMealFees,
    `meal|${meFilter}|${globalAcademicYearId ?? ""}|${meProgramFilter}|${meSearch}`,
  );

  const mealFeeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allMealFees.forEach((f) => {
      const due = feeTotalDue(f);
      if (f.is_paid) paid += due;
      else {
        pending += due;
        if (new Date(f.due_date).getTime() < now) overdue += due;
      }
    });
    return { paid, pending, overdue };
  }, [allMealFees]);

  const latestPaymentByMealFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    mealPayments.forEach((p) => {
      if (!p.meal_fee_id) return;
      if (!map.has(p.meal_fee_id)) map.set(p.meal_fee_id, p);
    });
    return map;
  }, [mealPayments]);

  const pendingMealValidations = useMemo(() => {
    return allMealFees
      .map((f) => ({ fee: f, payment: latestPaymentByMealFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: MealFeeRow; payment: PaymentListRow }>;
  }, [allMealFees, latestPaymentByMealFee]);

  const validateMealPayment = async (fee: MealFeeRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = feeTotalDue(fee);
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeMealFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const bulkValidateMealFeesList = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedMealFeeIds]
      .map((id) => allMealFees.find((f) => f.id === id))
      .filter((f): f is MealFeeRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione cobranças de refeições não pagas (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByMealFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeMealFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("meal", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedMealFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  const sendMealReminder = async (fee: MealFeeRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingMeFeeId(fee.id);
    const title = `Lembrete — Refeições (${fee.meal_program?.name ?? "plano"})`;
    const description = `A cobrança de refeições (${fee.meal_program?.name ?? "plano"}) de ${fee.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(fee.amount_due))} venceu em ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    });
    if (!error) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id, title, description, link: `https://www.edukamba.com/propinas` },
      });
    }
    setRemindingMeFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const sendMealBulkReminders = async () => {
    const targets = filteredMealFees.filter((f) => !f.is_paid && f.student?.parent_id);
    if (targets.length === 0) {
      toast({ title: "Sem destinatários", description: "Não há cobranças em dívida com encarregado associado." });
      return;
    }
    const rows = targets.map((f) => ({
      recipient_id: f.student!.parent_id!,
      school_id: schoolId!,
      title: `Lembrete — Refeições (${f.meal_program?.name ?? "plano"})`,
      description: `A cobrança de refeições de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(f.amount_due))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      targets.forEach((f, i) => {
        void supabase.functions.invoke("send-cobrar-email", {
          body: {
            student_id: f.student_id,
            title: rows[i].title,
            description: rows[i].description,
            link: "https://www.edukamba.com/propinas",
          },
        });
      });
    }
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${rows.length} lembrete(s) enviado(s)` });
  };

  // ===== Event fees logic =====
  const filteredEventFees = useMemo(() => {
    const now = Date.now();
    const search = evSearch.trim().toLowerCase();
    return allEventFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (evEventFilter !== "all" && f.event_id !== evEventFilter) return false;
      if (evFilter === "paid" && !f.is_paid) return false;
      if (evFilter === "pending" && f.is_paid) return false;
      if (evFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (
        search &&
        !(f.student?.full_name ?? "").toLowerCase().includes(search) &&
        !(f.event?.title ?? "").toLowerCase().includes(search)
      )
        return false;
      return true;
    });
  }, [allEventFees, evFilter, globalAcademicYearId, evEventFilter, evSearch]);

  const evPage = useClientPagination(
    filteredEventFees,
    `ev|${evFilter}|${globalAcademicYearId ?? ""}|${evEventFilter}|${evSearch}`,
  );

  const eventFeeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allEventFees.forEach((f) => {
      const due = feeTotalDue(f);
      if (f.is_paid) paid += due;
      else {
        pending += due;
        if (new Date(f.due_date).getTime() < now) overdue += due;
      }
    });
    return { paid, pending, overdue };
  }, [allEventFees]);

  const latestPaymentByEventFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    eventPayments.forEach((p) => {
      if (!p.event_fee_id) return;
      if (!map.has(p.event_fee_id)) map.set(p.event_fee_id, p);
    });
    return map;
  }, [eventPayments]);

  const pendingEventValidations = useMemo(() => {
    return allEventFees
      .map((f) => ({ fee: f, payment: latestPaymentByEventFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: EventFeeRow; payment: PaymentListRow }>;
  }, [allEventFees, latestPaymentByEventFee]);

  const validateEventPayment = async (fee: EventFeeRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = feeTotalDue(fee);
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeEventFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const bulkValidateEventFeesList = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedEventFeeIds]
      .map((id) => allEventFees.find((f) => f.id === id))
      .filter((f): f is EventFeeRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione cobranças de eventos não pagas (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByEventFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeEventFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("event", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedEventFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  const sendEventReminder = async (fee: EventFeeRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingEvFeeId(fee.id);
    const title = `Lembrete — Evento (${fee.event?.title ?? "evento"})`;
    const description = `A cobrança do evento «${fee.event?.title ?? "evento"}» de ${fee.student?.full_name ?? "o aluno"} (${fmtAOA(Number(fee.amount_due))}) venceu em ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/eventos?tab=cobrancas",
    });
    if (!error) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id, title, description, link: `https://www.edukamba.com/eventos?tab=cobrancas` },
      });
    }
    setRemindingEvFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const sendEventBulkReminders = async () => {
    const targets = filteredEventFees.filter((f) => !f.is_paid && f.student?.parent_id);
    if (targets.length === 0) {
      toast({ title: "Sem destinatários", description: "Não há cobranças em dívida com encarregado associado." });
      return;
    }
    const rows = targets.map((f) => ({
      recipient_id: f.student!.parent_id!,
      school_id: schoolId!,
      title: `Lembrete — Evento (${f.event?.title ?? "evento"})`,
      description: `A cobrança do evento «${f.event?.title ?? "evento"}» de ${f.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(f.amount_due))} venceu em ${new Date(f.due_date).toLocaleDateString(dateLocaleTag)}. Por favor regularize o pagamento.`,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/eventos?tab=cobrancas",
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    if (!error) {
      targets.forEach((f, i) => {
        void supabase.functions.invoke("send-cobrar-email", {
          body: {
            student_id: f.student_id,
            title: rows[i].title,
            description: rows[i].description,
            link: "https://www.edukamba.com/eventos?tab=cobrancas",
          },
        });
      });
    }
    if (error) toast({ title: "Erro a enviar lembretes", description: error.message, variant: "destructive" });
    else toast({ title: `${rows.length} lembrete(s) enviado(s)` });
  };

  // ===== Enrollment fees helpers =====
  const filteredEnrollmentFees = useMemo(() => {
    const now = Date.now();
    const search = enSearch.trim().toLowerCase();
    return allEnrollmentFees.filter((f) => {
      if (globalAcademicYearId && f.academic_year_id !== globalAcademicYearId) return false;
      if (enTypeFilter !== "all" && f.fee_type !== enTypeFilter) return false;
      if (enFilter === "paid" && !f.is_paid) return false;
      if (enFilter === "pending" && f.is_paid) return false;
      if (enFilter === "overdue" && (f.is_paid || new Date(f.due_date).getTime() >= now)) return false;
      if (search && !(f.student?.full_name ?? "").toLowerCase().includes(search)) return false;
      return true;
    });
  }, [allEnrollmentFees, enFilter, globalAcademicYearId, enTypeFilter, enSearch]);

  const enPage = useClientPagination(
    filteredEnrollmentFees,
    `en|${enFilter}|${globalAcademicYearId ?? ""}|${enTypeFilter}|${enSearch}`,
  );

  const rulesPage = useClientPagination(rules, "rules");

  const enrollmentFeeStats = useMemo(() => {
    const now = Date.now();
    let paid = 0, pending = 0, overdue = 0;
    allEnrollmentFees.forEach((f) => {
      if (f.is_paid) paid += Number(f.amount_due);
      else {
        pending += Number(f.amount_due);
        if (new Date(f.due_date).getTime() < now) overdue += Number(f.amount_due);
      }
    });
    return { paid, pending, overdue };
  }, [allEnrollmentFees]);

  const latestPaymentByEnrollmentFee = useMemo(() => {
    const map = new Map<string, PaymentListRow>();
    enrollmentPayments.forEach((p) => {
      if (!p.enrollment_fee_id) return;
      if (!map.has(p.enrollment_fee_id)) map.set(p.enrollment_fee_id, p);
    });
    return map;
  }, [enrollmentPayments]);

  const pendingEnrollmentValidations = useMemo(() => {
    return allEnrollmentFees
      .map((f) => ({ fee: f, payment: latestPaymentByEnrollmentFee.get(f.id) }))
      .filter((x) => x.payment && x.payment.status === "pendente") as Array<{ fee: EnrollmentFeeRow; payment: PaymentListRow }>;
  }, [allEnrollmentFees, latestPaymentByEnrollmentFee]);

  const validateEnrollmentPayment = async (fee: EnrollmentFeeRow, payment: PaymentListRow) => {
    if (!schoolId || !canValidatePaymentProofs) return;
    const due = Number(fee.amount_due) || 0;
    const creditGate = await promptAndApplyCredit({
      studentId: fee.student_id,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: payment.id,
      reducePaymentAmount: true,
    });
    if (!creditGate.ok) return;
    setValidatingId(payment.id);
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    const errMsg = await finalizeEnrollmentFeeValidation(fee, payment, userId);
    setValidatingId(null);
    if (errMsg) {
      toast({ title: "Erro a validar", description: errMsg, variant: "destructive" });
      return;
    }
    toast({ title: "Pagamento validado", description: "O encarregado foi notificado." });
    const netPaid = Math.max(0, (Number(payment.amount_paid) || due) - creditGate.creditApplied);
    if (netPaid > 0.01) await emitFtAfterValidation([payment.id]);
    await fetchAll();
  };

  const bulkValidateEnrollmentFeesList = async () => {
    if (!canValidatePaymentProofs) return;
    const targets = [...bulkSelectedEnrollmentFeeIds]
      .map((id) => allEnrollmentFees.find((f) => f.id === id))
      .filter((f): f is EnrollmentFeeRow => !!f && !f.is_paid);
    if (!targets.length) {
      toast({
        title: "Nada a validar nas linhas seleccionadas",
        description: "Seleccione cobranças de matrícula não pagas (com ou sem comprovativo).",
        variant: "destructive",
      });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes.user?.id ?? null;
    setBulkValidating(true);
    let failed = 0;
    const emitIds: string[] = [];
    for (const fee of targets) {
      const pay = latestPaymentByEnrollmentFee.get(fee.id);
      if (pay && pay.status === "pendente") {
        const errMsg = await finalizeEnrollmentFeeValidation(fee, pay, userId);
        if (errMsg) failed++;
        else emitIds.push(pay.id);
      } else {
        const ins = await insertStaffValidatedCharge("enrollment", fee, userId);
        if (ins.error) failed++;
        else if (ins.paymentId) emitIds.push(ins.paymentId);
      }
    }
    setBulkValidating(false);
    setBulkSelectedEnrollmentFeeIds(new Set());
    if (failed)
      toast({
        title: "Validação em lote concluída com erros",
        description: `${targets.length - failed} concluída(s), ${failed} falha(s).`,
        variant: "destructive",
      });
    else toast({ title: "Pagamentos validados", description: `${targets.length} cobrança(s) concluída(s).` });
    await emitFtAfterValidation(emitIds);
    await fetchAll();
  };

  /** Propinas não pagas com o filtro actual (checkboxes na lista de propinas). */
  const filteredUnpaidFeesForBulk = useMemo(() => filteredFees.filter((f) => !f.is_paid), [filteredFees]);

  const selectedTuitionFeesEligibleForRemind = useMemo(() => {
    return [...bulkSelectedTuitionFeeIds]
      .map((id) => allFees.find((f) => f.id === id))
      .filter((f): f is FeeListRow => !!f && !f.is_paid && !!f.student?.parent_id);
  }, [bulkSelectedTuitionFeeIds, allFees]);

  const filteredUnpaidActivityFeesForBulk = useMemo(() => filteredActivityFees.filter((f) => !f.is_paid), [filteredActivityFees]);

  const filteredUnpaidTransportFeesForBulk = useMemo(() => filteredTransportFees.filter((f) => !f.is_paid), [filteredTransportFees]);

  const filteredUnpaidMealFeesForBulk = useMemo(() => filteredMealFees.filter((f) => !f.is_paid), [filteredMealFees]);

  const filteredUnpaidEventFeesForBulk = useMemo(() => filteredEventFees.filter((f) => !f.is_paid), [filteredEventFees]);

  const filteredUnpaidEnrollmentFeesForBulk = useMemo(() => filteredEnrollmentFees.filter((f) => !f.is_paid), [filteredEnrollmentFees]);

  /** Propinas seleccionadas e não pagas → elegíveis para validação em lote. */
  const selectedTuitionFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedTuitionFeeIds]
      .map((id) => allFees.find((f) => f.id === id))
      .filter((f): f is FeeListRow => !!f && !f.is_paid);
  }, [bulkSelectedTuitionFeeIds, allFees]);

  const selectedActivityFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedActivityFeeIds]
      .map((id) => allActivityFees.find((f) => f.id === id))
      .filter((f): f is ActivityFeeRow => !!f && !f.is_paid);
  }, [bulkSelectedActivityFeeIds, allActivityFees]);

  const selectedTransportFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedTransportFeeIds]
      .map((id) => allTransportFees.find((f) => f.id === id))
      .filter((f): f is TransportFeeRow => !!f && !f.is_paid);
  }, [bulkSelectedTransportFeeIds, allTransportFees]);

  const selectedMealFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedMealFeeIds]
      .map((id) => allMealFees.find((f) => f.id === id))
      .filter((f): f is MealFeeRow => !!f && !f.is_paid);
  }, [bulkSelectedMealFeeIds, allMealFees]);

  const selectedEventFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedEventFeeIds]
      .map((id) => allEventFees.find((f) => f.id === id))
      .filter((f): f is EventFeeRow => !!f && !f.is_paid);
  }, [bulkSelectedEventFeeIds, allEventFees]);

  const selectedEnrollmentFeesEligibleForBulkValidate = useMemo(() => {
    return [...bulkSelectedEnrollmentFeeIds]
      .map((id) => allEnrollmentFees.find((f) => f.id === id))
      .filter((f): f is EnrollmentFeeRow => !!f && !f.is_paid);
  }, [bulkSelectedEnrollmentFeeIds, allEnrollmentFees]);

  const sendEnrollmentReminder = async (fee: EnrollmentFeeRow) => {
    if (!schoolId) return;
    const parentId = fee.student?.parent_id;
    if (!parentId) {
      toast({ title: "Aluno sem encarregado", description: "Não é possível enviar lembrete.", variant: "destructive" });
      return;
    }
    setRemindingEnFeeId(fee.id);
    const label = fee.fee_type === "RENEWAL" ? "renovação de matrícula" : "matrícula";
    const title = `Lembrete — ${label}`;
    const description = `A ${label} de ${fee.student?.full_name ?? "o aluno"} no valor de ${fmtAOA(Number(fee.amount_due))} está por pagar (vencimento: ${new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}).`;
    const { error } = await supabase.from("notifications").insert({
      recipient_id: parentId,
      school_id: schoolId,
      title,
      description,
      category: "pagamento_lembrete",
      link: "https://www.edukamba.com/propinas",
    });
    if (!error) {
      void supabase.functions.invoke("send-cobrar-email", {
        body: { student_id: fee.student_id, title, description, link: `https://www.edukamba.com/propinas` },
      });
    }
    setRemindingEnFeeId(null);
    if (error) toast({ title: "Erro a enviar lembrete", description: error.message, variant: "destructive" });
    else toast({ title: "Lembrete enviado ao encarregado e ao aluno" });
  };

  const recordNeedsFile = isParent ? usarAnexoEncarregado : guardianPaymentMode === "proof_attachment";

  const downloadInvoicePdf = async (inv: { invoiceId: string; documentNumber: string }) => {
    setDownloadingInvoicePdfId(inv.invoiceId);
    try {
      await downloadFiscalInvoicePdfById(inv.invoiceId);
      toast({
        title: fiscalT("pdf_downloaded_title"),
        description: inv.documentNumber
          ? fiscalT("pdf_downloaded_desc", { document: inv.documentNumber })
          : fiscalT("pdf_downloaded_desc_generic"),
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: fiscalT("pdf_error_title"), description: msg, variant: "destructive" });
    } finally {
      setDownloadingInvoicePdfId(null);
    }
  };

  const openInvoicePdfInNewTabHandler = async (inv: { invoiceId: string; documentNumber: string; pdfUrl?: string | null }) => {
    setDownloadingInvoicePdfId(inv.invoiceId);
    try {
      if (isParent && shouldOpenInvoiceInAppView()) {
        setDetailsDialog(null);
        navigate(guardianInvoiceViewPath(inv.invoiceId, `${window.location.pathname}${window.location.search}`));
        return;
      }
      if (isParent) await openFiscalInvoiceForGuardian(inv.invoiceId);
      else await openFiscalInvoicePdfInNewTab(inv.invoiceId);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: fiscalT("pdf_error_title"), description: msg, variant: "destructive" });
    } finally {
      setDownloadingInvoicePdfId(null);
    }
  };

  const confirmCancelInvoice = async () => {
    if (!cancelInvoiceDialog) return;
    let reasonText: string;
    try {
      reasonText = resolveCancellationReasonText(cancelReasonCode, cancelReasonOther);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: fiscalT("cancel_error_title"), description: msg, variant: "destructive" });
      return;
    }
    setCancellingInvoiceId(cancelInvoiceDialog.invoiceId);
    const fx = await invokeCancelFiscalInvoice(cancelInvoiceDialog.invoiceId, reasonText);
    if (!fx.ok && fx.requireNcOrRe) {
      const re = await invokeEstornoRE(cancelInvoiceDialog.invoiceId, reasonText);
      setCancellingInvoiceId(null);
      if (!re.ok) {
        toast({
          title: fiscalT("cancel_error_title"),
          description: fx.message ?? re.message ?? fiscalT("cancel_error_generic"),
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Estorno RE emitido",
        description: re.document_number || "Documento comunicado à AGT — emitido RE em vez de anulação directa.",
      });
      setCancelInvoiceDialog(null);
      setCancelReasonOther("");
      setCancelReasonCode("data_error_nif");
      return;
    }
    setCancellingInvoiceId(null);
    if (!fx.ok) {
      toast({
        title: fiscalT("cancel_error_title"),
        description: fx.message ?? fiscalT("cancel_error_generic"),
        variant: "destructive",
      });
      return;
    }
    const cancelledInvoiceId = cancelInvoiceDialog.invoiceId;
    const payId = cancelInvoiceDialog.paymentId;
    const feeId = cancelInvoiceDialog.feeId;
    setInvoiceByPaymentId((prev) => {
      const next = { ...prev };
      let changed = false;
      if (payId && next[payId]) {
        next[payId] = { ...next[payId], invoiceStatus: "A" as const };
        changed = true;
      } else {
        for (const [id, inv] of Object.entries(next)) {
          if (inv.invoiceId === cancelledInvoiceId) {
            next[id] = { ...inv, invoiceStatus: "A" as const };
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
    setInvoiceByFeeId((prev) => {
      const next = { ...prev };
      let changed = false;
      if (feeId && next[feeId]) {
        next[feeId] = { ...next[feeId], invoiceStatus: "A" as const };
        changed = true;
      } else {
        for (const [id, inv] of Object.entries(next)) {
          if (inv.invoiceId === cancelledInvoiceId) {
            next[id] = { ...inv, invoiceStatus: "A" as const };
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
    setCancelInvoiceDialog(null);
    setCancelReasonOther("");
    setCancelReasonCode("data_error_nif");
    toast({
      title: fiscalT("cancel_success_title"),
      description: fiscalT("cancel_success_desc", {
        document: fx.documentNumber ?? cancelInvoiceDialog.documentNumber,
      }),
    });
  };

  const confirmEmitCreditNote = async () => {
    if (!creditNoteDialog) return;
    let reasonText: string;
    try {
      reasonText = resolveCreditNoteReasonText(creditNoteReasonCode, creditNoteReasonOther);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: fiscalT("credit_note_error_title"), description: msg, variant: "destructive" });
      return;
    }
    
    const partialAmount = creditNotePartialAmount.trim() 
      ? parseFloat(creditNotePartialAmount.replace(/\./g, "").replace(",", "."))
      : undefined;
    
    if (partialAmount !== undefined && (isNaN(partialAmount) || partialAmount <= 0 || partialAmount > creditNoteDialog.grossTotal)) {
      toast({ 
        title: fiscalT("credit_note_error_title"), 
        description: "Valor parcial inválido. Deve ser maior que zero e menor que o total da fatura.", 
        variant: "destructive" 
      });
      return;
    }

    setEmittingCreditNoteId(creditNoteDialog.invoiceId);
    const fx = await invokeCreditNote(creditNoteDialog.invoiceId, reasonText, partialAmount);
    setEmittingCreditNoteId(null);
    
    if (!fx.ok) {
      toast({
        title: fiscalT("credit_note_error_title"),
        description: fx.message ?? fiscalT("credit_note_error_generic"),
        variant: "destructive",
      });
      return;
    }
    
    setCreditNoteDialog(null);
    setCreditNoteReasonOther("");
    setCreditNoteReasonCode("data_error");
    setCreditNotePartialAmount("");
    
    toast({
      title: fiscalT("credit_note_success_title"),
      description: fiscalT("credit_note_success_desc", {
        document: fx.documentNumber ?? "NC",
        source: creditNoteDialog.documentNumber,
      }),
    });

    // Download automático do PDF da NC
    if (fx.creditNoteId) {
      try {
        await downloadCreditNotePdfById(fx.creditNoteId);
      } catch {
        // Não bloqueia — NC já foi emitida com sucesso
      }
    }
  };

  const handleEmitFtForFee = async (
    fee: FeeListRow | ActivityFeeRow | TransportFeeRow | MealFeeRow | EventFeeRow | EnrollmentFeeRow,
    kind: "fee" | "activity" | "transport" | "meal" | "event" | "enrollment",
    pay?: PaymentListRow,
  ) => {
    if (!schoolId) return;

    const already =
      invoiceByFeeId[fee.id] ||
      (pay?.id ? invoiceByPaymentId[pay.id] : undefined) ||
      (pay?.invoice_id
        ? { invoiceId: pay.invoice_id }
        : (fee as { invoice_id?: string | null }).invoice_id
          ? { invoiceId: (fee as { invoice_id?: string | null }).invoice_id as string }
          : undefined);
    if (already?.invoiceId) {
      toast({
        title: tuitionT("emit_invoice_already_title"),
        description: tuitionT("emit_invoice_already_desc"),
        variant: "destructive",
      });
      return;
    }

    const due = chargeDueForFee(kind, fee);
    const studentId =
      (fee as { student_id?: string }).student_id ?? fee.student?.id ?? null;
    const creditGate = await promptAndApplyCredit({
      studentId,
      chargeAmount: due,
      lateFeeAmount: lateFeeOf(fee),
      studentName: fee.student?.full_name,
      guardianId: fee.student?.parent_id,
      paymentId: pay?.id ?? null,
      reducePaymentAmount: !!pay?.id,
    });
    if (!creditGate.ok) return;
    const creditApplied = creditGate.creditApplied;
    const netDue = Math.max(0, Math.round((due - creditApplied) * 100) / 100);

    setEmittingFtFeeId(fee.id);
    try {
      let payId = pay?.id;
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id ?? null;

      if (!payId) {
        const ins = await insertStaffValidatedCharge(kind, fee, userId, {
          amountOverride: netDue,
          creditAlreadyApplied: creditApplied,
        });
        if (ins.error || !ins.paymentId) {
          toast({
            title: "Erro ao criar pagamento",
            description: ins.error || "Não foi possível criar o registo de liquidação.",
            variant: "destructive",
          });
          return;
        }
        payId = ins.paymentId;
      } else if (pay && pay.status !== "validado") {
        await supabase
          .from("payments")
          .update({
            status: "validado",
            validated_by: userId,
            validated_at: new Date().toISOString(),
          })
          .eq("id", pay.id);
      }

      if (!(netDue > 0.01)) {
        toast({
          title: "Liquidado com crédito",
          description: "A cobrança foi saldada com o crédito do aluno; não há valor a faturar.",
        });
        await fetchAll();
        return;
      }

      let invId: string | null = null;
      let docNum: string | null = null;

      // Travas FT/FR/RC: se já existir FT aberta, sugere RC e bloqueia FR/FT duplicada
      const suggestion = await suggestDocTypeForPayment({
        paymentId: payId,
        isImmediateSettlement: true,
      });
      if (suggestion.blocked) {
        throw new Error(suggestion.reason || suggestion.hint);
      }
      const emitDocType = suggestion.docType === "RC" ? "RC" : suggestion.docType === "FR" ? "FR" : "FT";

      // 1. Edge Function RSA-SHA1 + RPC atómica (assinatura AGT real)
      const signed = await invokeIssueFiscalDocumentForPayment(payId, { doc_type: emitDocType });
      if (signed.ok && signed.invoice_id) {
        invId = signed.invoice_id;
        docNum = signed.document_number ?? emitDocType;
      }

      // 2. Fallback: emissão directa no cliente (também assina RSA-SHA1).
      // Não usar validate_and_invoice_payment — gera hash falso e descrição "Propina" para matrículas.
      if (!invId) {
        if (emitDocType === "FR" || emitDocType === "FT") {
          const fallbackRes = await emitFiscalInvoiceDirect(payId);
          if (fallbackRes.ok && fallbackRes.invoice_id) {
            invId = fallbackRes.invoice_id;
            docNum = fallbackRes.document_number ?? emitDocType;
          } else {
            throw new Error(
              signed.error ||
                fallbackRes.message ||
                "Não foi possível emitir a fatura fiscal.",
            );
          }
        } else {
          throw new Error(signed.error || suggestion.hint || "Não foi possível emitir o documento fiscal.");
        }
      }

      if (invId && schoolId) {
        const { submitInvoiceToAgtFe } = await import("@/lib/fiscal/feSubmitGate");
        await submitInvoiceToAgtFe({ schoolId, invoiceId: invId, strict: false });
      }

      const invItem = {
        invoiceId: invId,
        documentNumber: docNum ?? "FT",
        invoiceStatus: "N" as const,
      };

      // Atualizar o estado local imediatamente para refletir na UI sem delay
      setInvoiceByPaymentId((prev) => ({ ...prev, [payId!]: invItem }));
      if (fee?.id) {
        setInvoiceByFeeId((prev) => ({ ...prev, [fee.id]: invItem }));
      }

      toast({
        title: "Fatura emitida com sucesso!",
        description: `${docNum} emitida e certificada pela AGT.`,
      });

      await fetchAll();
    } catch (err: unknown) {
      toast({
        title: "Erro ao emitir fatura",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setEmittingFtFeeId(null);
    }
  };

  /** Menu FT na lista quando a cobrança está paga e o pagamento validado. */
  const invoiceActionsForValidatedPayment = (
    feeMarkedPaid: boolean,
    pay?: PaymentListRow,
    fee?: FeeListRow | ActivityFeeRow | TransportFeeRow | MealFeeRow | EventFeeRow | EnrollmentFeeRow,
    kind: "fee" | "activity" | "transport" | "meal" | "event" | "enrollment" = "fee",
  ) => {
    const feeInvoiceId = (fee as { invoice_id?: string | null })?.invoice_id;
    // Prioridade: mapa por cobrança (1 FT : 1 cobrança) → pagamento dono → fallbacks
    const invFromFee = fee?.id ? invoiceByFeeId[fee.id] : undefined;
    const invFromPay = pay?.id ? invoiceByPaymentId[pay.id] : undefined;
    const feeInvoiceAlreadyUsedElsewhere =
      !!feeInvoiceId &&
      Object.entries(invoiceByFeeId).some(
        ([otherFeeId, item]) => otherFeeId !== fee?.id && item.invoiceId === feeInvoiceId,
      );
    const inv: InvoiceListItem | undefined =
      invFromFee ||
      (invFromPay && (!invFromFee || invFromFee.invoiceId === invFromPay.invoiceId) ? invFromPay : undefined) ||
      (feeInvoiceId && !feeInvoiceAlreadyUsedElsewhere
        ? {
            invoiceId: feeInvoiceId,
            documentNumber: "FT",
            invoiceStatus: "N" as const,
          }
        : undefined);

    const isEmitting = fee?.id ? emittingFtFeeId === fee.id : false;
    const studentCreditApplied = Math.max(
      Number(inv?.studentCreditApplied) || 0,
      parseStudentCreditFromNotes(pay?.notes),
      (pay?.id ? studentCreditByPaymentId[pay.id] : 0) || 0,
    );

    // Se a fatura já existe (emitida como FT a crédito ou FR pronto pagamento), exibir sempre o link clicável:
    if (inv?.invoiceId) {
      const busy = downloadingInvoicePdfId === inv.invoiceId;
      const isCancelled = inv.invoiceStatus === "A";
      const docLabel = inv.documentNumber || "FT";
      const hasNC =
        pay?.has_credit_note ||
        inv.creditStatus === "FULLY_CREDITED" ||
        inv.creditStatus === "PARTIALLY_CREDITED";
      const ncNumber = pay?.credit_note_number || inv.creditNoteNumber;
      const ncId = pay?.credit_note_id || inv.creditNoteId;
      const creditedAmt = Number(pay?.credited_amount ?? inv.creditedAmount ?? 0) || 0;
      const paidAmt = Number(pay?.amount_paid ?? 0) || 0;
      const isFullCredit =
        inv.creditStatus === "FULLY_CREDITED" ||
        (hasNC && creditedAmt > 0 && paidAmt > 0 && creditedAmt + 0.009 >= paidAmt);

      return (
        <div className="flex flex-col items-center justify-center gap-1">
          <div className="flex items-center justify-center gap-1.5">
            {isParent ? (
              <span className={`inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary py-0.5 px-1.5 ${
                isFullCredit ? "opacity-70" : ""
              }`}>
                {docLabel}
              </span>
            ) : (
            <button
              type="button"
              onClick={() => void openInvoicePdfInNewTabHandler(inv)}
              disabled={busy}
              className={`inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary hover:text-primary/80 transition-colors py-0.5 px-1.5 rounded hover:bg-primary/10 cursor-pointer ${
                isFullCredit ? "opacity-70" : ""
              }`}
              title="Clique para abrir a fatura noutro separador do browser"
            >
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin shrink-0" />
              ) : (
                <ExternalLink className="h-3 w-3 text-primary shrink-0" />
              )}
              <span>{docLabel}</span>
            </button>
            )}
            {isCancelled && (
              <Badge variant="outline" className="border-destructive text-destructive text-[10px] px-1 py-0">
                {fiscalT("badge_cancelled")}
              </Badge>
            )}
            {!isParent && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary"
                  disabled={busy || cancellingInvoiceId === inv.invoiceId}
                  title={docLabel}
                >
                  {busy || cancellingInvoiceId === inv.invoiceId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MoreVertical className="h-3.5 w-3.5" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  className="gap-2 cursor-pointer font-medium text-primary"
                  onClick={() => void openInvoicePdfInNewTabHandler(inv)}
                >
                  <ExternalLink className="h-4 w-4" />
                  Abrir fatura noutro separador
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2 cursor-pointer" onClick={() => void downloadInvoicePdf(inv)}>
                  <FileDown className="h-4 w-4" />
                  {fiscalT("action_download_pdf")}
                </DropdownMenuItem>
                {!isParent && canCancelInvoice && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="gap-2 text-amber-700 dark:text-amber-400 focus:text-amber-700 cursor-pointer"
                      disabled={isCancelled || isFullCredit}
                      onClick={() => {
                        if (isCancelled || isFullCredit) return;
                        const grossFromFee = fee
                          ? kind === "enrollment"
                            ? Number(fee.amount_due) || 0
                            : feeTotalDue(
                                fee as {
                                  amount_due: number;
                                  late_fee_amount?: number | null;
                                  interest_amount?: number | null;
                                },
                              )
                          : 0;
                        setCreditNoteModalTarget({
                          invoiceId: inv.invoiceId,
                          documentNumber: inv.documentNumber,
                          grossTotal: Number(pay?.amount_paid) || grossFromFee || 0,
                          alreadyCredited: creditedAmt || 0,
                        });
                      }}
                    >
                      <Receipt className="h-4 w-4" />
                      Emitir nota de crédito
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="gap-2 text-muted-foreground focus:text-destructive cursor-pointer"
                      disabled={isCancelled || isFullCredit}
                      onClick={() => {
                        if (isCancelled || isFullCredit) return;
                        setCancelReasonCode("data_error_nif");
                        setCancelReasonOther("");
                        setCancelInvoiceDialog({
                          invoiceId: inv.invoiceId,
                          documentNumber: inv.documentNumber,
                          paymentId: pay?.id,
                          feeId: fee?.id,
                        });
                      }}
                    >
                      <Ban className="h-4 w-4" />
                      Anulação formal (avançado)
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            )}
          </div>
          {studentCreditApplied > 0.01 && (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-300 bg-emerald-50 text-[10px] px-1.5 py-0 font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              title={tuitionT("student_credit_applied_title", {
                amount: fmtAOA(studentCreditApplied),
              })}
            >
              <Wallet className="h-2.5 w-2.5 shrink-0" />
              {tuitionT("student_credit_applied_badge", { amount: fmtAOA(studentCreditApplied) })}
            </Badge>
          )}
          {hasNC && (
            <CreditNoteBadge
              creditNoteId={ncId}
              creditNoteNumber={ncNumber}
              creditedAmount={creditedAmt}
              creditedAt={pay?.credited_at}
              creditReason={inv.creditReason}
              isFullCredit={isFullCredit}
            />
          )}
        </div>
      );
    }

    if (!feeMarkedPaid) return null;

    const creditOnlyBadge =
      studentCreditApplied > 0.01 ? (
        <Badge
          variant="outline"
          className="gap-1 border-emerald-300 bg-emerald-50 text-[10px] px-1.5 py-0 font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          title={tuitionT("student_credit_applied_title", {
            amount: fmtAOA(studentCreditApplied),
          })}
        >
          <Wallet className="h-2.5 w-2.5 shrink-0" />
          {tuitionT("student_credit_applied_badge", { amount: fmtAOA(studentCreditApplied) })}
        </Badge>
      ) : null;

    // Se está PAGO mas ainda não tem fatura emitida:
    if (!isParent && fee) {
      return (
        <div className="flex flex-col items-center justify-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-[11px] gap-1 px-2.5 border-primary/40 text-primary hover:bg-primary/10 hover:border-primary font-medium"
            disabled={isEmitting}
            onClick={() => void handleEmitFtForFee(fee, kind, pay)}
            title="Gerar e certificar fatura fiscal AGT (FT) para este pagamento"
          >
            {isEmitting ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                <span>A emitir…</span>
              </>
            ) : (
              <>
                <FileText className="h-3 w-3 shrink-0" />
                <span>{tuitionT("emit_invoice_button")}</span>
              </>
            )}
          </Button>
          {creditOnlyBadge}
        </div>
      );
    }

    return creditOnlyBadge;
  };

  const chargeStatusOf = (
    isPaid: boolean | null | undefined,
    pay: PaymentListRow | undefined,
    dueDate: string,
  ): { status: ChargeListStatus; label: string } => {
    const overdue = !isPaid && new Date(dueDate).getTime() < Date.now();
    const pendingValidation = !!pay && pay.status === "pendente";
    const rejected = !!pay && pay.status === "rejeitado";
    if (isPaid) return { status: "paid", label: tuitionT("status_paid") };
    if (pendingValidation) return { status: "pending_validation", label: tuitionT("status_pending_validation") };
    if (isParent && enrollmentChargesOnly) {
      return { status: "missing", label: tuitionT("status_missing_payment") };
    }
    if (rejected) return { status: "rejected", label: tuitionT("status_rejected") };
    if (overdue) return { status: "overdue", label: tuitionT("status_overdue") };
    return { status: "pending", label: tuitionT("status_pending") };
  };

  const chargeListLabels = {
    student: tuitionT("col_student"),
    due: tuitionT("col_due"),
    value: tuitionT("col_value"),
    status: tuitionT("col_status"),
    invoice: tuitionT("col_ft_abbr"),
    actions: tuitionT("col_action_right"),
    selectAllAria: tuitionT("select_all_unpaid_aria"),
  };

  if (parentLoading || (chargesEmbeddedOnly && role === "TEACHER" && homeroomStudentsLoading))
    return <PageLoadingSkeleton />;

  const embeddedChargesTab = enrollmentChargesOnly
    ? "enrollment-fees"
    : activityChargesOnly
      ? "activity-fees"
      : transportChargesOnly
        ? "transport-fees"
        : eventChargesOnly
          ? "event-fees"
          : mealChargesOnly
            ? "meal-fees"
            : null;

  const activeChargesTab = tuitionOnly
    ? tuitionTab
    : embeddedChargesTab
      ? embeddedChargesTab
      : allChargesMode
        ? allModeChargesTab
        : "fees";

  return (
    <>
      <div className="flex flex-col gap-6">
        {(!hidePageChrome || isParent) && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          {!hidePageChrome && (
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {tuitionOnly
                ? tuitionT("page_title")
                : allChargesMode
                  ? "Cobranças"
                  : embeddedVariantKey
                    ? embeddedT(`${embeddedVariantKey}_title`)
                    : "Pagamentos"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tuitionOnly
                ? isParent
                  ? usarAnexoEncarregado
                    ? tuitionT("subtitle_parent_attachment")
                    : tuitionT("subtitle_parent_in_person")
                  : tuitionT("subtitle_staff")
                : allChargesMode
                  ? "Todas as cobranças da escola num só sítio."
                  : embeddedVariantKey
                    ? isParent
                      ? embeddedT(`${embeddedVariantKey}_subtitle_parent`)
                      : embeddedT(`${embeddedVariantKey}_subtitle_staff`)
                    : ""}
            </p>
          </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
          {isParent && (
            <>
                {allChildIds.length > 0 && (
                  <Button variant="default" size="sm" className="gap-2" onClick={() => void openFamilyPayAll()}>
                    <Wallet className="h-4 w-4" /> Pagar todos os pendentes
                  </Button>
                )}
                <Button variant="outline" size="sm" className="gap-2" asChild>
                  <Link to="/propinas/historico">
                    <FileText className="h-4 w-4" />{" "}
                    {tuitionOnly ? tuitionT("history_invoices_link") : tPages("pagamentos.parent_history_invoices")}
                  </Link>
                </Button>
            </>
          )}
          {!hidePageChrome && tuitionOnly && showTuitionRules && !isParent && !native && tuitionTab === "rules" && (
            <Button onClick={openNewRule} className="gap-2 shrink-0">
              <Plus className="h-4 w-4" /> {tuitionT("new_rule")}
            </Button>
          )}
          </div>
        </div>
        )}

        <Tabs
          value={activeChargesTab}
          onValueChange={(v) => {
            if (tuitionOnly) setTuitionTab(v as "fees" | "rules");
            else if (allChargesMode) setAllModeChargesTab(v);
          }}
          className="w-full"
        >
          <TabsList
            className={
              hidePageChrome || (chargesEmbeddedOnly && !allChargesMode) ? "sr-only" : undefined
            }
          >
            {allChargesMode ? (
              <>
                <TabsTrigger value="fees">Propinas</TabsTrigger>
                <TabsTrigger value="enrollment-fees">Matrículas</TabsTrigger>
                <TabsTrigger value="activity-fees">Extracurriculares</TabsTrigger>
                <TabsTrigger value="transport-fees">Transporte</TabsTrigger>
                <TabsTrigger value="meal-fees">Refeições</TabsTrigger>
                <TabsTrigger value="event-fees">Eventos</TabsTrigger>
              </>
            ) : tuitionOnly ? (
              <>
                <TabsTrigger value="fees">{tuitionT("tab_fees")}</TabsTrigger>
                {showTuitionRules && !isParent && <TabsTrigger value="rules">{tuitionT("tab_rules")}</TabsTrigger>}
              </>
            ) : (
              <>
                {enrollmentChargesOnly ? <TabsTrigger value="enrollment-fees">{embeddedT("tab_charges_list")}</TabsTrigger> : null}
                {activityChargesOnly ? <TabsTrigger value="activity-fees">{embeddedT("tab_charges_list")}</TabsTrigger> : null}
                {transportChargesOnly ? <TabsTrigger value="transport-fees">{embeddedT("tab_charges_list")}</TabsTrigger> : null}
                {mealChargesOnly ? <TabsTrigger value="meal-fees">{embeddedT("tab_charges_list")}</TabsTrigger> : null}
                {eventChargesOnly ? <TabsTrigger value="event-fees">{embeddedT("tab_charges_list")}</TabsTrigger> : null}
              </>
            )}
          </TabsList>

          {showTuitionFees && (
          <>
          {/* FEES TAB */}
          <TabsContent value="fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(feeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(feeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(feeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">{tuitionT("pending_proofs_hint")}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || bulkRemindingTuition || pendingValidations.every((x) => !bulkSelectedTuitionFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateFees()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating || bulkRemindingTuition}
                              checked={pendingValidations.length > 0 && pendingValidations.every(({ fee }) => bulkSelectedTuitionFeeIds.has(fee.id))}
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedTuitionFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">{tuitionT("col_month")}</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || bulkRemindingTuition || validatingId === payment.id}
                                checked={bulkSelectedTuitionFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkTuitionFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.month_index ? monthNamesLong[fee.month_index - 1] : "—"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || bulkRemindingTuition || validatingId === payment.id}
                                  onClick={() => validatePayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || bulkRemindingTuition || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle>{tuitionT("fees_list_title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{tuitionT("fees_list_hint")}</p>
                </div>
                {!isParent && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canValidatePaymentProofs && filteredUnpaidFeesForBulk.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                        disabled={
                          bulkValidating ||
                          bulkRemindingTuition ||
                          selectedTuitionFeesEligibleForBulkValidate.length === 0
                        }
                        onClick={() => void bulkValidateFees()}
                      >
                        {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                      </Button>
                    )}
                    {filteredFees.some((f) => !f.is_paid) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-2"
                        disabled={
                          bulkRemindingTuition ||
                          bulkValidating ||
                          selectedTuitionFeesEligibleForRemind.length === 0
                        }
                        onClick={() => void sendBulkRemindersForSelectedTuitionFees()}
                      >
                        {bulkRemindingTuition ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-4 w-4" />}
                        {tuitionT("charge_selected")}
                      </Button>
                    )}
                    <Button
                      onClick={sendBulkReminders}
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      disabled={bulkRemindingTuition || bulkValidating}
                    >
                      <Bell className="h-4 w-4" /> {tuitionT("send_reminders_current_filter")}
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder={tuitionT("search_student_placeholder")} value={feeSearch} onChange={(e) => setFeeSearch(e.target.value)} />
                  </div>
                  <Select value={feeFilter} onValueChange={(v) => setFeeFilter(v as typeof feeFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={feeClassroomFilter} onValueChange={setFeeClassroomFilter} disabled={isParent}>
                    <SelectTrigger className="md:w-52"><SelectValue placeholder={tuitionT("class_placeholder")} /></SelectTrigger>
                    <SelectContent>
                      {!isParent && <SelectItem value="all">{tuitionT("all_classes")}</SelectItem>}
                      {(isParent
                        ? classrooms.filter((c) => parentClassroomIds.includes(c.id))
                        : classrooms
                      ).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredFees.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <p className="text-muted-foreground">
                      {tuitionOnly && !isParent
                        ? rules.length === 0
                          ? tuitionT("empty_fees_hint_no_rules")
                          : tuitionT("empty_fees_hint_has_rules")
                        : tuitionT("no_fees_to_show")}
                    </p>
                    {tuitionOnly && !isParent && showTuitionRules && rules.length === 0 && (
                      <Button size="sm" className="gap-2" onClick={() => setTuitionTab("rules")}>
                        <Plus className="h-4 w-4" /> {tuitionT("empty_fees_cta_create_rule")}
                      </Button>
                    )}
                  </div>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && filteredFees.some((x) => !x.is_paid)}
                    bulkAllChecked={
                      filteredUnpaidFeesForBulk.length > 0 &&
                      filteredUnpaidFeesForBulk.every((f) => bulkSelectedTuitionFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating || bulkRemindingTuition}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedTuitionFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={feesPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByFee.get(f.id);
                      const inv = invoiceByFeeId[f.id] || (pay?.id ? invoiceByPaymentId[pay.id] : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const month = f.month_index ? monthNamesLong[f.month_index - 1] : "";
                      const subtitle = [f.student?.classroom?.name, month].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForFee(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForFee(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || bulkRemindingTuition || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingFeeId === f.id || bulkRemindingTuition,
                          onClick: () => void sendReminder(f),
                        });
                      }
                      if (!isParent && !f.is_paid && Number(f.late_fee_amount) > 0) {
                        menuItems.push({
                          key: "rm-late",
                          label: embeddedT("remove_late_fee"),
                          icon: <Ban className="h-3.5 w-3.5" />,
                          onClick: () => void removeLateFeeFromCharge("fee", f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForFee(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("fee", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("fee", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || bulkRemindingTuition || validatingId === pay.id,
                          onClick: () => void validatePayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "fee");
                      return {
                        onOpen: isParent ? () => openDetailsForFee(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: feeTotalDue(f),
                        amountDueBase: Number(f.amount_due) || 0,
                        lateFeeAmount: Number(f.late_fee_amount) || 0,
                        interestAmount: Number(f.interest_amount) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedTuitionFeeIds.has(f.id),
                        checkboxDisabled:
                          bulkValidating || bulkRemindingTuition || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkTuitionFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={feesPage.pageFrom}
                        pageTo={feesPage.pageTo}
                        total={filteredFees.length}
                        currentPage={feesPage.page}
                        totalPages={feesPage.totalPages}
                        onPrev={feesPage.goPrev}
                        onNext={feesPage.goNext}
                        canPrev={feesPage.canPrev}
                        canNext={feesPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {showActivityFees && (
          <>
          {/* ACTIVITY FEES TAB (extracurriculares) */}
          <TabsContent value="activity-fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(activityFeeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(activityFeeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(activityFeeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingActivityValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingActivityValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">{embeddedT("activity_pending_proofs_hint")}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || pendingActivityValidations.every((x) => !bulkSelectedActivityFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateActivityFeesList()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating}
                              checked={
                                pendingActivityValidations.length > 0 &&
                                pendingActivityValidations.every(({ fee }) => bulkSelectedActivityFeeIds.has(fee.id))
                              }
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedActivityFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingActivityValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingActivityValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">{embeddedT("col_activity")}</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingActivityValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || validatingId === payment.id}
                                checked={bulkSelectedActivityFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkActivityFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.activity?.name ?? "—"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => validateActivityPayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle>{embeddedT("activity_list_title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{embeddedT("activity_list_hint")}</p>
                </div>
                {!isParent && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canValidatePaymentProofs && filteredUnpaidActivityFeesForBulk.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                        disabled={
                          bulkValidating ||
                          selectedActivityFeesEligibleForBulkValidate.length === 0
                        }
                        onClick={() => void bulkValidateActivityFeesList()}
                      >
                        {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                      </Button>
                    )}
                    <Button onClick={sendActivityBulkReminders} size="sm" variant="outline" className="gap-2">
                      <Bell className="h-4 w-4" /> {tuitionT("send_reminders_current_filter")}
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder={embeddedT("activity_search_placeholder")} value={actSearch} onChange={(e) => setActSearch(e.target.value)} />
                  </div>
                  <Select value={actFilter} onValueChange={(v) => setActFilter(v as typeof actFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={actActivityFilter} onValueChange={setActActivityFilter}>
                    <SelectTrigger className="md:w-52"><SelectValue placeholder={embeddedT("activity_filter_label")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{embeddedT("activity_filter_all")}</SelectItem>
                      {activitiesList.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredActivityFees.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{tuitionT("no_fees_to_show")}</p>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && canValidatePaymentProofs && filteredUnpaidActivityFeesForBulk.length > 0}
                    bulkAllChecked={
                      filteredUnpaidActivityFeesForBulk.length > 0 &&
                      filteredUnpaidActivityFeesForBulk.every((f) => bulkSelectedActivityFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedActivityFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidActivityFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidActivityFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={actPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByActivityFee.get(f.id);
                      const inv = invoiceByFeeId[f.id] || (pay?.id ? invoiceByPaymentId[pay.id] : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const month = f.month_index ? monthNamesLong[f.month_index - 1] : "";
                      const subtitle = [f.activity?.name, month].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForActivity(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForActivity(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingActFeeId === f.id,
                          onClick: () => void sendActivityReminder(f),
                        });
                      }
                      if (!isParent && !f.is_paid && Number(f.late_fee_amount) > 0) {
                        menuItems.push({
                          key: "rm-late",
                          label: embeddedT("remove_late_fee"),
                          icon: <Ban className="h-3.5 w-3.5" />,
                          onClick: () => void removeLateFeeFromCharge("activity", f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForActivity(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("activity", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("activity", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || validatingId === pay.id,
                          onClick: () => void validateActivityPayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "activity");
                      return {
                        onOpen: isParent ? () => openDetailsForActivity(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: feeTotalDue(f),
                        amountDueBase: Number(f.amount_due) || 0,
                        lateFeeAmount: Number(f.late_fee_amount) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedActivityFeeIds.has(f.id),
                        checkboxDisabled: bulkValidating || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkActivityFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={actPage.pageFrom}
                        pageTo={actPage.pageTo}
                        total={filteredActivityFees.length}
                        currentPage={actPage.page}
                        totalPages={actPage.totalPages}
                        onPrev={actPage.goPrev}
                        onNext={actPage.goNext}
                        canPrev={actPage.canPrev}
                        canNext={actPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {showTransportFees && (
          <>
          {/* TRANSPORT FEES TAB */}
          <TabsContent value="transport-fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(transportFeeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(transportFeeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(transportFeeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingTransportValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingTransportValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">{embeddedT("transport_pending_proofs_hint")}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || pendingTransportValidations.every((x) => !bulkSelectedTransportFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateTransportFeesList()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating}
                              checked={
                                pendingTransportValidations.length > 0 &&
                                pendingTransportValidations.every(({ fee }) => bulkSelectedTransportFeeIds.has(fee.id))
                              }
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedTransportFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingTransportValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingTransportValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">{embeddedT("col_route")}</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingTransportValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || validatingId === payment.id}
                                checked={bulkSelectedTransportFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkTransportFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.route?.name ?? "—"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => validateTransportPayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><Bus className="h-4 w-4" /> {embeddedT("transport_list_title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{embeddedT("transport_list_hint")}</p>
                </div>
                {!isParent && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canValidatePaymentProofs && filteredUnpaidTransportFeesForBulk.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                        disabled={
                          bulkValidating ||
                          selectedTransportFeesEligibleForBulkValidate.length === 0
                        }
                        onClick={() => void bulkValidateTransportFeesList()}
                      >
                        {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                      </Button>
                    )}
                    <Button onClick={sendTransportBulkReminders} size="sm" variant="outline" className="gap-2">
                      <Bell className="h-4 w-4" /> {tuitionT("send_reminders_current_filter")}
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder={embeddedT("transport_search_placeholder")} value={trSearch} onChange={(e) => setTrSearch(e.target.value)} />
                  </div>
                  <Select value={trFilter} onValueChange={(v) => setTrFilter(v as typeof trFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={trRouteFilter} onValueChange={setTrRouteFilter}>
                    <SelectTrigger className="md:w-52"><SelectValue placeholder={embeddedT("route_filter_label")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{embeddedT("route_filter_all")}</SelectItem>
                      {routesList.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredTransportFees.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{tuitionT("no_fees_to_show")}</p>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && canValidatePaymentProofs && filteredUnpaidTransportFeesForBulk.length > 0}
                    bulkAllChecked={
                      filteredUnpaidTransportFeesForBulk.length > 0 &&
                      filteredUnpaidTransportFeesForBulk.every((f) => bulkSelectedTransportFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedTransportFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidTransportFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidTransportFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={trPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByTransportFee.get(f.id);
                      const inv = invoiceByFeeId[f.id] || (pay?.id ? invoiceByPaymentId[pay.id] : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const month = f.month_index ? monthNamesLong[f.month_index - 1] : "";
                      const subtitle = [f.route?.name, month].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForTransport(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForTransport(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingTrFeeId === f.id,
                          onClick: () => void sendTransportReminder(f),
                        });
                      }
                      if (!isParent && !f.is_paid && Number(f.late_fee_amount) > 0) {
                        menuItems.push({
                          key: "rm-late",
                          label: embeddedT("remove_late_fee"),
                          icon: <Ban className="h-3.5 w-3.5" />,
                          onClick: () => void removeLateFeeFromCharge("transport", f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForTransport(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("transport", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("transport", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || validatingId === pay.id,
                          onClick: () => void validateTransportPayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "transport");
                      return {
                        onOpen: isParent ? () => openDetailsForTransport(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: feeTotalDue(f),
                        amountDueBase: Number(f.amount_due) || 0,
                        lateFeeAmount: Number(f.late_fee_amount) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedTransportFeeIds.has(f.id),
                        checkboxDisabled: bulkValidating || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkTransportFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={trPage.pageFrom}
                        pageTo={trPage.pageTo}
                        total={filteredTransportFees.length}
                        currentPage={trPage.page}
                        totalPages={trPage.totalPages}
                        onPrev={trPage.goPrev}
                        onNext={trPage.goNext}
                        canPrev={trPage.canPrev}
                        canNext={trPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {showMealFees && (
          <>
          {/* MEAL FEES TAB */}
          <TabsContent value="meal-fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(mealFeeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(mealFeeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(mealFeeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingMealValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingMealValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">{embeddedT("meal_pending_proofs_hint")}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || pendingMealValidations.every((x) => !bulkSelectedMealFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateMealFeesList()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating}
                              checked={
                                pendingMealValidations.length > 0 &&
                                pendingMealValidations.every(({ fee }) => bulkSelectedMealFeeIds.has(fee.id))
                              }
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedMealFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingMealValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingMealValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">{embeddedT("col_plan")}</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingMealValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || validatingId === payment.id}
                                checked={bulkSelectedMealFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkMealFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.meal_program?.name ?? "—"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => validateMealPayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><Utensils className="h-4 w-4" /> {embeddedT("meal_list_title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{embeddedT("meal_list_hint")}</p>
                </div>
                {!isParent && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canValidatePaymentProofs && filteredUnpaidMealFeesForBulk.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                        disabled={
                          bulkValidating ||
                          selectedMealFeesEligibleForBulkValidate.length === 0
                        }
                        onClick={() => void bulkValidateMealFeesList()}
                      >
                        {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                      </Button>
                    )}
                    <Button onClick={sendMealBulkReminders} size="sm" variant="outline" className="gap-2">
                      <Bell className="h-4 w-4" /> {tuitionT("send_reminders_current_filter")}
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder={embeddedT("meal_search_placeholder")} value={meSearch} onChange={(e) => setMeSearch(e.target.value)} />
                  </div>
                  <Select value={meFilter} onValueChange={(v) => setMeFilter(v as typeof meFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={meProgramFilter} onValueChange={setMeProgramFilter}>
                    <SelectTrigger className="md:w-52"><SelectValue placeholder={embeddedT("meal_filter_label")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{embeddedT("meal_filter_all")}</SelectItem>
                      {mealProgramsList.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredMealFees.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{tuitionT("no_fees_to_show")}</p>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && canValidatePaymentProofs && filteredUnpaidMealFeesForBulk.length > 0}
                    bulkAllChecked={
                      filteredUnpaidMealFeesForBulk.length > 0 &&
                      filteredUnpaidMealFeesForBulk.every((f) => bulkSelectedMealFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedMealFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidMealFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidMealFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={mealPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByMealFee.get(f.id);
                      const inv = invoiceByFeeId[f.id] || (pay?.id ? invoiceByPaymentId[pay.id] : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const month = f.month_index ? monthNamesLong[f.month_index - 1] : "";
                      const subtitle = [f.meal_program?.name, month].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForMeal(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForMeal(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingMeFeeId === f.id,
                          onClick: () => void sendMealReminder(f),
                        });
                      }
                      if (!isParent && !f.is_paid && Number(f.late_fee_amount) > 0) {
                        menuItems.push({
                          key: "rm-late",
                          label: embeddedT("remove_late_fee"),
                          icon: <Ban className="h-3.5 w-3.5" />,
                          onClick: () => void removeLateFeeFromCharge("meal", f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForMeal(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("meal", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("meal", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || validatingId === pay.id,
                          onClick: () => void validateMealPayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "meal");
                      return {
                        onOpen: isParent ? () => openDetailsForMeal(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: feeTotalDue(f),
                        amountDueBase: Number(f.amount_due) || 0,
                        lateFeeAmount: Number(f.late_fee_amount) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedMealFeeIds.has(f.id),
                        checkboxDisabled: bulkValidating || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkMealFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={mealPage.pageFrom}
                        pageTo={mealPage.pageTo}
                        total={filteredMealFees.length}
                        currentPage={mealPage.page}
                        totalPages={mealPage.totalPages}
                        onPrev={mealPage.goPrev}
                        onNext={mealPage.goNext}
                        canPrev={mealPage.canPrev}
                        canNext={mealPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {showEventFees && (
          <>
          {/* EVENT FEES TAB */}
          <TabsContent value="event-fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(eventFeeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(eventFeeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(eventFeeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingEventValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingEventValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">Pagamentos relacionados com cobranças de eventos escolares.</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || pendingEventValidations.every((x) => !bulkSelectedEventFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateEventFeesList()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating}
                              checked={
                                pendingEventValidations.length > 0 &&
                                pendingEventValidations.every(({ fee }) => bulkSelectedEventFeeIds.has(fee.id))
                              }
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedEventFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingEventValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingEventValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">Evento</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingEventValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || validatingId === payment.id}
                                checked={bulkSelectedEventFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkEventFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.event?.title ?? "—"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => validateEventPayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><CalendarDays className="h-4 w-4" /> Cobranças de eventos</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">Cobranças geradas pelas regras de cada evento; pode enviar lembretes e validar pagamentos.</p>
                </div>
                {!isParent && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canValidatePaymentProofs && filteredUnpaidEventFeesForBulk.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                        disabled={
                          bulkValidating ||
                          selectedEventFeesEligibleForBulkValidate.length === 0
                        }
                        onClick={() => void bulkValidateEventFeesList()}
                      >
                        {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                      </Button>
                    )}
                    <Button onClick={sendEventBulkReminders} size="sm" variant="outline" className="gap-2">
                      <Bell className="h-4 w-4" /> {tuitionT("send_reminders_current_filter")}
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder="Pesquisar aluno ou evento..." value={evSearch} onChange={(e) => setEvSearch(e.target.value)} />
                  </div>
                  <Select value={evFilter} onValueChange={(v) => setEvFilter(v as typeof evFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={evEventFilter} onValueChange={setEvEventFilter}>
                    <SelectTrigger className="md:w-52"><SelectValue placeholder="Evento" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os eventos</SelectItem>
                      {eventsList.map((e) => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredEventFees.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{tuitionT("no_fees_to_show")}</p>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && canValidatePaymentProofs && filteredUnpaidEventFeesForBulk.length > 0}
                    bulkAllChecked={
                      filteredUnpaidEventFeesForBulk.length > 0 &&
                      filteredUnpaidEventFeesForBulk.every((f) => bulkSelectedEventFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedEventFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidEventFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidEventFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={evPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByEventFee.get(f.id);
                      const inv = invoiceByFeeId[f.id] || (pay?.id ? invoiceByPaymentId[pay.id] : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const month = f.month_index ? monthNamesLong[f.month_index - 1] : "";
                      const subtitle = [f.event?.title, month].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForEvent(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForEvent(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingEvFeeId === f.id,
                          onClick: () => void sendEventReminder(f),
                        });
                      }
                      if (!isParent && !f.is_paid && Number(f.late_fee_amount) > 0) {
                        menuItems.push({
                          key: "rm-late",
                          label: embeddedT("remove_late_fee"),
                          icon: <Ban className="h-3.5 w-3.5" />,
                          onClick: () => void removeLateFeeFromCharge("event", f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForEvent(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("event", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("event", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || validatingId === pay.id,
                          onClick: () => void validateEventPayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "event");
                      return {
                        onOpen: isParent ? () => openDetailsForEvent(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: feeTotalDue(f),
                        amountDueBase: Number(f.amount_due) || 0,
                        lateFeeAmount: Number(f.late_fee_amount) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedEventFeeIds.has(f.id),
                        checkboxDisabled: bulkValidating || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkEventFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={evPage.pageFrom}
                        pageTo={evPage.pageTo}
                        total={filteredEventFees.length}
                        currentPage={evPage.page}
                        totalPages={evPage.totalPages}
                        onPrev={evPage.goPrev}
                        onNext={evPage.goNext}
                        canPrev={evPage.canPrev}
                        canNext={evPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {showEnrollmentFees && (
          <>
          {/* ENROLLMENT FEES TAB */}
          <TabsContent value="enrollment-fees" className="space-y-4">
            {!isParent && showPageKpiCards() && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_total_received")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-green-foreground">{fmtAOA(enrollmentFeeStats.paid)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_outstanding")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-pastel-yellow-foreground">{fmtAOA(enrollmentFeeStats.pending)}</p></CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{tuitionT("kpi_overdue_amount")}</CardTitle></CardHeader>
                <CardContent><p className="text-2xl font-bold text-destructive">{fmtAOA(enrollmentFeeStats.overdue)}</p></CardContent>
              </Card>
            </div>
            )}

            {!isParent && canValidatePaymentProofs && pendingEnrollmentValidations.length > 0 && (
              <Card className="border-pastel-blue/60">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileText className="h-4 w-4" /> {tuitionT("pending_proofs_title")}
                        <Badge variant="secondary">{pendingEnrollmentValidations.length}</Badge>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">Envios pelos encarregados relativos à matrícula ou renovação.</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                      disabled={bulkValidating || pendingEnrollmentValidations.every((x) => !bulkSelectedEnrollmentFeeIds.has(x.fee.id))}
                      onClick={() => void bulkValidateEnrollmentFeesList()}
                    >
                      {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {tuitionT("bulk_validate_selected")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2 w-10 align-middle">
                            <Checkbox
                              disabled={bulkValidating}
                              checked={
                                pendingEnrollmentValidations.length > 0 &&
                                pendingEnrollmentValidations.every(({ fee }) => bulkSelectedEnrollmentFeeIds.has(fee.id))
                              }
                              onCheckedChange={(v) => {
                                const checked = v === true;
                                setBulkSelectedEnrollmentFeeIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) pendingEnrollmentValidations.forEach(({ fee }) => next.add(fee.id));
                                  else pendingEnrollmentValidations.forEach(({ fee }) => next.delete(fee.id));
                                  return next;
                                });
                              }}
                              aria-label={tuitionT("select_all_aria")}
                            />
                          </th>
                          <th className="py-2 px-2">{tuitionT("col_student")}</th>
                          <th className="py-2 px-2">Tipo</th>
                          <th className="py-2 px-2">{tuitionT("col_amount_paid")}</th>
                          <th className="py-2 px-2">{tuitionT("col_method")}</th>
                          <th className="py-2 px-2">{tuitionT("col_submitted")}</th>
                          <th className="py-2 px-2 text-right">{tuitionT("col_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingEnrollmentValidations.map(({ fee, payment }) => (
                          <tr key={payment.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 align-middle">
                              <Checkbox
                                disabled={bulkValidating || validatingId === payment.id}
                                checked={bulkSelectedEnrollmentFeeIds.has(fee.id)}
                                onCheckedChange={(v) => setBulkEnrollmentFeeChecked(fee.id, v === true)}
                              />
                            </td>
                            <td className="py-2 px-2 font-medium">{fee.student?.full_name ?? "—"}</td>
                            <td className="py-2 px-2">{fee.fee_type === "RENEWAL" ? "Renovação" : "Matrícula"}</td>
                            <td className="py-2 px-2 font-semibold">{fmtAOA(Number(payment.amount_paid))}</td>
                            <td className="py-2 px-2 capitalize text-muted-foreground">{payment.method ?? "—"}</td>
                            <td className="py-2 px-2 text-muted-foreground">{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</td>
                            <td className="py-2 px-2">
                              <div className="flex flex-wrap justify-end gap-2">
                                {payment.proof_url && (
                                  <Button size="sm" variant="outline" className="gap-1" onClick={() => viewProof(payment.proof_url!)}>
                                    <Eye className="h-3.5 w-3.5" /> {tuitionT("view")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  className="gap-1 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => validateEnrollmentPayment(fee, payment)}
                                >
                                  {validatingId === payment.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                  {tuitionT("validate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-destructive"
                                  disabled={bulkValidating || validatingId === payment.id}
                                  onClick={() => { setRejectDialog(payment); setRejectReason(""); }}
                                >
                                  <XCircle className="h-3.5 w-3.5" /> {tuitionT("reject")}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><GraduationCap className="h-4 w-4" /> Custos de matrícula e renovação</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">Custos únicos cobrados ao matricular um aluno ou ao renovar a matrícula num novo ano letivo.</p>
                </div>
                {!isParent && canValidatePaymentProofs && filteredUnpaidEnrollmentFeesForBulk.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-2 bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80 shrink-0"
                    disabled={
                      bulkValidating ||
                      selectedEnrollmentFeesEligibleForBulkValidate.length === 0
                    }
                    onClick={() => void bulkValidateEnrollmentFeesList()}
                  >
                    {bulkValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {tuitionT("bulk_validate_selected")}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-9" placeholder="Pesquisar aluno..." value={enSearch} onChange={(e) => setEnSearch(e.target.value)} />
                  </div>
                  <Select value={enFilter} onValueChange={(v) => setEnFilter(v as typeof enFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tuitionT("filter_all")}</SelectItem>
                      <SelectItem value="pending">{tuitionT("filter_unpaid")}</SelectItem>
                      <SelectItem value="overdue">{tuitionT("filter_overdue")}</SelectItem>
                      <SelectItem value="paid">{tuitionT("filter_paid")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={enTypeFilter} onValueChange={(v) => setEnTypeFilter(v as typeof enTypeFilter)}>
                    <SelectTrigger className="md:w-44"><SelectValue placeholder="Tipo" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os tipos</SelectItem>
                      <SelectItem value="NEW">Matrícula nova</SelectItem>
                      <SelectItem value="RENEWAL">Renovação</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : filteredEnrollmentFees.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">Sem custos de matrícula a apresentar.</p>
                ) : (
                  <ChargesList
                    labels={chargeListLabels}
                    hideActionsMenu={isParent}
                    showBulkColumn={!isParent && canValidatePaymentProofs && filteredUnpaidEnrollmentFeesForBulk.length > 0}
                    bulkAllChecked={
                      filteredUnpaidEnrollmentFeesForBulk.length > 0 &&
                      filteredUnpaidEnrollmentFeesForBulk.every((f) => bulkSelectedEnrollmentFeeIds.has(f.id))
                    }
                    bulkDisabled={bulkValidating}
                    onBulkToggleAll={(checked) => {
                      setBulkSelectedEnrollmentFeeIds((prev) => {
                        const next = new Set(prev);
                        if (checked) filteredUnpaidEnrollmentFeesForBulk.forEach((f) => next.add(f.id));
                        else filteredUnpaidEnrollmentFeesForBulk.forEach((f) => next.delete(f.id));
                        return next;
                      });
                    }}
                    rows={enPage.paged.map((f): ChargeListRow => {
                      const pay = latestPaymentByEnrollmentFee.get(f.id);
                      const inv =
                        invoiceByFeeId[f.id] ||
                        (pay?.id ? invoiceByPaymentId[pay.id] : undefined) ||
                        (f.invoice_id ? { invoiceId: f.invoice_id, documentNumber: "FT", invoiceStatus: "N" as const } : undefined);
                      const pendingValidation = !!pay && pay.status === "pendente";
                      const { status, label: statusLabel } = chargeStatusOf(f.is_paid, pay, f.due_date);
                      const subtitle = [f.fee_type === "RENEWAL" ? "Renovação" : "Matrícula", f.academic_year?.label].filter(Boolean).join(" · ");
                      const menuItems: ChargeListMenuItem[] = [
                        {
                          key: "details",
                          label: embeddedT("view_details"),
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => openDetailsForEnrollment(f, pay ?? null),
                        },
                      ];
                      if (!isParent) {
                        menuItems.push({
                          key: "status",
                          label: embeddedT("change_status"),
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => openStatusChangeForEnrollment(f, pay ?? null),
                        });
                      }
                      if (pendingValidation && pay) {
                        if (pay.proof_url) {
                          menuItems.push({
                            key: "proof",
                            label: isParent ? tuitionT("view_proof") : tuitionT("view"),
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => viewProof(pay.proof_url!),
                          });
                        }
                        if (!isParent && canValidatePaymentProofs) {
                          menuItems.push({
                            key: "reject",
                            label: tuitionT("reject"),
                            icon: <XCircle className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: bulkValidating || validatingId === pay.id,
                            onClick: () => {
                              setRejectDialog(pay);
                              setRejectReason("");
                            },
                          });
                        }
                      }
                      if (!isParent && !f.is_paid && !pendingValidation) {
                        menuItems.push({
                          key: "remind",
                          label: tuitionT("charge_single"),
                          icon: <Bell className="h-3.5 w-3.5" />,
                          disabled: remindingEnFeeId === f.id,
                          onClick: () => void sendEnrollmentReminder(f),
                        });
                      }
                      if (!f.is_paid && !pendingValidation && (!isParent || usarAnexoEncarregado)) {
                        menuItems.push({
                          key: "record",
                          label: isParent ? tuitionT("attach_proof") : tuitionT("record_payment"),
                          icon: <Upload className="h-3.5 w-3.5" />,
                          onClick: () => void openRecordForEnrollment(f),
                        });
                      }
                      if (!isParent && !f.is_paid) {
                        menuItems.push(
                          {
                            key: "edit",
                            label: embeddedT("edit_charge"),
                            icon: <Wallet className="h-3.5 w-3.5" />,
                            onClick: () => openEditCharge("enrollment", f),
                          },
                          {
                            key: "delete",
                            label: embeddedT("delete_charge"),
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            separatorBefore: true,
                            onClick: () => openDeleteCharge("enrollment", f),
                          },
                        );
                      }
                      let primaryAction: ChargeListRow["primaryAction"] = null;
                      if (pendingValidation && pay && !isParent && canValidatePaymentProofs) {
                        primaryAction = {
                          label: tuitionT("validate"),
                          kind: "validate",
                          loading: validatingId === pay.id,
                          disabled: bulkValidating || validatingId === pay.id,
                          onClick: () => void validateEnrollmentPayment(f, pay),
                        };
                      } else if (pendingValidation && pay && isParent && pay.proof_url) {
                        primaryAction = {
                          label: tuitionT("view_proof"),
                          kind: "eye",
                          onClick: () => viewProof(pay.proof_url!),
                        };
                      }
                      const invoiceSlot = invoiceActionsForValidatedPayment(!!f.is_paid, pay, f, "enrollment");
                      return {
                        onOpen: isParent ? () => openDetailsForEnrollment(f, pay ?? null) : undefined,
                        id: f.id,
                        studentName: f.student?.full_name ?? "—",
                        subtitle,
                        dueDateLabel: new Date(f.due_date).toLocaleDateString(dateLocaleTag),
                        amount: Number(f.amount_due),
                        amountDueBase: Number(f.amount_due) || 0,
                        status,
                        statusLabel,
                        showCheckbox: !f.is_paid,
                        checkboxChecked: bulkSelectedEnrollmentFeeIds.has(f.id),
                        checkboxDisabled: bulkValidating || (!!pay && validatingId === pay.id),
                        onCheckboxChange: (checked) => setBulkEnrollmentFeeChecked(f.id, checked),
                        hasCreditNote:
                          pay?.has_credit_note ||
                          inv?.creditStatus === "FULLY_CREDITED" ||
                          inv?.creditStatus === "PARTIALLY_CREDITED",
                        creditNoteNumber: pay?.credit_note_number || inv?.creditNoteNumber,
                        creditedAmount: pay?.credited_amount || inv?.creditedAmount,
                        creditStatus: inv?.creditStatus,
                        primaryAction,
                        invoiceSlot,
                        menuItems,
                      };
                    })}
                    footer={
                      <ListPaginationFooter
                        pageFrom={enPage.pageFrom}
                        pageTo={enPage.pageTo}
                        total={filteredEnrollmentFees.length}
                        currentPage={enPage.page}
                        totalPages={enPage.totalPages}
                        onPrev={enPage.goPrev}
                        onNext={enPage.goNext}
                        canPrev={enPage.canPrev}
                        canNext={enPage.canNext}
                      />
                    }
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
          </>
          )}

          {/* RULES TAB */}
          {showTuitionRules && !isParent && (
          <TabsContent value="rules" className="space-y-4">
            <Card className="border-border/80 shadow-card">
              <CardHeader>
                <div className="space-y-1">
                  <CardTitle>{tuitionT("rules_title")}</CardTitle>
                  <p className="text-sm text-muted-foreground max-w-xl">
                    {tuitionT("rules_intro")}
                  </p>
                </div>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : rules.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <p className="text-muted-foreground">{tuitionT("no_rules")}</p>
                    <Button size="sm" className="gap-2" onClick={openNewRule}>
                      <Plus className="h-4 w-4" /> {tuitionT("new_rule")}
                    </Button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border bg-muted/20">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-card text-left text-muted-foreground">
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_target")}</th>
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_recurrence")}</th>
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_value")}</th>
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_due")}</th>
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_period")}</th>
                          <th className="py-3 px-3 font-medium">{tuitionT("tbl_all_at_once")}</th>
                          <th className="py-3 px-3 text-right font-medium">{tuitionT("tbl_actions_right")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rulesPage.paged.map((r) => (
                          <tr key={r.id} className="border-b border-border/60 bg-card hover:bg-muted/40">
                            <td className="py-2.5 px-3 font-medium">{formatFeeRuleTarget(r, tuitionT)}</td>
                            <td className="py-2.5 px-3">{formatRecurrenceLabel(r.recurrence, recurrenceLabels)}</td>
                            <td className="py-2.5 px-3">{fmtAOA(Number(r.monthly_amount))}</td>
                            <td className="py-2.5 px-3 whitespace-nowrap">{tuitionT("due_day_short", { day: r.due_day })}</td>
                            <td className="py-2.5 px-3 text-muted-foreground">
                              {(() => {
                                const keys = billingMonthKeysFromRule(
                                  r,
                                  years.find((y) => y.id === r.academic_year_id),
                                );
                                return formatBillingPeriodRange(
                                  keys.start,
                                  keys.end,
                                  monthNamesLong,
                                  dateLocaleTag,
                                );
                              })()}
                              <span className="text-xs"> · {tuitionT("period_count", { count: r.months_count })}</span>
                            </td>
                            <td className="py-2.5 px-3">
                              {r.generate_all_upfront ? (
                                <Badge className="bg-pastel-blue text-pastel-blue-foreground">{tuitionT("yes")}</Badge>
                              ) : (
                                <Badge variant="secondary">{tuitionT("no")}</Badge>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Button size="icon" variant="ghost" onClick={() => openRuleDetail(r)} aria-label={tuitionT("aria_details")}><Eye className="h-4 w-4" /></Button>
                              <Button size="icon" variant="ghost" onClick={() => openEditRule(r)} aria-label={tuitionT("aria_edit")}><Pencil className="h-4 w-4" /></Button>
                              <Button size="icon" variant="ghost" onClick={() => setDeleteRule(r.id)} aria-label={tuitionT("aria_delete")}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <ListPaginationFooter
                      pageFrom={rulesPage.pageFrom} pageTo={rulesPage.pageTo} total={rules.length}
                      currentPage={rulesPage.page} totalPages={rulesPage.totalPages}
                      onPrev={rulesPage.goPrev} onNext={rulesPage.goNext} canPrev={rulesPage.canPrev} canNext={rulesPage.canNext}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
          )}
        </Tabs>
      </div>

      {showTuitionRules && (
      <>
      {/* RULE DIALOG */}
      <Dialog
        open={ruleDialog}
        onOpenChange={(open) => {
          setRuleDialog(open);
          if (!open) {
            setRuleWizardStep(1);
            setShowTuitionExceptStudents(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingRule ? tuitionT("rule_dialog_edit_title") : tuitionT("rule_dialog_new_title")}</DialogTitle>
            <DialogDescription>{tuitionT("rule_dialog_desc")}</DialogDescription>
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
                      if (!validateTuitionRuleWizardStep(s as 1 | 2 | 3)) return;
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
                  {step}. {tuitionT(`wizard_step_${step}`)}
                </span>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{tuitionT(`wizard_step_${ruleWizardStep}_hint`)}</p>

          <div className="grid gap-4 py-1">
            {ruleWizardStep === 1 ? (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["grade_level", "target_grade_level", "target_hint_grade"],
                      ["classrooms", "target_classrooms", "target_hint_classrooms"],
                      ["students", "target_students", "target_hint_students"],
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
                          : "border-border bg-card hover:bg-muted/50",
                      )}
                    >
                      <span className="block text-sm font-semibold">{tuitionT(titleKey)}</span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                        {tuitionT(hintKey)}
                      </span>
                    </button>
                  ))}
                </div>

                {ruleForm.target_scope === "grade_level" && (
                  <div className="grid gap-2">
                    <Label>{tuitionT("grade_level_label")}</Label>
                    <Select
                      value={ruleForm.grade_level}
                      onValueChange={(v) => setRuleForm((f) => ({ ...f, grade_level: v }))}
                    >
                      <SelectTrigger className="bg-card">
                        <SelectValue placeholder={tuitionT("select_level_placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {GRADE_LEVELS.map((g) => (
                          <SelectItem key={g} value={g}>
                            {g}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {ruleForm.target_scope === "classrooms" && (
                  <div className="grid gap-2">
                    <Label>{activeYearId ? tuitionT("classrooms_active_year") : tuitionT("target_classrooms")}</Label>
                    <ScrollArea className="h-44 rounded-md border border-border bg-card px-2 py-2">
                      {classroomsForRulePicker.length === 0 ? (
                        <p className="py-2 text-xs text-muted-foreground">{tuitionT("no_classes_for_year")}</p>
                      ) : (
                        <div className="space-y-2 pr-2">
                          {classroomsForRulePicker.map((c) => (
                            <label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm">
                              <Checkbox
                                checked={ruleForm.classroom_ids.includes(c.id)}
                                onCheckedChange={(checked) => {
                                  const on = checked === true;
                                  setRuleForm((f) => ({
                                    ...f,
                                    classroom_ids: on
                                      ? [...f.classroom_ids, c.id]
                                      : f.classroom_ids.filter((id) => id !== c.id),
                                  }));
                                }}
                              />
                              <span>{c.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </ScrollArea>
                    <p className="text-xs text-muted-foreground">
                      {tuitionT("classes_selected_suffix", { count: ruleForm.classroom_ids.length })}
                    </p>
                  </div>
                )}

                {ruleForm.target_scope === "students" && (
                  <div className="grid gap-2">
                    <Label>{tuitionT("students_label")}</Label>
                    <Input
                      type="search"
                      placeholder={tuitionT("search_student_placeholder")}
                      value={ruleStudentSearch}
                      onChange={(e) => setRuleStudentSearch(e.target.value)}
                      className="h-8 bg-card text-xs"
                    />
                    <ScrollArea className="h-44 rounded-md border border-border bg-card px-2 py-2">
                      <div className="space-y-2 pr-2">
                        {students
                          .filter((s) => {
                            const q = ruleStudentSearch.trim().toLowerCase();
                            return !q || s.full_name.toLowerCase().includes(q);
                          })
                          .map((s) => (
                            <label key={s.id} className="flex cursor-pointer items-center gap-2 text-sm">
                              <Checkbox
                                checked={ruleForm.student_ids.includes(s.id)}
                                onCheckedChange={(checked) => {
                                  const on = checked === true;
                                  setRuleForm((f) => ({
                                    ...f,
                                    student_ids: on
                                      ? [...f.student_ids, s.id]
                                      : f.student_ids.filter((id) => id !== s.id),
                                    except_student_ids: on
                                      ? f.except_student_ids.filter((id) => id !== s.id)
                                      : f.except_student_ids,
                                  }));
                                }}
                              />
                              <span>{s.full_name}</span>
                            </label>
                          ))}
                        {students.filter((s) => {
                          const q = ruleStudentSearch.trim().toLowerCase();
                          return !q || s.full_name.toLowerCase().includes(q);
                        }).length === 0 && (
                          <p className="py-2 text-center text-xs text-muted-foreground">
                            {tuitionT("no_student_found")}
                          </p>
                        )}
                      </div>
                    </ScrollArea>
                    <p className="text-xs text-muted-foreground">
                      {tuitionT("students_selected_suffix", { count: ruleForm.student_ids.length })}
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    className="text-left text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => setShowTuitionExceptStudents((v) => !v)}
                  >
                    {showTuitionExceptStudents
                      ? tuitionT("hide_except_students")
                      : tuitionT("show_except_students")}
                  </button>
                  {showTuitionExceptStudents ? (
                    <ChargeRuleExceptStudentsField
                      students={students}
                      selectedIds={ruleForm.except_student_ids}
                      excludeFromListIds={ruleForm.target_scope === "students" ? ruleForm.student_ids : []}
                      onChange={(ids) => setRuleForm((f) => ({ ...f, except_student_ids: ids }))}
                    />
                  ) : null}
                </div>
              </>
            ) : null}

            {ruleWizardStep === 2 ? (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label>{tuitionT("amount_per_period_label")}</Label>
                    <Input
                      type="number"
                      min="0"
                      className="bg-card"
                      value={ruleForm.monthly_amount}
                      onChange={(e) => setRuleForm((f) => ({ ...f, monthly_amount: e.target.value }))}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>{tuitionT("due_day_label")}</Label>
                    <Input
                      type="number"
                      min="1"
                      max="28"
                      className="bg-card"
                      value={ruleForm.due_day}
                      onChange={(e) => setRuleForm((f) => ({ ...f, due_day: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>{tuitionT("payment_recurrence_label")}</Label>
                  <Select
                    value={ruleForm.recurrence}
                    onValueChange={(v) => setRuleForm((f) => ({ ...f, recurrence: v as FeeRecurrence }))}
                  >
                    <SelectTrigger className="bg-card">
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
                  <p className="text-xs text-muted-foreground">{tuitionT("recurrence_help")}</p>
                </div>

                <ChargeRulePeriodFields
                  startValue={ruleForm.billing_period_start}
                  endValue={ruleForm.billing_period_end}
                  onStartChange={(v) => setRuleForm((f) => ({ ...f, billing_period_start: v }))}
                  onEndChange={(v) => setRuleForm((f) => ({ ...f, billing_period_end: v }))}
                  startLabel={tuitionT("billing_period_start_label")}
                  endLabel={tuitionT("billing_period_end_label")}
                  hint={tuitionT("billing_period_hint")}
                />
              </>
            ) : null}

            {ruleWizardStep === 3 ? (
              <>
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="gen-all" className="text-sm font-medium leading-tight">
                      {tuitionT("switch_generate_all_upfront")}
                    </Label>
                    <Switch
                      id="gen-all"
                      checked={ruleForm.generate_all_upfront}
                      onCheckedChange={(v) => setRuleForm((f) => ({ ...f, generate_all_upfront: v }))}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">{tuitionT("switch_generate_all_hint")}</p>
                </div>
                <div className="grid gap-2">
                  <Label>{tuitionT("notes_optional")}</Label>
                  <Input
                    className="bg-card"
                    value={ruleForm.notes}
                    onChange={(e) => setRuleForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
              </>
            ) : null}
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" type="button" onClick={() => setRuleDialog(false)}>
              {tuitionT("cancel")}
            </Button>
            <div className="flex flex-wrap justify-end gap-2">
              {ruleWizardStep > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRuleWizardStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
                >
                  {tuitionT("wizard_back")}
                </Button>
              ) : null}
              {ruleWizardStep < 3 ? (
                <Button type="button" onClick={goTuitionRuleWizardNext}>
                  {tuitionT("wizard_next")}
                </Button>
              ) : (
                <Button type="button" onClick={() => void saveRule()}>
                  {editingRule ? tuitionT("wizard_save_edit") : tuitionT("wizard_save")}
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REGRA: detalhes + propinas geradas / previstas */}
      <Dialog
        open={ruleDetailOpen}
        onOpenChange={(o) => {
          setRuleDetailOpen(o);
          if (!o) {
            setRuleDetailRule(null);
            setRuleDetailYearId(null);
            setRuleDetailGeneratingKey(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col">
          <DialogHeader>
            <DialogTitle>{tuitionT("rule_detail_title")}</DialogTitle>
            <DialogDescription>
              {tuitionT("rule_detail_desc")}
            </DialogDescription>
          </DialogHeader>
          {ruleDetailRule ? (
            <div className="grid min-h-0 flex-1 content-start gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/25 p-3 text-sm">
                <div className="min-w-[200px] space-y-1">
                  <p className="font-medium text-foreground">{tuitionT("detail_target_prefix", { target: formatFeeRuleTarget(ruleDetailRule, tuitionT) })}</p>
                  <p className="text-muted-foreground">
                    {tuitionT("detail_recurrence_amount_due", {
                      recurrence: formatRecurrenceLabel(ruleDetailRule.recurrence, recurrenceLabels),
                      amount: fmtAOA(Number(ruleDetailRule.monthly_amount)),
                      due: tuitionT("due_day_short", { day: ruleDetailRule.due_day }),
                    })}
                  </p>
                  <p className="text-muted-foreground">
                    {tuitionT("detail_calendar_line", {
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
                        dateLocaleTag,
                      ),
                      end: "",
                      periods: tuitionT("period_count", { count: ruleDetailRule.months_count }),
                    })}
                  </p>
                  <p className="text-muted-foreground">
                    {tuitionT("detail_all_upfront", {
                      value: ruleDetailRule.generate_all_upfront ? tuitionT("yes") : tuitionT("no"),
                    })}
                  </p>
                </div>
                <div className="grid min-w-[220px] gap-1.5">
                  <Label className="text-xs">{tuitionT("school_year_label")}</Label>
                  <Select value={ruleDetailYearId ?? ""} onValueChange={(v) => setRuleDetailYearId(v)}>
                    <SelectTrigger className="bg-card">
                      <SelectValue placeholder={tuitionT("school_year_placeholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {years.map((y) => (
                        <SelectItem key={y.id} value={y.id}>
                          {y.label}
                          {y.is_active ? tuitionT("active_suffix") : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {!ruleDetailYearStart ? (
                <p className="text-sm text-destructive">
                  {tuitionT("year_has_no_start_error")}
                </p>
              ) : ruleDetailRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {tuitionT("rule_detail_empty")}
                </p>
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
                              {new Date(`${row.dueIso}T12:00:00`).toLocaleDateString(dateLocaleTag)}
                            </td>
                            <td className="px-3 py-2">
                              {row.fee ? (
                                <span className="font-semibold">{fmtAOA(Number(row.fee.amount_due))}</span>
                              ) : (
                                <span className="text-muted-foreground">
                                  {fmtAOA(row.baseEstimate)}
                                  <span className="mt-0.5 block text-[10px] font-normal leading-tight">
                                    {tuitionT("detail_estimate_hint")}
                                  </span>
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {row.fee ? (
                                row.fee.is_paid ? (
                                  <Badge className="bg-pastel-green text-pastel-green-foreground">{tuitionT("status_paid")}</Badge>
                                ) : (
                                  <Badge variant="secondary">{tuitionT("badge_generated")}</Badge>
                                )
                              ) : (
                                <Badge variant="outline">{tuitionT("badge_pending_generate")}</Badge>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {!row.fee ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1"
                                  disabled={busy}
                                  onClick={() => void generateRulePeriodFee(row.studentId, row.periodIndex)}
                                >
                                  {busy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <PlayCircle className="h-3.5 w-3.5" />
                                  )}
                                  {tuitionT("generate_one")}
                                </Button>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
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
              {tuitionT("close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </>
      )}

      {showTuitionRules && (
      <>
      {/* DELETE CONFIRMATIONS */}
      <AlertDialog open={!!deleteRule} onOpenChange={(o) => !o && setDeleteRule(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tuitionT("delete_rule_title")}</AlertDialogTitle>
            <AlertDialogDescription>{tuitionT("delete_rule_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tuitionT("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteRule}>{tuitionT("delete_confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>
      )}

      <Dialog open={!!rejectDialog} onOpenChange={(o) => { if (!o) { setRejectDialog(null); setRejectReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rejeitar comprovativo</DialogTitle>
            <DialogDescription>
              {usarAnexoEncarregado ? "Indique o motivo. O encarregado será orientado conforme o modo de cobrança da escola." : "Indique o motivo da rejeição. O encarregado será notificado."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">Motivo</Label>
            <Textarea id="reject-reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Ex.: comprovativo ilegível, valor incorreto..." />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectDialog(null)} disabled={!!validatingId}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmReject} disabled={!!validatingId} className="gap-2">
              {validatingId ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              Rejeitar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* FAMILY PAY-ALL (parent: all children unpaid tuition in one submission) */}
      <Dialog
        open={familyPayAllOpen}
        onOpenChange={(o) => {
          if (!o && !familyPayAllUploading) setFamilyPayAllOpen(false);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Pagar todos os pendentes</DialogTitle>
            <DialogDescription>
              Submete um único comprovativo para as propinas em aberto de todos os seus filhos
              ({parentChildren.length}). Ficam pendentes até a escola validar.
            </DialogDescription>
          </DialogHeader>
          {familyPayAllLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : familyPayAllFees.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">Não há propinas pendentes na conta família.</p>
          ) : (
            <div className="grid gap-3">
              <ul className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-border p-3 text-sm">
                {familyPayAllFees.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {f.student?.full_name ?? "Aluno"} · {new Date(f.due_date).toLocaleDateString("pt-PT")}
                    </span>
                    <span className="shrink-0 font-medium">{fmtAOA(feeTotalDue(f))}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm font-semibold">
                Total: {fmtAOA(familyPayAllFees.reduce((s, f) => s + feeTotalDue(f), 0))}
              </p>
              {usarAnexoEncarregado && (
                <div className="grid gap-2">
                  <Label htmlFor="family-pay-file">Comprovativo (PDF ou imagem)</Label>
                  <Input
                    id="family-pay-file"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setFamilyPayAllFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              )}
              <div className="grid gap-2">
                <Label>Método</Label>
                <Select value={familyPayAllMethod} onValueChange={setFamilyPayAllMethod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="transferencia">Transferência</SelectItem>
                    <SelectItem value="multicaixa">Multicaixa Express</SelectItem>
                    <SelectItem value="numerario">Numerário</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="family-pay-notes">Notas (opcional)</Label>
                <Textarea
                  id="family-pay-notes"
                  rows={2}
                  value={familyPayAllNotes}
                  onChange={(e) => setFamilyPayAllNotes(e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setFamilyPayAllOpen(false)} disabled={familyPayAllUploading}>
              Cancelar
            </Button>
            <Button
              onClick={() => void submitFamilyPayAll()}
              disabled={
                familyPayAllUploading ||
                familyPayAllLoading ||
                familyPayAllFees.length === 0 ||
                (usarAnexoEncarregado && !familyPayAllFile)
              }
              className="gap-2"
            >
              {familyPayAllUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Submeter família
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* RECORD PAYMENT DIALOG (staff registers proof and validates immediately) */}
      <Dialog open={!!recordDialog} onOpenChange={(o) => { if (!o && !recordUploading) setRecordDialog(null); }}>
        <DialogContent className="flex max-h-[min(90dvh,44rem)] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{recordNeedsFile ? (isParent ? "Anexar comprovativo" : "Registar pagamento") : "Registar pagamento presencial"}</DialogTitle>
            <DialogDescription>
              {!recordNeedsFile && !isParent
                ? "Registe o valor recebido nas instalações da escola. Não é obrigatório anexar ficheiro; o valor ficará válido ao guardar."
                : recordDialog?.kind === "fee"
                ? `Propina — ${recordDialog.fee.student?.full_name ?? ""}. ${recordNeedsFile ? "Anexe o comprovativo quando o modo da escola o exija." : ""} ${isParent ? "Ficará pendente até a escola validar." : "Será marcado como pago e validado, e o encarregado pode ver na app."}`
                : recordDialog?.kind === "activity"
                ? `Atividade ${recordDialog.fee.activity?.name ?? ""} (${recordDialog.fee.student?.full_name ?? ""}). ${isParent ? "Fica à espera da validação." : recordNeedsFile ? "Comprovativo opcional apenas se anexado." : "Registo direto pela equipa financeira da escola."}`
                : recordDialog?.kind === "transport"
                ? `Transporte (${recordDialog.fee.route?.name ?? ""}) — ${recordDialog.fee.student?.full_name ?? ""}. ${isParent ? "Fica à espera da validação." : recordNeedsFile ? "Envie imagem apenas se disponível." : "Valor recebido presencialmente."}`
                : recordDialog?.kind === "meal"
                ? `Refeições (${recordDialog.fee.meal_program?.name ?? ""}) — ${recordDialog.fee.student?.full_name ?? ""}. ${isParent ? "Fica à espera da validação." : recordNeedsFile ? "Associe um comprovativo se existir." : "Valor recebido presencialmente."}`
                : recordDialog?.kind === "event"
                ? `Evento «${recordDialog.fee.event?.title ?? ""}» — ${recordDialog.fee.student?.full_name ?? ""}. ${isParent ? "Fica à espera da validação." : recordNeedsFile ? "Associe um comprovativo se existir." : "Valor recebido presencialmente."}`
                : recordDialog?.kind === "enrollment"
                ? `${recordDialog.fee.fee_type === "RENEWAL" ? "Renovação de matrícula" : "Matrícula"} — ${recordDialog.fee.student?.full_name ?? ""}. ${isParent ? "À espera de validação pela escola." : recordNeedsFile ? "Associe um comprovativo digital se existir." : "Pagamento físico apenas."}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogStepNav
            current={recordSteps.step}
            onSelect={(target) => recordSteps.goTo(target)}
            steps={[
              { label: "Valor", hint: "Montante, método e eventual excedente." },
              { label: "Confirmar", hint: "Comprovativo, notas e fatura." },
            ]}
          />
          <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1">
            {recordSteps.step === 1 && (
            <>
            {!recordNeedsFile && !isParent && (
              <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                Esta escola permite registar valores recebidos presencialmente sem obrigar ao envio digital do comprovativo.
              </p>
            )}
            {(() => {
              const due = recordDialog
                ? chargeDueForFee(recordDialog.kind, recordDialog.fee)
                : 0;
              const lateFee = recordDialog ? lateFeeOf(recordDialog.fee) : 0;
              const baseDue = Math.max(0, due - lateFee);
              const delivered = Number(recordAmount) || 0;
              const excess = Math.round((delivered - due) * 100) / 100;
              return (
                <>
                  {!isParent && (
                    <div className="rounded-lg border px-3 py-2 text-sm space-y-1.5">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Valor base</span>
                        <span className="tabular-nums">{fmtAOA(baseDue)}</span>
                      </div>
                      {lateFee > 0 && (
                        <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-400">
                          <span>Multa</span>
                          <span className="tabular-nums">+ {fmtAOA(lateFee)}</span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2 border-t pt-1.5 font-medium">
                        <span>Total da cobrança</span>
                        <span className="tabular-nums">{fmtAOA(due)}</span>
                      </div>
                      {recordCreditBalance > 0.01 && (
                        <p className="border-t pt-1.5 text-xs text-muted-foreground">
                          Crédito disponível: {fmtAOA(recordCreditBalance)}. Será perguntado se deseja abater ao confirmar.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="grid gap-2">
                    <Label htmlFor="record-amount">{isParent ? "Valor pago (AOA)" : "Valor entregue (AOA)"}</Label>
                    <Input
                      id="record-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={recordAmount}
                      onChange={(e) => {
                        setRecordAmount(e.target.value);
                        setRecordExcessMode(null);
                      }}
                    />
                  </div>
                  {!isParent && excess > 0.01 && (
                    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5">
                      <p className="text-sm font-medium text-foreground">
                        Excedente de {fmtAOA(excess)} — escolha obrigatória
                      </p>
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input
                          type="radio"
                          name="excess-mode"
                          className="mt-1"
                          checked={recordExcessMode === "change"}
                          onChange={() => setRecordExcessMode("change")}
                        />
                        <span>
                          Devolver troco ao encarregado
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            Caixa líquida = total da cobrança (troco anotado).
                          </span>
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input
                          type="radio"
                          name="excess-mode"
                          className="mt-1"
                          checked={recordExcessMode === "advance"}
                          onChange={() => setRecordExcessMode("advance")}
                        />
                        <span>
                          Guardar excedente como adiantamento
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            Emite FA de {fmtAOA(excess)} e credita o aluno.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}
                </>
              );
            })()}
            <div className="grid gap-2">
              <Label>Método</Label>
              <Select value={recordMethod} onValueChange={setRecordMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="transferencia">Transferência</SelectItem>
                  <SelectItem value="multicaixa">Multicaixa Express</SelectItem>
                  <SelectItem value="numerario">Numerário</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                  <SelectItem value="outro">Outro</SelectItem>
                </SelectContent>
              </Select>
            </div>
            </>
            )}
            {recordSteps.step === 2 && (
            <>
            {recordNeedsFile && (
              <div className="grid gap-2">
                <Label htmlFor="record-file">Comprovativo (PDF ou imagem)</Label>
                <Input id="record-file" type="file" accept="image/*,application/pdf" onChange={(e) => setRecordFile(e.target.files?.[0] ?? null)} />
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="record-notes">Notas (opcional)</Label>
              <Textarea id="record-notes" rows={2} value={recordNotes} onChange={(e) => setRecordNotes(e.target.value)} placeholder="Ex.: nº do recibo, observações..." />
            </div>
            {!isParent && (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-muted/20 px-3 py-2.5">
                <Checkbox
                  checked={recordEmitInvoice}
                  onCheckedChange={(v) => setRecordEmitInvoice(v === true)}
                  className="mt-0.5"
                />
                <span className="text-sm leading-snug">
                  <span className="font-medium">Emitir fatura/recibo (FR) agora</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Sem esta opção, o pagamento fica registado e pode emitir a fatura depois.
                  </span>
                </span>
              </label>
            )}
            </>
            )}
          </div>
          <DialogStepFooter
            step={recordSteps.step}
            stepCount={2}
            loading={recordUploading}
            onCancel={() => setRecordDialog(null)}
            onBack={recordSteps.goBack}
            onContinue={() => {
              if (recordSteps.step < 2) {
                recordSteps.goNext(2);
                return;
              }
              if (recordNeedsFile && !recordFile) {
                toast({ title: "Selecione um ficheiro", description: "É necessário anexar o comprovativo.", variant: "destructive" });
                return;
              }
              void submitStaffPayment();
            }}
            cancelLabel="Cancelar"
            backLabel="Voltar"
            continueLabel="Continuar"
            submitLabel={isParent ? "Submeter para validação" : recordEmitInvoice ? "Registar e emitir FR" : "Registar pagamento"}
            savingLabel="A guardar..."
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!cancelInvoiceDialog}
        onOpenChange={(o) => {
          if (!o && !cancellingInvoiceId) {
            setCancelInvoiceDialog(null);
            setCancelReasonOther("");
            setCancelReasonCode("data_error_nif");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{fiscalT("cancel_dialog_title")}</DialogTitle>
            <DialogDescription>
              {cancelInvoiceDialog?.documentNumber
                ? fiscalT("cancel_dialog_desc", { document: cancelInvoiceDialog.documentNumber })
                : fiscalT("cancel_dialog_desc_generic")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>{fiscalT("cancel_reason_label")}</Label>
              <Select
                value={cancelReasonCode}
                onValueChange={(v) => setCancelReasonCode(v as FiscalCancellationReasonCode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FISCAL_CANCELLATION_REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {fiscalT(`cancel_reason_${code}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {cancelReasonCode === "other" && (
              <div className="grid gap-2">
                <Label htmlFor="cancel-reason-other">{fiscalT("cancel_reason_other_label")}</Label>
                <Textarea
                  id="cancel-reason-other"
                  rows={3}
                  value={cancelReasonOther}
                  onChange={(e) => setCancelReasonOther(e.target.value)}
                  placeholder={fiscalT("cancel_reason_other_placeholder")}
                />
              </div>
            )}
            <p className="text-xs text-muted-foreground">{fiscalT("cancel_dialog_hint")}</p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={!!cancellingInvoiceId}
              onClick={() => setCancelInvoiceDialog(null)}
            >
              {fiscalT("cancel_dialog_abort")}
            </Button>
            <Button
              variant="destructive"
              disabled={!!cancellingInvoiceId}
              onClick={() => void confirmCancelInvoice()}
            >
              {cancellingInvoiceId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Ban className="h-4 w-4 mr-2" />
              )}
              {fiscalT("cancel_dialog_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CREDIT NOTE DIALOG */}
      <Dialog
        open={!!creditNoteDialog}
        onOpenChange={(o) => {
          if (!o && !emittingCreditNoteId) {
            setCreditNoteDialog(null);
            setCreditNoteReasonOther("");
            setCreditNoteReasonCode("data_error");
            setCreditNotePartialAmount("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{fiscalT("credit_note_dialog_title")}</DialogTitle>
            <DialogDescription>
              {creditNoteDialog?.documentNumber
                ? fiscalT("credit_note_dialog_desc", { document: creditNoteDialog.documentNumber })
                : fiscalT("credit_note_dialog_desc_generic")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>{fiscalT("credit_note_reason_label")}</Label>
              <Select
                value={creditNoteReasonCode}
                onValueChange={(v) => setCreditNoteReasonCode(v as CreditNoteReasonCode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREDIT_NOTE_REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {fiscalT(`credit_note_reason_${code}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {creditNoteReasonCode === "other" && (
              <div className="grid gap-2">
                <Label htmlFor="credit-note-reason-other">{fiscalT("credit_note_reason_other_label")}</Label>
                <Textarea
                  id="credit-note-reason-other"
                  rows={3}
                  value={creditNoteReasonOther}
                  onChange={(e) => setCreditNoteReasonOther(e.target.value)}
                  placeholder={fiscalT("credit_note_reason_other_placeholder")}
                />
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="credit-note-partial">{fiscalT("credit_note_partial_label")}</Label>
              <Input
                id="credit-note-partial"
                type="text"
                value={creditNotePartialAmount}
                onChange={(e) => setCreditNotePartialAmount(e.target.value)}
                placeholder={creditNoteDialog ? fmtAOA(creditNoteDialog.grossTotal) : ""}
              />
              <p className="text-xs text-muted-foreground">{fiscalT("credit_note_partial_hint")}</p>
            </div>
            <p className="text-xs text-muted-foreground">{fiscalT("credit_note_dialog_hint")}</p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={!!emittingCreditNoteId}
              onClick={() => setCreditNoteDialog(null)}
            >
              {fiscalT("credit_note_dialog_abort")}
            </Button>
            <Button
              disabled={!!emittingCreditNoteId}
              onClick={() => void confirmEmitCreditNote()}
            >
              {emittingCreditNoteId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Receipt className="h-4 w-4 mr-2" />
              )}
              {fiscalT("credit_note_dialog_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* STATUS CHANGE DIALOG */}
      <Dialog open={!!statusChangeDialog} onOpenChange={(o) => { if (!o && !statusChanging) setStatusChangeDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar estado do pagamento</DialogTitle>
            <DialogDescription>
              Altere o estado do pagamento de {statusChangeDialog?.fee.student?.full_name ?? "—"}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>Novo estado</Label>
              <Select value={newStatus} onValueChange={(v) => setNewStatus(v as typeof newStatus)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="paid">Pago</SelectItem>
                  <SelectItem value="unpaid">Pendente</SelectItem>
                  <SelectItem value="rejected">Rejeitado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {statusChangeDialog && (() => {
              const due = chargeDueForFee(statusChangeDialog.kind, statusChangeDialog.fee);
              const lateFee = lateFeeOf(statusChangeDialog.fee);
              const baseDue = Math.max(0, due - lateFee);
              const creditWanted =
                statusApplyCredit && statusCreditBalance > 0.01
                  ? Math.min(
                      Number(String(statusCreditAmount).replace(",", ".")) || 0,
                      statusCreditBalance,
                      due,
                    )
                  : 0;
              const netAfterCredit = Math.max(0, Math.round((due - creditWanted) * 100) / 100);
              return (
                <>
                  <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                    <div><strong>Aluno:</strong> {statusChangeDialog.fee.student?.full_name ?? "—"}</div>
                    <div><strong>Estado atual:</strong> {statusChangeDialog.fee.is_paid ? "Pago" : "Pendente"}</div>
                    <div className="flex justify-between gap-2 pt-1">
                      <span className="text-muted-foreground">Valor base</span>
                      <span className="tabular-nums">{fmtAOA(baseDue)}</span>
                    </div>
                    {lateFee > 0 && (
                      <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-400">
                        <span>Multa</span>
                        <span className="tabular-nums">+ {fmtAOA(lateFee)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2 border-t pt-1 font-medium">
                      <span>Total</span>
                      <span className="tabular-nums">{fmtAOA(due)}</span>
                    </div>
                  </div>
                  {newStatus === "paid" && (
                    <>
                      {statusCreditLoading ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> A verificar crédito do aluno…
                        </p>
                      ) : statusCreditBalance > 0.01 ? (
                        <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
                          <label className="flex cursor-pointer items-start gap-3">
                            <Checkbox
                              checked={statusApplyCredit}
                              onCheckedChange={(v) => setStatusApplyCredit(v === true)}
                              className="mt-0.5"
                            />
                            <span className="text-sm leading-snug">
                              <span className="font-medium">Abater crédito do aluno</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                Disponível: {fmtAOA(statusCreditBalance)}
                              </span>
                            </span>
                          </label>
                          {statusApplyCredit && (
                            <div className="space-y-1.5 pl-7">
                              <Label htmlFor="status-credit-amount" className="text-xs">
                                Valor a abater
                              </Label>
                              <Input
                                id="status-credit-amount"
                                type="number"
                                min={0}
                                max={Math.min(statusCreditBalance, due)}
                                step="0.01"
                                value={statusCreditAmount}
                                onChange={(e) => setStatusCreditAmount(e.target.value)}
                              />
                              <p className="text-xs text-muted-foreground">
                                Restante a pagar:{" "}
                                <strong className="text-foreground tabular-nums">{fmtAOA(netAfterCredit)}</strong>
                              </p>
                            </div>
                          )}
                        </div>
                      ) : null}
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-muted/20 px-3 py-2.5">
                        <Checkbox
                          checked={statusEmitInvoice}
                          onCheckedChange={(v) => setStatusEmitInvoice(v === true)}
                          className="mt-0.5"
                        />
                        <span className="text-sm leading-snug">
                          <span className="font-medium">Emitir fatura agora</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            Sem esta opção, a cobrança fica paga e pode emitir a fatura depois.
                          </span>
                        </span>
                      </label>
                    </>
                  )}
                </>
              );
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusChangeDialog(null)} disabled={statusChanging}>
              Cancelar
            </Button>
            <Button onClick={submitStatusChange} disabled={statusChanging} className="gap-2">
              {statusChanging ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
              {newStatus === "paid" && statusEmitInvoice ? "Confirmar e emitir fatura" : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* EDIT PENDING CHARGE */}
      <Dialog open={!!editChargeDialog} onOpenChange={(o) => { if (!o && !editChargeSaving) setEditChargeDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{embeddedT("edit_charge_title")}</DialogTitle>
            <DialogDescription>
              {embeddedT("edit_charge_desc", {
                name: editChargeDialog?.fee.student?.full_name ?? "—",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="edit-charge-amount">{embeddedT("edit_charge_amount")}</Label>
              <Input
                id="edit-charge-amount"
                type="number"
                min={0}
                step="0.01"
                value={editChargeAmount}
                onChange={(e) => setEditChargeAmount(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="edit-charge-due">{embeddedT("edit_charge_due")}</Label>
              <Input
                id="edit-charge-due"
                type="date"
                value={editChargeDueDate}
                onChange={(e) => setEditChargeDueDate(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditChargeDialog(null)} disabled={editChargeSaving}>
              {embeddedT("edit_charge_cancel")}
            </Button>
            <Button onClick={() => void submitEditCharge()} disabled={editChargeSaving} className="gap-2">
              {editChargeSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
              {embeddedT("edit_charge_save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteChargeDialog} onOpenChange={(o) => { if (!o && !deleteChargeSaving) setDeleteChargeDialog(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{embeddedT("delete_charge_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {embeddedT("delete_charge_desc", {
                name: deleteChargeDialog?.fee.student?.full_name ?? "—",
                amount: fmtAOA(Number(deleteChargeDialog?.fee.amount_due) || 0),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteChargeSaving}>{embeddedT("edit_charge_cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteChargeSaving}
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteCharge();
              }}
            >
              {deleteChargeSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : embeddedT("delete_charge_confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* PAYMENT DETAILS DIALOG */}
      <Dialog
        open={!!detailsDialog}
        onOpenChange={(o) => {
          if (!o && !parentDetailsUploading) {
            setDetailsDialog(null);
            setParentDetailsFile(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          {isParent && detailsDialog ? (
            (() => {
              const fee = detailsDialog.fee;
              const payment = detailsDialog.payment;
              const pendingValidation = !!payment && payment.status === "pendente";
              const unpaid = !fee.is_paid;
              const canAttach = unpaid && !pendingValidation && usarAnexoEncarregado;
              const showIban = unpaid && usarAnexoEncarregado;
              const { label: statusLabel } = chargeStatusOf(fee.is_paid, payment ?? undefined, fee.due_date);
              const amount = chargeDueForFee(detailsDialog.kind, fee);
              const lateFee = lateFeeOf(fee);
              const interest = Number((fee as { interest_amount?: number | null }).interest_amount) || 0;
              const kindLabel =
                detailsDialog.kind === "fee"
                  ? embeddedT("parent_kind_fee")
                  : detailsDialog.kind === "activity"
                    ? embeddedT("parent_kind_activity")
                    : detailsDialog.kind === "transport"
                      ? embeddedT("parent_kind_transport")
                      : detailsDialog.kind === "meal"
                        ? embeddedT("parent_kind_meal")
                        : detailsDialog.kind === "event"
                          ? embeddedT("parent_kind_event")
                          : embeddedT("parent_kind_enrollment");
              const feeInvoiceId = (fee as { invoice_id?: string | null }).invoice_id;
              const parentInvoice =
                (fee.id ? invoiceByFeeId[fee.id] : undefined) ||
                (payment?.id ? invoiceByPaymentId[payment.id] : undefined) ||
                (payment?.invoice_id
                  ? { invoiceId: payment.invoice_id, documentNumber: "FT" }
                  : feeInvoiceId
                    ? { invoiceId: feeInvoiceId, documentNumber: "FT" }
                    : undefined);
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>{embeddedT("parent_details_title")}</DialogTitle>
                    <DialogDescription>
                      {embeddedT("parent_details_desc", { name: fee.student?.full_name ?? "—" })}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4">
                    <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                      <div><strong>{embeddedT("parent_details_student")}:</strong> {fee.student?.full_name ?? "—"}</div>
                      {fee.student?.classroom?.name ? (
                        <div><strong>{embeddedT("parent_details_class")}:</strong> {fee.student.classroom.name}</div>
                      ) : null}
                      <div><strong>{embeddedT("parent_details_kind")}:</strong> {kindLabel}</div>
                      <div><strong>{embeddedT("parent_details_amount")}:</strong> {fmtAOA(amount)}</div>
                      {(lateFee > 0 || interest > 0) && (
                        <div className="text-xs text-muted-foreground">
                          {fmtAOA(Number(fee.amount_due) || 0)}
                          {lateFee > 0 ? ` + ${embeddedT("parent_details_late_fee")} ${fmtAOA(lateFee)}` : ""}
                          {interest > 0 ? ` + ${embeddedT("parent_details_interest")} ${fmtAOA(interest)}` : ""}
                        </div>
                      )}
                      <div>
                        <strong>{embeddedT("parent_details_due")}:</strong>{" "}
                        {new Date(fee.due_date).toLocaleDateString(dateLocaleTag)}
                      </div>
                      <div><strong>{embeddedT("parent_details_status")}:</strong> {statusLabel}</div>
                      {payment?.status === "rejeitado" && payment.rejection_reason ? (
                        <div><strong>{embeddedT("parent_details_reject_reason")}:</strong> {payment.rejection_reason}</div>
                      ) : null}
                    </div>

                    {showIban ? (
                      <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-2">
                        <p className="font-medium">{embeddedT("parent_iban_title")}</p>
                        <p className="text-xs text-muted-foreground">{embeddedT("parent_iban_hint")}</p>
                        {schoolBankIban ? (
                          <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 break-all font-mono text-sm tracking-wide">{schoolBankIban}</p>
                            <Button type="button" size="sm" variant="outline" className="shrink-0 gap-1.5" onClick={() => void copySchoolIban()}>
                              <Copy className="h-3.5 w-3.5" />
                              {embeddedT("parent_iban_copy")}
                            </Button>
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">{embeddedT("parent_iban_missing")}</p>
                        )}
                      </div>
                    ) : null}

                    {parentInvoice?.invoiceId ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-2"
                        disabled={downloadingInvoicePdfId === parentInvoice.invoiceId}
                        onClick={() => void openInvoicePdfInNewTabHandler(parentInvoice)}
                      >
                        {downloadingInvoicePdfId === parentInvoice.invoiceId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ExternalLink className="h-4 w-4" />
                        )}
                        {embeddedT("parent_view_invoice")}
                        {parentInvoice.documentNumber ? ` ${parentInvoice.documentNumber}` : ""}
                      </Button>
                    ) : null}

                    {payment?.proof_url ? (
                      <Button type="button" variant="outline" className="gap-2" onClick={() => void viewProof(payment.proof_url!)}>
                        <Eye className="h-4 w-4" />
                        {tuitionT("view_proof")}
                      </Button>
                    ) : null}

                    {canAttach ? (
                      <div className="grid gap-2">
                        <Label htmlFor="parent-details-proof">{tuitionT("attach_proof")}</Label>
                        <Input
                          id="parent-details-proof"
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={(e) => setParentDetailsFile(e.target.files?.[0] ?? null)}
                        />
                        <Button
                          type="button"
                          disabled={parentDetailsUploading}
                          onClick={() => void submitParentDetailsProof()}
                        >
                          {parentDetailsUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                          {embeddedT("parent_submit_proof")}
                        </Button>
                      </div>
                    ) : null}

                    {!usarAnexoEncarregado && unpaid ? (
                      <p className="text-sm text-muted-foreground">{tuitionT("in_person_payment_hint")}</p>
                    ) : null}
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => { setDetailsDialog(null); setParentDetailsFile(null); }}>
                      {embeddedT("parent_details_close")}
                    </Button>
                  </DialogFooter>
                </>
              );
            })()
          ) : (
            <>
          <DialogHeader>
            <DialogTitle>Detalhes do pagamento</DialogTitle>
            <DialogDescription>
              Informações completas sobre o pagamento de {detailsDialog?.fee.student?.full_name ?? "—"}.
            </DialogDescription>
          </DialogHeader>
          {detailsDialog && (
            <div className="grid gap-4">
              {/* Informações do Aluno */}
              <div className="grid gap-2">
                <h3 className="font-medium text-sm">Informações do Aluno</h3>
                <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                  <div><strong>Nome:</strong> {detailsDialog.fee.student?.full_name ?? "—"}</div>
                  {detailsDialog.fee.student?.classroom?.name && (
                    <div><strong>Turma:</strong> {detailsDialog.fee.student.classroom.name}</div>
                  )}
                </div>
              </div>

              {/* Informações da Cobrança */}
              <div className="grid gap-2">
                <h3 className="font-medium text-sm">Informações da Cobrança</h3>
                <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                  <div><strong>Valor:</strong> {fmtAOA(Number(detailsDialog.fee.amount_due))}</div>
                  <div><strong>Data de vencimento:</strong> {new Date(detailsDialog.fee.due_date).toLocaleDateString(dateLocaleTag)}</div>
                  <div><strong>Estado do pagamento:</strong> 
                    {detailsDialog.fee.is_paid ? (
                      <Badge className="ml-2 bg-pastel-green text-pastel-green-foreground">Pago</Badge>
                    ) : (
                      <Badge className="ml-2 variant-secondary">Pendente</Badge>
                    )}
                  </div>
                </div>
              </div>

              {/* Informações do Pagamento (se houver) */}
              {detailsDialog.payment && (
                <div className="grid gap-2">
                  <h3 className="font-medium text-sm">Informações do Pagamento</h3>
                  <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
                    <div><strong>Valor pago:</strong> {fmtAOA(Number(detailsDialog.payment.amount_paid))}</div>
                    <div><strong>Método:</strong> {detailsDialog.payment.method ?? "—"}</div>
                    <div><strong>Data:</strong> {detailsDialog.payment.payment_date ? new Date(detailsDialog.payment.payment_date).toLocaleDateString(dateLocaleTag) : "—"}</div>
                    <div><strong>Status:</strong> 
                      <Badge className="ml-2" variant={
                        detailsDialog.payment.status === "validado" ? "default" :
                        detailsDialog.payment.status === "rejeitado" ? "destructive" :
                        "secondary"
                      }>
                        {detailsDialog.payment.status === "validado" ? "Validado" :
                         detailsDialog.payment.status === "rejeitado" ? "Rejeitado" :
                         "Pendente"}
                      </Badge>
                    </div>
                    {detailsDialog.payment.notes && (
                      <div><strong>Notas:</strong> {detailsDialog.payment.notes}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailsDialog(null)}>
              Fechar
            </Button>
          </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {creditNoteModalTarget && (
        <CreditNoteModal
          isOpen={!!creditNoteModalTarget}
          onClose={() => setCreditNoteModalTarget(null)}
          invoiceId={creditNoteModalTarget.invoiceId}
          documentNumber={creditNoteModalTarget.documentNumber}
          grossTotal={creditNoteModalTarget.grossTotal}
          alreadyCredited={creditNoteModalTarget.alreadyCredited}
          items={creditNoteModalTarget.items}
          onSuccess={() => {
            setCreditNoteModalTarget(null);
            void fetchAll();
          }}
        />
      )}

      <ApplyStudentCreditDialog
        open={!!creditPrompt}
        availableCredit={creditPrompt?.available ?? 0}
        chargeAmount={creditPrompt?.chargeAmount ?? 0}
        lateFeeAmount={creditPrompt?.lateFeeAmount}
        studentName={creditPrompt?.studentName}
        onApply={(amount) => finishCreditPrompt(amount)}
        onSkip={() => finishCreditPrompt(0)}
        onDismiss={() => finishCreditPrompt(0)}
      />
    </>
  );
};


