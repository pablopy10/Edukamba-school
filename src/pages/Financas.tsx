import { useEffect, useMemo, useState, useCallback } from "react";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { Loader2, Plus, Pencil, Trash2, TrendingUp, TrendingDown, Wallet, AlertCircle, RefreshCw, Repeat, Power, FileSpreadsheet, FileText, Receipt, FileDown } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { isNativeMobileApp } from "@/lib/nativeApp";
import { uploadFileToR2, R2UploadError } from "@/lib/r2/uploadFileToR2";
import { openFileUrl } from "@/lib/r2/resolveFileUrl";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  LineChart, Line,
} from "recharts";
import { useUserRole } from "@/hooks/useUserRole";
import { canValidateSchoolPaymentProofs, isSchoolManagementOrTeacher } from "@/lib/schoolStaffRoles";
import { SaftExportCard } from "@/components/fiscal/SaftExportCard";
import { AgtFeV2SetupCard } from "@/components/fiscal/AgtFeV2SetupCard";
import { downloadFiscalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import {
  enrichErpPaymentsWithStudentNames,
  fetchValidatedPaymentsForErpYear,
  resolveStudentsForPayments,
  runErpExcelExport,
  type ErpPaymentExportRow,
} from "@/lib/erpExport";

type Expense = {
  id: string;
  category_id: string | null;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: string | null;
  notes: string | null;
  receipt_url: string | null;
  category?: { name: string; color: string | null } | null;
};
type Category = { id: string; name: string; color: string | null };

type RecurringFrequency = "mensal" | "trimestral" | "semestral" | "anual";
type RecurringExpense = {
  id: string;
  category_id: string | null;
  description: string;
  amount: number;
  frequency: RecurringFrequency;
  start_date: string;
  end_date: string | null;
  payment_method: string | null;
  notes: string | null;
  is_active: boolean;
  category?: { name: string; color: string | null } | null;
};
const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

const Financas = () => {
  const { t } = useTranslation("pages", { keyPrefix: "financas" });
  const { t: tCommon } = useTranslation("common");

  const monthShort = useMemo(
    () => tCommon("dashboard.chart_months_short", { returnObjects: true }) as string[],
    [tCommon],
  );

  const FREQ_LABEL = useMemo(
    (): Record<RecurringFrequency, string> => ({
      mensal: t("frequency.mensal"),
      trimestral: t("frequency.trimestral"),
      semestral: t("frequency.semestral"),
      anual: t("frequency.anual"),
    }),
    [t],
  );

  const chartSeries = useMemo(
    () => ({
      revenue: t("chart.series.revenue"),
      expenses: t("chart.series.expenses"),
      profit: t("chart.series.profit"),
    }),
    [t],
  );

  const native = isNativeMobileApp();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [recurring, setRecurring] = useState<RecurringExpense[]>([]);
  const [revenueByMonth, setRevenueByMonth] = useState<Record<number, number>>({});
  const [overdueAmount, setOverdueAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState<number>(new Date().getFullYear());

  const [expDialog, setExpDialog] = useState(false);
  const [editingExp, setEditingExp] = useState<Expense | null>(null);
  const [expForm, setExpForm] = useState({
    description: "",
    amount: "0",
    expense_date: new Date().toISOString().slice(0, 10),
    category_id: "",
    payment_method: "",
    notes: "",
  });
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [catDialog, setCatDialog] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catForm, setCatForm] = useState({ name: "", color: "#6366f1" });

  const [deleteExp, setDeleteExp] = useState<string | null>(null);
  const [deleteCat, setDeleteCat] = useState<string | null>(null);

  // Recurring expense state
  const [recDialog, setRecDialog] = useState(false);
  const [editingRec, setEditingRec] = useState<RecurringExpense | null>(null);
  const [recForm, setRecForm] = useState({
    description: "",
    amount: "0",
    frequency: "mensal" as RecurringFrequency,
    start_date: new Date().toISOString().slice(0, 10),
    end_date: "",
    category_id: "",
    payment_method: "",
    notes: "",
    is_active: true,
  });
  const [deleteRec, setDeleteRec] = useState<string | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  const { role } = useUserRole();
  const staffCanExportErp = isSchoolManagementOrTeacher(role);
  const staffCanExportSaft =
    !!(role && canValidateSchoolPaymentProofs(role)) && schoolId !== null && !native;

  type ErpPaymentLine = ErpPaymentExportRow & { studentName: string };

  const [erpPaymentLines, setErpPaymentLines] = useState<ErpPaymentLine[]>([]);
  const [erpLoading, setErpLoading] = useState(false);
  const [erpExportFilter, setErpExportFilter] = useState<"all" | "pending" | "exported">("all");
  const [erpExporting, setErpExporting] = useState(false);

  // Estado para Faturas Emitidas (AGT)
  type SchoolInvoiceItem = {
    id: string;
    document_number: string | null;
    doc_type: string | null;
    invoice_date: string | null;
    gross_total: number | null;
    net_total: number | null;
    tax_payable: number | null;
    cliente_nome: string | null;
    cliente_nif: string | null;
    invoice_status: string | null;
    created_at: string;
    pdf_url: string | null;
  };
  const [invoicesList, setInvoicesList] = useState<SchoolInvoiceItem[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [downloadingInvId, setDownloadingInvId] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    if (!schoolId) return;
    setInvoicesLoading(true);
    try {
      const { data, error } = await supabase
        .from("invoices")
        .select("id, document_number, doc_type, invoice_date, gross_total, net_total, tax_payable, cliente_nome, cliente_nif, invoice_status, created_at, pdf_url")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false });
      if (!error && data) {
        setInvoicesList(data as SchoolInvoiceItem[]);
      }
    } finally {
      setInvoicesLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    if (schoolId) {
      void loadInvoices();
    }
  }, [schoolId, loadInvoices]);

  const handleDownloadInvoice = async (invId: string, docNum?: string | null) => {
    setDownloadingInvId(invId);
    try {
      await downloadFiscalInvoicePdfById(invId);
      toast({
        title: "PDF descarregado",
        description: docNum ? `Fatura ${docNum} transferida com sucesso.` : "Documento transferido com sucesso.",
      });
    } catch (e: unknown) {
      toast({
        title: "Erro ao descarregar PDF",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setDownloadingInvId(null);
    }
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

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;

    const [eRes, cRes, fRes, rRes] = await Promise.all([
      supabase.from("expenses").select("*, category:expense_categories(name, color)")
        .eq("school_id", sId).gte("expense_date", yearStart).lte("expense_date", yearEnd)
        .order("expense_date", { ascending: true }),
      supabase.from("expense_categories").select("*").eq("school_id", sId).order("name"),
      supabase.from("student_fees").select("amount_due, due_date, is_paid")
        .gte("due_date", yearStart).lte("due_date", yearEnd),
      (supabase as any).from("recurring_expenses")
        .select("*, category:expense_categories(name, color)")
        .eq("school_id", sId)
        .order("created_at", { ascending: false }),
    ]);

    if (eRes.error) toast({ title: t("toast.load_expenses_error"), description: eRes.error.message, variant: "destructive" });
    setExpenses((eRes.data ?? []) as Expense[]);
    setCategories((cRes.data ?? []) as Category[]);
    setRecurring(((rRes as any)?.data ?? []) as RecurringExpense[]);

    // Receitas (apenas propinas pagas) por mês + overdue
    const revMap: Record<number, number> = {};
    let overdue = 0;
    const today = new Date().toISOString().slice(0, 10);
    (fRes.data ?? []).forEach((f: { amount_due: number; due_date: string; is_paid: boolean | null }) => {
      const m = new Date(f.due_date).getMonth();
      if (f.is_paid) {
        revMap[m] = (revMap[m] ?? 0) + Number(f.amount_due);
      } else if (f.due_date < today) {
        overdue += Number(f.amount_due);
      }
    });
    setRevenueByMonth(revMap);
    setOverdueAmount(overdue);
    setLoading(false);
  };

  useEffect(() => { fetchAll(); /* eslint-disable-next-line */ }, [year]);

  const loadErpPayments = useCallback(async () => {
    if (!schoolId || !staffCanExportErp || native) {
      setErpPaymentLines([]);
      return;
    }
    setErpLoading(true);
    const { data, error } = await fetchValidatedPaymentsForErpYear(supabase, schoolId, year);
    if (error) {
      toast({ title: t("toast.load_payments_error"), description: error.message, variant: "destructive" });
      setErpLoading(false);
      return;
    }
    const rows = data ?? [];
    const studentMap = await resolveStudentsForPayments(supabase, rows);
    setErpPaymentLines(enrichErpPaymentsWithStudentNames(rows, studentMap));
    setErpLoading(false);
  }, [schoolId, year, staffCanExportErp, native, t]);

  useEffect(() => {
    loadErpPayments();
  }, [loadErpPayments]);

  const filteredErpPayments = useMemo(() => {
    if (erpExportFilter === "pending") {
      return erpPaymentLines.filter((p) => !p.erp_exported_at);
    }
    if (erpExportFilter === "exported") {
      return erpPaymentLines.filter((p) => !!p.erp_exported_at);
    }
    return erpPaymentLines;
  }, [erpPaymentLines, erpExportFilter]);

  const expensesPagination = useClientPagination(expenses, String(year));
  const recurringPagination = useClientPagination(recurring, "recurring");
  const categoriesPagination = useClientPagination(categories, "categories");
  const invoicesPagination = useClientPagination(invoicesList, "invoices");
  const erpPagination = useClientPagination(filteredErpPayments, [erpExportFilter, String(year)].join("|"));

  const exportPaymentsToErp = async () => {
    if (!schoolId || filteredErpPayments.length === 0) {
      toast({ title: t("toast.nothing_to_export"), description: t("toast.nothing_to_export_filter"), variant: "destructive" });
      return;
    }
    setErpExporting(true);
    const paymentsPayload = filteredErpPayments.map(({ studentName: _, ...row }) => row);
    const result = await runErpExcelExport({
      supabase,
      schoolId,
      payments: paymentsPayload,
      filenameYearSegment: year,
      markAsExported: true,
    });
    setErpExporting(false);
    if (result.empty) {
      toast({ title: t("toast.nothing_to_export"), variant: "destructive" });
      return;
    }
    if (result.exportMarkedError) {
      toast({ title: t("toast.export_mark_error"), description: result.exportMarkedError, variant: "destructive" });
      await loadErpPayments();
      return;
    }
    toast({
      title: t("toast.export_done"),
      description: t("toast.export_done_desc", { count: result.count }),
    });
    await loadErpPayments();
  };

  const expByMonth = useMemo(() => {
    const map: Record<number, number> = {};
    expenses.forEach((e) => {
      const m = new Date(e.expense_date).getMonth();
      map[m] = (map[m] ?? 0) + Number(e.amount);
    });
    return map;
  }, [expenses]);

  const chartData = useMemo(() => {
    return monthShort.map((label, i) => {
      const receita = revenueByMonth[i] ?? 0;
      const despesa = expByMonth[i] ?? 0;
      return {
        mes: label,
        [chartSeries.revenue]: receita,
        [chartSeries.expenses]: despesa,
        [chartSeries.profit]: receita - despesa,
      };
    });
  }, [revenueByMonth, expByMonth, monthShort, chartSeries]);

  const totals = useMemo(() => {
    const totalRev = Object.values(revenueByMonth).reduce((s, v) => s + v, 0);
    const totalExp = Object.values(expByMonth).reduce((s, v) => s + v, 0);
    return { totalRev, totalExp, profit: totalRev - totalExp };
  }, [revenueByMonth, expByMonth]);

  // Expense CRUD
  const openNewExp = () => {
    setEditingExp(null);
    setExpForm({
      description: "",
      amount: "0",
      expense_date: new Date().toISOString().slice(0, 10),
      category_id: "",
      payment_method: "",
      notes: "",
    });
    setReceiptFile(null);
    setExpDialog(true);
  };
  const openEditExp = (e: Expense) => {
    setEditingExp(e);
    setExpForm({
      description: e.description,
      amount: String(e.amount),
      expense_date: e.expense_date,
      category_id: e.category_id ?? "",
      payment_method: e.payment_method ?? "",
      notes: e.notes ?? "",
    });
    setReceiptFile(null);
    setExpDialog(true);
  };
  const saveExp = async () => {
    if (!schoolId) return;
    if (!expForm.description.trim()) { toast({ title: t("toast.description_required"), variant: "destructive" }); return; }

    let receiptUrl: string | undefined;
    if (receiptFile) {
      try {
        receiptUrl = await uploadFileToR2(receiptFile, { prefix: "expense-receipts" });
      } catch (e) {
        const msg = e instanceof R2UploadError ? e.message : e instanceof Error ? e.message : t("toast.receipt_upload_error");
        toast({ title: t("toast.receipt_upload_error"), description: msg, variant: "destructive" });
        return;
      }
    }

    const basePayload = {
      school_id: schoolId,
      description: expForm.description.trim(),
      amount: Number(expForm.amount) || 0,
      expense_date: expForm.expense_date,
      category_id: expForm.category_id || null,
      payment_method: expForm.payment_method.trim() || null,
      notes: expForm.notes.trim() || null,
      ...(receiptUrl !== undefined ? { receipt_url: receiptUrl } : {}),
    };

    let error;
    if (editingExp) {
      ({ error } = await supabase.from("expenses").update(basePayload).eq("id", editingExp.id));
    } else {
      const { data: { user } } = await supabase.auth.getUser();
      ({ error } = await supabase.from("expenses").insert({ ...basePayload, created_by: user?.id ?? null }));
    }
    if (error) { toast({ title: t("toast.save_error"), description: error.message, variant: "destructive" }); return; }
    toast({ title: editingExp ? t("toast.expense_updated") : t("toast.expense_created") });
    setExpDialog(false);
    fetchAll();
  };
  const confirmDeleteExp = async () => {
    if (!deleteExp) return;
    const { error } = await supabase.from("expenses").delete().eq("id", deleteExp);
    if (error) toast({ title: t("toast.delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: t("toast.expense_deleted") });
    setDeleteExp(null);
    fetchAll();
  };

  // Category CRUD
  const openNewCat = () => { setEditingCat(null); setCatForm({ name: "", color: "#6366f1" }); setCatDialog(true); };
  const openEditCat = (c: Category) => { setEditingCat(c); setCatForm({ name: c.name, color: c.color ?? "#6366f1" }); setCatDialog(true); };
  const saveCat = async () => {
    if (!schoolId || !catForm.name.trim()) { toast({ title: t("toast.name_required"), variant: "destructive" }); return; }
    const payload = { school_id: schoolId, name: catForm.name.trim(), color: catForm.color };
    const { error } = editingCat
      ? await supabase.from("expense_categories").update(payload).eq("id", editingCat.id)
      : await supabase.from("expense_categories").insert(payload);
    if (error) { toast({ title: t("toast.save_error"), description: error.message, variant: "destructive" }); return; }
    toast({ title: editingCat ? t("toast.category_updated") : t("toast.category_created") });
    setCatDialog(false);
    fetchAll();
  };
  const confirmDeleteCat = async () => {
    if (!deleteCat) return;
    const { error } = await supabase.from("expense_categories").delete().eq("id", deleteCat);
    if (error) toast({ title: t("toast.delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: t("toast.category_deleted") });
    setDeleteCat(null);
    fetchAll();
  };

  // Recurring expense CRUD
  const openNewRec = () => {
    setEditingRec(null);
    setRecForm({
      description: "",
      amount: "0",
      frequency: "mensal",
      start_date: new Date().toISOString().slice(0, 10),
      end_date: "",
      category_id: "",
      payment_method: "",
      notes: "",
      is_active: true,
    });
    setRecDialog(true);
  };
  const openEditRec = (r: RecurringExpense) => {
    setEditingRec(r);
    setRecForm({
      description: r.description,
      amount: String(r.amount),
      frequency: r.frequency,
      start_date: r.start_date,
      end_date: r.end_date ?? "",
      category_id: r.category_id ?? "",
      payment_method: r.payment_method ?? "",
      notes: r.notes ?? "",
      is_active: r.is_active,
    });
    setRecDialog(true);
  };
  const saveRec = async () => {
    if (!schoolId) return;
    if (!recForm.description.trim()) { toast({ title: t("toast.description_required"), variant: "destructive" }); return; }
    const payload: Record<string, unknown> = {
      school_id: schoolId,
      description: recForm.description.trim(),
      amount: Number(recForm.amount) || 0,
      frequency: recForm.frequency,
      start_date: recForm.start_date,
      end_date: recForm.end_date || null,
      category_id: recForm.category_id || null,
      payment_method: recForm.payment_method.trim() || null,
      notes: recForm.notes.trim() || null,
      is_active: recForm.is_active,
    };
    let savedId: string | null = editingRec?.id ?? null;
    if (editingRec) {
      const { error } = await (supabase as any).from("recurring_expenses").update(payload).eq("id", editingRec.id);
      if (error) { toast({ title: t("toast.save_error"), description: error.message, variant: "destructive" }); return; }
    } else {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await (supabase as any).from("recurring_expenses")
        .insert({ ...payload, created_by: user?.id ?? null })
        .select("id")
        .single();
      if (error) { toast({ title: t("toast.save_error"), description: error.message, variant: "destructive" }); return; }
      savedId = data?.id ?? null;
    }
    // Gerar automaticamente as ocorrências até final do ano em curso (+12 meses)
    if (savedId && recForm.is_active) {
      await (supabase as any).rpc("generate_recurring_expense_occurrences", { _recurring_id: savedId });
    }
    toast({
      title: editingRec ? t("toast.recurring_updated") : t("toast.recurring_created"),
      description: t("toast.recurring_auto_generated"),
    });
    setRecDialog(false);
    fetchAll();
  };
  const confirmDeleteRec = async () => {
    if (!deleteRec) return;
    const { error } = await (supabase as any).from("recurring_expenses").delete().eq("id", deleteRec);
    if (error) toast({ title: t("toast.delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: t("toast.recurring_deleted"), description: t("toast.recurring_deleted_kept") });
    setDeleteRec(null);
    fetchAll();
  };
  const toggleRecActive = async (r: RecurringExpense) => {
    const { error } = await (supabase as any).from("recurring_expenses")
      .update({ is_active: !r.is_active }).eq("id", r.id);
    if (error) { toast({ title: t("toast.error"), description: error.message, variant: "destructive" }); return; }
    toast({ title: r.is_active ? t("toast.recurring_paused") : t("toast.recurring_activated") });
    fetchAll();
  };
  const generateNow = async (r: RecurringExpense) => {
    setGeneratingId(r.id);
    const { data, error } = await (supabase as any).rpc("generate_recurring_expense_occurrences", { _recurring_id: r.id });
    setGeneratingId(null);
    if (error) { toast({ title: t("toast.error"), description: error.message, variant: "destructive" }); return; }
    toast({ title: t("toast.occurrences_generated"), description: t("toast.occurrences_generated_desc", { count: data ?? 0 }) });
    fetchAll();
  };

  const downloadReceipt = async (path: string) => {
    try {
      await openFileUrl(path, "expense-receipts");
    } catch (e) {
      toast({
        title: t("toast.error"),
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-sm">{t("year_label")}</Label>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="w-[120px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[year + 1, year, year - 1, year - 2].map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* KPIs */}
        <div className={cn(native ? "grid grid-cols-2 gap-4" : "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4")}>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("kpi.total_revenue")}</CardTitle>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{fmtAOA(totals.totalRev)}</p>
              <p className="text-xs text-muted-foreground">{t("kpi.paid_tuition_hint")}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("kpi.total_expense")}</CardTitle>
              <TrendingDown className="h-4 w-4 text-rose-600" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{fmtAOA(totals.totalExp)}</p>
              <p className="text-xs text-muted-foreground">{t("kpi.records_count", { count: expenses.length })}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("kpi.net_profit")}</CardTitle>
              <Wallet className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className={`text-2xl font-bold ${totals.profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{fmtAOA(totals.profit)}</p>
              <p className="text-xs text-muted-foreground">{t("kpi.in_year")}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t("kpi.overdue_tuition")}</CardTitle>
              <AlertCircle className="h-4 w-4 text-amber-600" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{fmtAOA(overdueAmount)}</p>
              <p className="text-xs text-muted-foreground">{t("kpi.to_collect")}</p>
            </CardContent>
          </Card>
        </div>

        {/* CHARTS */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>{t("chart.revenue_vs_expenses")}</CardTitle></CardHeader>
            <CardContent>
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="mes" className="text-xs" />
                    <YAxis className="text-xs" tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
                    <Tooltip formatter={(v: number) => fmtAOA(v)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
                    <Legend />
                    <Bar dataKey={chartSeries.revenue} fill="hsl(142 71% 45%)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey={chartSeries.expenses} fill="hsl(0 72% 51%)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{t("chart.annual_profit")}</CardTitle></CardHeader>
            <CardContent>
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="mes" className="text-xs" />
                    <YAxis className="text-xs" tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} />
                    <Tooltip formatter={(v: number) => fmtAOA(v)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
                    <Line type="monotone" dataKey={chartSeries.profit} stroke="hsl(var(--primary))" strokeWidth={3} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="expenses" className="w-full">
          <TabsList className="flex h-auto flex-wrap gap-1">
            <TabsTrigger value="expenses">{t("tabs.expenses")}</TabsTrigger>
            <TabsTrigger value="recurring">{t("tabs.recurring")}</TabsTrigger>
            <TabsTrigger value="categories">{t("tabs.categories")}</TabsTrigger>
            <TabsTrigger value="invoices" className="gap-1.5">
              <Receipt className="h-3.5 w-3.5" /> Faturas Emitidas (AGT)
            </TabsTrigger>
            {staffCanExportErp && !native && (
              <TabsTrigger value="erp-payments" className="gap-1.5">
                <FileSpreadsheet className="h-3.5 w-3.5" /> {t("tabs.erp_payments")}
              </TabsTrigger>
            )}
            {staffCanExportSaft && (
              <TabsTrigger value="saft" className="gap-1.5">
                <FileText className="h-3.5 w-3.5" /> {t("tabs.saft")}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="expenses" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>{t("expenses.title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{year}</p>
                </div>
                <Button onClick={openNewExp} size="sm" className="gap-2"><Plus className="h-4 w-4" /> {t("expenses.new")}</Button>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : expenses.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{t("expenses.empty")}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2">{t("expenses.col_date")}</th>
                          <th className="py-2 px-2">{t("expenses.col_description")}</th>
                          <th className="py-2 px-2">{t("expenses.col_category")}</th>
                          <th className="py-2 px-2">{t("expenses.col_amount")}</th>
                          <th className="py-2 px-2">{t("expenses.col_receipt")}</th>
                          <th className="py-2 px-2 text-right">{t("expenses.col_actions")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expensesPagination.paged.map((e) => (
                          <tr key={e.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2">{new Date(e.expense_date).toLocaleDateString("pt-PT")}</td>
                            <td className="py-2 px-2 font-medium">{e.description}</td>
                            <td className="py-2 px-2">
                              {e.category ? (
                                <span className="inline-flex items-center gap-1.5 text-xs">
                                  <span className="h-2 w-2 rounded-full" style={{ background: e.category.color ?? "#6366f1" }} />
                                  {e.category.name}
                                </span>
                              ) : <span className="text-muted-foreground">{t("common.em_dash")}</span>}
                            </td>
                            <td className="py-2 px-2 font-semibold text-rose-600">{fmtAOA(Number(e.amount))}</td>
                            <td className="py-2 px-2">
                              {e.receipt_url ? (
                                <Button variant="link" size="sm" className="p-0 h-auto" onClick={() => downloadReceipt(e.receipt_url!)}>{t("expenses.view_receipt")}</Button>
                              ) : <span className="text-muted-foreground">{t("common.em_dash")}</span>}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <Button size="icon" variant="ghost" onClick={() => openEditExp(e)}><Pencil className="h-4 w-4" /></Button>
                              <Button size="icon" variant="ghost" onClick={() => setDeleteExp(e.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {!loading && expenses.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={expensesPagination.pageFrom}
                    pageTo={expensesPagination.pageTo}
                    total={expenses.length}
                    currentPage={expensesPagination.page}
                    totalPages={expensesPagination.totalPages}
                    onPrev={expensesPagination.goPrev}
                    onNext={expensesPagination.goNext}
                    canPrev={expensesPagination.canPrev}
                    canNext={expensesPagination.canNext}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="recurring" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><Repeat className="h-5 w-5" /> {t("recurring.title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    {t("recurring.subtitle")}
                  </p>
                </div>
                <Button onClick={openNewRec} size="sm" className="gap-2"><Plus className="h-4 w-4" /> {t("recurring.new")}</Button>
              </CardHeader>
              <CardContent>
                {recurring.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{t("recurring.empty")}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2 px-2">{t("recurring.col_description")}</th>
                          <th className="py-2 px-2">{t("recurring.col_category")}</th>
                          <th className="py-2 px-2">{t("recurring.col_frequency")}</th>
                          <th className="py-2 px-2">{t("recurring.col_amount")}</th>
                          <th className="py-2 px-2">{t("recurring.col_start")}</th>
                          <th className="py-2 px-2">{t("recurring.col_end")}</th>
                          <th className="py-2 px-2">{t("recurring.col_status")}</th>
                          <th className="py-2 px-2 text-right">{t("recurring.col_actions")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recurringPagination.paged.map((r) => (
                          <tr key={r.id} className="border-b hover:bg-muted/30">
                            <td className="py-2 px-2 font-medium">{r.description}</td>
                            <td className="py-2 px-2">
                              {r.category ? (
                                <span className="inline-flex items-center gap-1.5 text-xs">
                                  <span className="h-2 w-2 rounded-full" style={{ background: r.category.color ?? "#6366f1" }} />
                                  {r.category.name}
                                </span>
                              ) : <span className="text-muted-foreground">{t("common.em_dash")}</span>}
                            </td>
                            <td className="py-2 px-2">
                              <Badge variant="secondary">{FREQ_LABEL[r.frequency]}</Badge>
                            </td>
                            <td className="py-2 px-2 font-semibold text-rose-600">{fmtAOA(Number(r.amount))}</td>
                            <td className="py-2 px-2">{new Date(r.start_date).toLocaleDateString("pt-PT")}</td>
                            <td className="py-2 px-2">{r.end_date ? new Date(r.end_date).toLocaleDateString("pt-PT") : <span className="text-muted-foreground">{t("recurring.end_indefinite")}</span>}</td>
                            <td className="py-2 px-2">
                              <Badge variant={r.is_active ? "default" : "outline"}>{r.is_active ? t("recurring.status_active") : t("recurring.status_paused")}</Badge>
                            </td>
                            <td className="py-2 px-2 text-right">
                              <Button
                                size="icon"
                                variant="ghost"
                                title={t("recurring.generate_title")}
                                onClick={() => generateNow(r)}
                                disabled={generatingId === r.id}
                              >
                                {generatingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                              </Button>
                              <Button size="icon" variant="ghost" title={r.is_active ? t("recurring.pause_title") : t("recurring.activate_title")} onClick={() => toggleRecActive(r)}>
                                <Power className={`h-4 w-4 ${r.is_active ? "text-emerald-600" : "text-muted-foreground"}`} />
                              </Button>
                              <Button size="icon" variant="ghost" onClick={() => openEditRec(r)}><Pencil className="h-4 w-4" /></Button>
                              <Button size="icon" variant="ghost" onClick={() => setDeleteRec(r.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {recurring.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={recurringPagination.pageFrom}
                    pageTo={recurringPagination.pageTo}
                    total={recurring.length}
                    currentPage={recurringPagination.page}
                    totalPages={recurringPagination.totalPages}
                    onPrev={recurringPagination.goPrev}
                    onNext={recurringPagination.goNext}
                    canPrev={recurringPagination.canPrev}
                    canNext={recurringPagination.canNext}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="categories" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>{t("categories.title")}</CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">{t("categories.subtitle")}</p>
                </div>
                <Button onClick={openNewCat} size="sm" className="gap-2"><Plus className="h-4 w-4" /> {t("categories.new")}</Button>
              </CardHeader>
              <CardContent>
                {categories.length === 0 ? (
                  <p className="text-center py-10 text-muted-foreground">{t("categories.empty")}</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {categoriesPagination.paged.map((c) => (
                      <div key={c.id} className="flex items-center justify-between rounded-lg border p-3">
                        <div className="flex items-center gap-3">
                          <span className="h-4 w-4 rounded-full" style={{ background: c.color ?? "#6366f1" }} />
                          <span className="font-medium">{c.name}</span>
                        </div>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" onClick={() => openEditCat(c)}><Pencil className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" onClick={() => setDeleteCat(c.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {categories.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={categoriesPagination.pageFrom}
                    pageTo={categoriesPagination.pageTo}
                    total={categories.length}
                    currentPage={categoriesPagination.page}
                    totalPages={categoriesPagination.totalPages}
                    onPrev={categoriesPagination.goPrev}
                    onNext={categoriesPagination.goNext}
                    canPrev={categoriesPagination.canPrev}
                    canNext={categoriesPagination.canNext}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="invoices" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Receipt className="h-5 w-5 text-primary" /> Faturas Emitidas (AGT)
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Documentos fiscais certificados pela AGT emitidos com QR Code oficial e numeração sequencial EDK.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={invoicesLoading}
                  onClick={() => void loadInvoices()}
                >
                  <RefreshCw className={cn("h-4 w-4", invoicesLoading && "animate-spin")} />
                  Atualizar
                </Button>
              </CardHeader>
              <CardContent>
                {invoicesLoading ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : invoicesList.length === 0 ? (
                  <div className="py-12 text-center">
                    <Receipt className="mx-auto h-12 w-12 text-muted-foreground/40 mb-3" />
                    <p className="text-base font-medium">Nenhuma fatura emitida ainda</p>
                    <p className="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
                      As faturas são geradas automaticamente quando valida pagamentos de propinas na página de Propinas, ou pode clicar em &quot;Emitir FT&quot; em qualquer cobrança paga.
                    </p>
                    <div className="mt-4">
                      <Link to="/propinas">
                        <Button size="sm" variant="outline">
                          Ir para Lista de Propinas
                        </Button>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2.5 px-3">Documento</th>
                          <th className="py-2.5 px-3">Data</th>
                          <th className="py-2.5 px-3">Cliente / Adquirente</th>
                          <th className="py-2.5 px-3">NIF</th>
                          <th className="py-2.5 px-3 text-right">Total Ilíquido</th>
                          <th className="py-2.5 px-3 text-center">Estado</th>
                          <th className="py-2.5 px-3 text-right">PDF</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoicesPagination.paged.map((inv) => {
                          const isCancelled = inv.invoice_status === "A";
                          const isDownloading = downloadingInvId === inv.id;
                          return (
                            <tr key={inv.id} className="border-b hover:bg-muted/30 transition-colors">
                              <td className="py-3 px-3">
                                <span className="font-mono font-semibold text-primary">
                                  {inv.document_number || "FT"}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-muted-foreground whitespace-nowrap">
                                {inv.invoice_date
                                  ? new Date(inv.invoice_date).toLocaleDateString("pt-PT")
                                  : new Date(inv.created_at).toLocaleDateString("pt-PT")}
                              </td>
                              <td className="py-3 px-3 font-medium">
                                {inv.cliente_nome || "Consumidor Final"}
                              </td>
                              <td className="py-3 px-3 font-mono text-xs text-muted-foreground">
                                {inv.cliente_nif || "999999999"}
                              </td>
                              <td className="py-3 px-3 text-right font-semibold">
                                {fmtAOA(Number(inv.gross_total || 0))}
                              </td>
                              <td className="py-3 px-3 text-center">
                                {isCancelled ? (
                                  <Badge variant="outline" className="border-destructive text-destructive text-xs">
                                    Anulada
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-0 text-xs font-normal">
                                    Válida
                                  </Badge>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 gap-1.5 text-xs font-medium"
                                  disabled={isDownloading}
                                  onClick={() => void handleDownloadInvoice(inv.id, inv.document_number)}
                                  title="Descarregar PDF oficial da fatura AGT"
                                >
                                  {isDownloading ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileDown className="h-3.5 w-3.5 text-primary" />
                                  )}
                                  <span>Descarregar PDF</span>
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {!invoicesLoading && invoicesList.length > 0 && (
                  <ListPaginationFooter
                    pageFrom={invoicesPagination.pageFrom}
                    pageTo={invoicesPagination.pageTo}
                    total={invoicesList.length}
                    currentPage={invoicesPagination.page}
                    totalPages={invoicesPagination.totalPages}
                    onPrev={invoicesPagination.goPrev}
                    onNext={invoicesPagination.goNext}
                    canPrev={invoicesPagination.canPrev}
                    canNext={invoicesPagination.canNext}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {staffCanExportErp && !native && (
            <TabsContent value="erp-payments" className="space-y-4">
              <Card>
                <CardHeader className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <CardTitle>{t("erp.title")}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("erp.subtitle", { year })}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("erp.config_hint")}
                    </p>
                  </div>
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                    <Select value={erpExportFilter} onValueChange={(v) => setErpExportFilter(v as typeof erpExportFilter)}>
                      <SelectTrigger className="w-full sm:w-[220px]">
                        <SelectValue placeholder={t("erp.filter_placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("erp.filter_all")}</SelectItem>
                        <SelectItem value="pending">{t("erp.filter_pending")}</SelectItem>
                        <SelectItem value="exported">{t("erp.filter_exported")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      className="gap-2"
                      disabled={erpExporting || filteredErpPayments.length === 0}
                      onClick={exportPaymentsToErp}
                    >
                      {erpExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                      {t("erp.export_button")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {erpLoading ? (
                    <div className="flex justify-center py-12">
                      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                  ) : filteredErpPayments.length === 0 ? (
                    <p className="py-10 text-center text-muted-foreground">
                      {t("erp.empty")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b text-left text-muted-foreground">
                            <th className="py-2 px-2">{t("erp.col_date")}</th>
                            <th className="py-2 px-2">{t("erp.col_student")}</th>
                            <th className="py-2 px-2">{t("erp.col_amount")}</th>
                            <th className="py-2 px-2">{t("erp.col_method")}</th>
                            <th className="py-2 px-2">{t("erp.col_export_status")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {erpPagination.paged.map((p) => (
                            <tr key={p.id} className="border-b hover:bg-muted/30">
                              <td className="py-2 px-2 whitespace-nowrap font-mono text-xs">
                                {p.payment_date ? p.payment_date.slice(0, 10) : t("common.em_dash")}
                              </td>
                              <td className="py-2 px-2 font-medium">{p.studentName}</td>
                              <td className="py-2 px-2">{fmtAOA(Number(p.amount_paid))}</td>
                              <td className="py-2 px-2">{p.method ?? t("common.em_dash")}</td>
                              <td className="py-2 px-2">
                                {p.erp_exported_at ? (
                                  <Badge variant="secondary" className="font-normal">
                                    {t("erp.badge_exported")}{" "}
                                    {new Date(p.erp_exported_at).toLocaleString("pt-PT", {
                                      dateStyle: "short",
                                      timeStyle: "short",
                                    })}
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="border-amber-500/50 text-amber-800 dark:text-amber-200">
                                    {t("erp.badge_pending")}
                                  </Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {!erpLoading && filteredErpPayments.length > 0 && (
                    <ListPaginationFooter
                      pageFrom={erpPagination.pageFrom}
                      pageTo={erpPagination.pageTo}
                      total={filteredErpPayments.length}
                      currentPage={erpPagination.page}
                      totalPages={erpPagination.totalPages}
                      onPrev={erpPagination.goPrev}
                      onNext={erpPagination.goNext}
                      canPrev={erpPagination.canPrev}
                      canNext={erpPagination.canNext}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          )}
          {staffCanExportSaft && schoolId && (
            <TabsContent value="saft" className="space-y-4">
              <AgtFeV2SetupCard schoolId={schoolId} />
              <SaftExportCard schoolId={schoolId} />
            </TabsContent>
          )}
        </Tabs>
      </div>

      {/* EXPENSE DIALOG */}
      <Dialog open={expDialog} onOpenChange={setExpDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingExp ? t("expenses.dialog_edit") : t("expenses.dialog_new")}</DialogTitle>
            <DialogDescription>{t("expenses.dialog_desc")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{t("expenses.label_description")}</Label>
              <Input value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{t("expenses.label_amount")}</Label>
                <Input type="number" min="0" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label>{t("expenses.label_date")}</Label>
                <Input type="date" value={expForm.expense_date} onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{t("expenses.label_category")}</Label>
                <Select value={expForm.category_id || "_none"} onValueChange={(v) => setExpForm({ ...expForm, category_id: v === "_none" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder={t("expenses.no_category")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">{t("expenses.no_category")}</SelectItem>
                    {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t("expenses.label_payment_method")}</Label>
                <Input value={expForm.payment_method} onChange={(e) => setExpForm({ ...expForm, payment_method: e.target.value })} placeholder={t("expenses.payment_method_placeholder")} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{t("expenses.label_notes")}</Label>
              <Textarea rows={2} value={expForm.notes} onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>{t("expenses.label_receipt")}</Label>
              <Input type="file" accept="image/*,application/pdf" onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)} />
              {editingExp?.receipt_url && !receiptFile && (
                <p className="text-xs text-muted-foreground">{t("expenses.receipt_kept_hint")}</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExpDialog(false)}>{t("common.cancel")}</Button>
            <Button onClick={saveExp}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CATEGORY DIALOG */}
      <Dialog open={catDialog} onOpenChange={setCatDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingCat ? t("categories.dialog_edit") : t("categories.dialog_new")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{t("categories.label_name")}</Label>
              <Input value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder={t("categories.name_placeholder")} />
            </div>
            <div className="grid gap-2">
              <Label>{t("categories.label_color")}</Label>
              <Input type="color" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} className="h-10 w-20" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCatDialog(false)}>{t("common.cancel")}</Button>
            <Button onClick={saveCat}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteExp} onOpenChange={(o) => !o && setDeleteExp(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("expenses.delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("expenses.delete_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteExp}>{t("common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!deleteCat} onOpenChange={(o) => !o && setDeleteCat(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("categories.delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("categories.delete_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteCat}>{t("common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* RECURRING DIALOG */}
      <Dialog open={recDialog} onOpenChange={setRecDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingRec ? t("recurring.dialog_edit") : t("recurring.dialog_new")}</DialogTitle>
            <DialogDescription>
              {t("recurring.dialog_desc")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{t("expenses.label_description")}</Label>
              <Input
                value={recForm.description}
                onChange={(e) => setRecForm({ ...recForm, description: e.target.value })}
                placeholder={t("recurring.description_placeholder")}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{t("expenses.label_amount")}</Label>
                <Input type="number" min="0" value={recForm.amount}
                  onChange={(e) => setRecForm({ ...recForm, amount: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label>{t("recurring.label_frequency")}</Label>
                <Select value={recForm.frequency} onValueChange={(v) => setRecForm({ ...recForm, frequency: v as RecurringFrequency })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mensal">{t("frequency.mensal")}</SelectItem>
                    <SelectItem value="trimestral">{t("frequency.trimestral")}</SelectItem>
                    <SelectItem value="semestral">{t("frequency.semestral")}</SelectItem>
                    <SelectItem value="anual">{t("frequency.anual")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{t("recurring.label_start")}</Label>
                <Input type="date" value={recForm.start_date}
                  onChange={(e) => setRecForm({ ...recForm, start_date: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label>{t("recurring.label_end_optional")}</Label>
                <Input type="date" value={recForm.end_date}
                  onChange={(e) => setRecForm({ ...recForm, end_date: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{t("expenses.label_category")}</Label>
                <Select value={recForm.category_id || "_none"} onValueChange={(v) => setRecForm({ ...recForm, category_id: v === "_none" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder={t("expenses.no_category")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">{t("expenses.no_category")}</SelectItem>
                    {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t("expenses.label_payment_method")}</Label>
                <Input value={recForm.payment_method}
                  onChange={(e) => setRecForm({ ...recForm, payment_method: e.target.value })}
                  placeholder={t("expenses.payment_method_placeholder")} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{t("expenses.label_notes")}</Label>
              <Textarea rows={2} value={recForm.notes}
                onChange={(e) => setRecForm({ ...recForm, notes: e.target.value })} />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">{t("recurring.active_label")}</p>
                <p className="text-xs text-muted-foreground">{t("recurring.active_hint")}</p>
              </div>
              <Switch checked={recForm.is_active} onCheckedChange={(v) => setRecForm({ ...recForm, is_active: v })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecDialog(false)}>{t("common.cancel")}</Button>
            <Button onClick={saveRec}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteRec} onOpenChange={(o) => !o && setDeleteRec(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("recurring.delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("recurring.delete_desc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteRec}>{t("common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default Financas;