import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { supabase } from "@/integrations/supabase/client";
import { buildProformaInvoicePdf, type ProformaInvoicePdfInput } from "@/lib/fiscal/proformaInvoicePdf";
import { downloadFiscalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Download, FileText, FileCheck, Trash2, Receipt, Pencil } from "lucide-react";
import { toast } from "sonner";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { invokeCreditNote } from "@/lib/fiscal/invokeCreditNote";
import { downloadCreditNotePdfById } from "@/lib/fiscal/downloadCreditNotePdf";
import {
  CREDIT_NOTE_REASON_CODES,
  type CreditNoteReasonCode,
  resolveCreditNoteReasonText,
} from "@/lib/fiscal/creditNoteReasons";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { useUserRole } from "@/hooks/useUserRole";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";
import { useTranslation } from "react-i18next";

const CONSUMER_FALLBACK_NIF = "999999999";

/** Garante que o valor formatado termina com " Kz" (valores vindos da BD podem não ter o símbolo). */
const ensureKz = (val: string | null | undefined): string => {
  if (!val) return "0,00 Kz";
  const trimmed = val.trim();
  return trimmed.endsWith("Kz") ? trimmed : `${trimmed} Kz`;
};

/** Parseia valor numérico aceitando vírgula ou ponto como separador decimal */
function parseNum(raw: string): number {
  if (!raw || !raw.trim()) return 0;
  // Remove espaços (separador de milhares) e converte vírgula para ponto
  const normalized = raw.trim().replace(/\s/g, "").replace(",", ".");
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
}

type ClientType = "encarregado" | "aluno" | "empresa" | "outro";

const IVA_OPTIONS = [
  { value: "0", label: "Isento (M11)", code: "M11", reason: "Isenção no domínio da educação, Art. 12.º CIVA" },
  { value: "14", label: "14%", code: "", reason: "" },
  { value: "5", label: "5%", code: "", reason: "" },
  { value: "0_M04", label: "Não sujeito (M04)", code: "M04", reason: "Não sujeição nos termos do Art. 4.º CIVA" },
] as const;

type FormItem = {
  description: string;
  quantity: number;
  unitPrice: string;
  discount: string; // percentagem de desconto (ex: "10")
  ivaPct: string; // "0", "14", "5", "0_M04"
};

type ProformaRow = {
  id: string;
  document_number: string;
  issue_date: string;
  validity_days: number;
  client_name: string;
  client_lines: string[];
  client_nif: string | null;
  client_email: string | null;
  items: Array<{ description: string; quantity: number; unit_amount: string; total_amount: string; iva_pct?: string }>;
  subtotal: string;
  iva_percentage: number;
  iva_amount: string;
  total: string;
  currency: string;
  footer_note: string | null;
  hash_control: string | null;
  converted_invoice_id: string | null;
  created_at: string;
  created_by_id: string | null;
  school_id: string | null;
};

type PersonOption = { id: string; full_name: string; tax_id?: string | null };

const Orcamentos = () => {
  const { user } = useAuth();
  const { role } = useUserRole();
  const { canWrite } = useModuleAccess("orcamentos");
  const { t: tShared } = useTranslation("pages");
  const [rows, setRows] = useState<ProformaRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const { step, goTo, goNext, goBack } = useDialogSteps(dialogOpen);
  const stepCount = 3;
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState("Escola");
  const [schoolNif, setSchoolNif] = useState<string | null>(null);
  const [schoolAddress, setSchoolAddress] = useState<string | null>(null);
  const [schoolContactLines, setSchoolContactLines] = useState<string[]>([]);

  // Client type
  const [clientType, setClientType] = useState<ClientType>("encarregado");
  const [guardians, setGuardians] = useState<PersonOption[]>([]);
  const [students, setStudents] = useState<PersonOption[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState("");

  const [form, setForm] = useState({
    clientName: "",
    clientLines: "",
    clientNif: "",
    clientEmail: "",
    issueDate: new Date().toISOString().slice(0, 10),
    validityDays: "30",
    items: [{ description: "", quantity: 1, unitPrice: "", discount: "", ivaPct: "0" }] as FormItem[],
    currency: "AOA",
    /** Taxa de câmbio para Kz (ex: 850 = 1 USD = 850 Kz). Só usado quando currency ≠ AOA */
    exchangeRate: "",
    exchangeDate: new Date().toISOString().slice(0, 10),
    footerNote: "",
  });

  // Credit Note dialog
  const [creditNoteDialog, setCreditNoteDialog] = useState<{
    invoiceId: string;
    documentNumber: string;
    grossTotal: number;
    /** Itens parseados da FT original (carregados ao abrir diálogo) */
    items: Array<{ description: string; amount: number; ivaPct: string; taxLabel: string }>;
  } | null>(null);
  const [creditNoteReasonCode, setCreditNoteReasonCode] = useState<CreditNoteReasonCode>("data_error");
  const [creditNoteReasonOther, setCreditNoteReasonOther] = useState("");
  /** "all" = fatura total, ou índice do item específico */
  const [creditNoteItemSelection, setCreditNoteItemSelection] = useState<string>("all");
  const [creditNotePartialAmount, setCreditNotePartialAmount] = useState("");
  const [emittingCreditNote, setEmittingCreditNote] = useState(false);
  const [editingRow, setEditingRow] = useState<ProformaRow | null>(null);

  const reload = useCallback(async () => {
    if (!user?.id) return;
    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id")
        .eq("id", user.id)
        .maybeSingle();
      const sid = effectiveSchoolIdFromProfile(profile);
      setSchoolId(sid);

      if (!sid) { setRows([]); return; }

      const { data: sch } = await supabase
        .from("schools")
        .select("name, nif, address, phone, email")
        .eq("id", sid)
        .maybeSingle();
      if (sch) {
        setSchoolName(sch.name || "Escola");
        setSchoolNif(sch.nif || null);
        setSchoolAddress(sch.address || null);
        const lines: string[] = [];
        if ((sch as Record<string, unknown>).phone) lines.push(`Tel: ${(sch as Record<string, unknown>).phone}`);
        if ((sch as Record<string, unknown>).email) lines.push(`Email: ${(sch as Record<string, unknown>).email}`);
        setSchoolContactLines(lines);
      }

      // Load guardians and students for the school
      const guardiansRes = await supabase.from("profiles").select("id, full_name, tax_id").eq("school_id", sid).in("role", ["PARENT"]);
      const studentsRes = await supabase.from("students").select("id, full_name, tax_id").eq("school_id", sid);
      setGuardians((guardiansRes.data ?? []) as PersonOption[]);
      setStudents((studentsRes.data ?? []) as PersonOption[]);

      const { data, error } = await (supabase
        .from("proforma_invoices" as any)
        .select("*")
        .eq("school_id", sid)
        .order("created_at", { ascending: false }) as any);

      if (error) {
        if (error.message?.includes("school_id")) { setRows([]); return; }
        throw error;
      }
      setRows((data ?? []) as unknown as ProformaRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao carregar orçamentos");
    }
  }, [user?.id]);

  useEffect(() => { void reload(); }, [reload]);

  // When client type or person changes, update name/nif
  const handleClientTypeChange = (type: ClientType) => {
    setClientType(type);
    setSelectedPersonId("");
    if (type === "empresa" || type === "outro") {
      setForm((f) => ({ ...f, clientName: "", clientNif: "" }));
    }
  };

  const handlePersonSelect = (personId: string) => {
    setSelectedPersonId(personId);
    const list = clientType === "encarregado" ? guardians : students;
    const person = list.find((p) => p.id === personId);
    if (person) {
      setForm((f) => ({
        ...f,
        clientName: person.full_name || "",
        clientNif: person.tax_id?.trim() || "",
      }));
    }
  };

  const currencyLabel = form.currency === "AOA" ? "AKZ" : form.currency;

  // Calculate totals with per-item IVA and discount (regras AGT arredondamento)
  const totalsCalc = useMemo(() => {
    let subtotalBruto = 0;
    let totalDesconto = 0;
    let baseImponivel = 0;
    let totalIva = 0;
    const taxGroups: Record<string, { base: number; iva: number; pct: number; code: string; reason: string }> = {};

    for (const item of form.items) {
      const qty = item.quantity || 1;
      const unitPrice = parseNum(item.unitPrice) || 0;
      const discountPct = parseFloat(item.discount) || 0;

      // Passo 1: Valor bruto da linha
      const valorBruto = qty * unitPrice;
      subtotalBruto += valorBruto;

      // Passo 2: Desconto
      const desconto = valorBruto * (discountPct / 100);
      totalDesconto += desconto;

      // Passo 3: Base tributável (arredondada a 2 casas)
      const baseLinha = Math.round((valorBruto - desconto) * 100) / 100;
      baseImponivel += baseLinha;

      // Passo 4: IVA sobre a base arredondada
      const ivaOpt = IVA_OPTIONS.find((o) => o.value === item.ivaPct) ?? IVA_OPTIONS[0];
      const pct = item.ivaPct === "0_M04" ? 0 : (parseFloat(item.ivaPct) || 0);
      const ivaAmount = Math.round((baseLinha * pct / 100) * 100) / 100;
      totalIva += ivaAmount;

      const groupKey = item.ivaPct;
      if (!taxGroups[groupKey]) {
        taxGroups[groupKey] = { base: 0, iva: 0, pct, code: ivaOpt.code, reason: ivaOpt.reason };
      }
      taxGroups[groupKey].base += baseLinha;
      taxGroups[groupKey].iva += ivaAmount;
    }

    // Arredondamentos finais a 2 casas
    subtotalBruto = Math.round(subtotalBruto * 100) / 100;
    totalDesconto = Math.round(totalDesconto * 100) / 100;
    baseImponivel = Math.round(baseImponivel * 100) / 100;
    totalIva = Math.round(totalIva * 100) / 100;
    const total = Math.round((baseImponivel + totalIva) * 100) / 100;

    const fmt = (n: number) =>
      new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + " Kz";
    const fmtRaw = (n: number) =>
      new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

    return {
      subtotalBruto: fmt(subtotalBruto),
      totalDesconto: fmt(totalDesconto),
      baseImponivel: fmt(baseImponivel),
      baseImponivelNum: baseImponivel,
      subtotal: fmt(baseImponivel),
      iva: fmt(totalIva),
      ivaNum: totalIva,
      total: fmt(total),
      totalNum: total,
      hasDiscount: totalDesconto > 0,
      taxGroups,
      // Valores sem "Kz" para guardar na BD (parsing seguro na edge function)
      subtotalRaw: fmtRaw(baseImponivel),
      ivaRaw: fmtRaw(totalIva),
      totalRaw: fmtRaw(total),
    };
  }, [form.items]);

  const getNextDocNumber = async (): Promise<string> => {
    const year = new Date().getFullYear();
    // Usar prefixo com school para evitar colisão com orçamentos do Super Admin
    // Super Admin usa "PP 2026/X", escolas usam "PP 2026/S-X" (S = primeiros 4 chars do school_id)
    const schoolPrefix = schoolId ? schoolId.slice(0, 4).toUpperCase() : "GEN";
    const prefix = `PP ${year}/${schoolPrefix}-`;
    
    const { data } = await (supabase
      .from("proforma_invoices" as any)
      .select("document_number")
      .like("document_number", `${prefix}%`) as any);
    
    let maxSeq = 0;
    if (data && Array.isArray(data)) {
      for (const row of data) {
        const match = /-(\d+)$/.exec(row.document_number as string);
        if (match) {
          const n = parseInt(match[1], 10);
          if (n > maxSeq) maxSeq = n;
        }
      }
    }
    return `${prefix}${maxSeq + 1}`;
  };

  const handleAddItem = () => {
    setForm({ ...form, items: [...form.items, { description: "", quantity: 1, unitPrice: "", discount: "", ivaPct: "0" }] });
  };
  const handleRemoveItem = (idx: number) => {
    setForm({ ...form, items: form.items.filter((_, i) => i !== idx) });
  };
  const handleItemChange = (idx: number, key: string, value: string | number) => {
    const newItems = [...form.items];
    newItems[idx] = { ...newItems[idx], [key]: value };
    setForm({ ...form, items: newItems });
  };

  const startEdit = (row: ProformaRow) => {
    setEditingRow(row);
    setForm({
      clientName: row.client_name || "",
      clientLines: (row.client_lines || []).join("\n"),
      clientNif: row.client_nif || "",
      clientEmail: row.client_email || "",
      issueDate: row.issue_date || new Date().toISOString().slice(0, 10),
      validityDays: String(row.validity_days || 30),
      items: row.items.map((it) => ({
        description: it.description || "",
        quantity: it.quantity || 1,
        unitPrice: (it as { unit_price?: string }).unit_price || it.unit_amount || it.total_amount || "",
        discount: (it as { discount_pct?: string }).discount_pct || "0",
        ivaPct: String((it as { iva_pct?: string | number }).iva_pct ?? "0"),
      })),
      currency: row.currency || "AOA",
      exchangeRate: "",
      exchangeDate: new Date().toISOString().slice(0, 10),
      footerNote: row.footer_note || "",
    });
    setDialogOpen(true);
  };

  const validateQuoteStep = (from: number) => {
    if (from === 1) {
      if ((clientType === "encarregado" || clientType === "aluno") && !selectedPersonId) {
        toast.error(clientType === "encarregado" ? "Seleccione o encarregado" : "Seleccione o aluno");
        return false;
      }
      if (!form.clientName.trim()) {
        toast.error("Nome do cliente é obrigatório");
        return false;
      }
    }
    if (from === 2 && form.items.some((it) => !it.description.trim())) {
      toast.error("Todos os itens precisam de descrição");
      return false;
    }
    return true;
  };

  const handleCreateProforma = async () => {
    if (!validateQuoteStep(1) || !validateQuoteStep(2)) return;

    setBusy(true);
    try {
      const docNumber = editingRow ? editingRow.document_number : await getNextDocNumber();
      const resolvedNif = form.clientNif.trim() || CONSUMER_FALLBACK_NIF;
      const resolvedClientName = resolvedNif === CONSUMER_FALLBACK_NIF ? "Consumidor Final" : form.clientName.trim();
      const totalForSigning = (Math.round((totalsCalc.totalNum + Number.EPSILON) * 100) / 100).toFixed(2);

      let hashExtract: string | null = null;
      try {
        const { data: signData, error: signError } = await supabase.functions.invoke("sign-proforma", {
          body: { document_number: docNumber, issue_date: form.issueDate, total: totalForSigning },
        });
        if (!signError && signData?.hash_control) hashExtract = String(signData.hash_control).slice(0, 4).toUpperCase();
      } catch { /* continua sem hash */ }

      // Calcular IVA global (para compatibilidade com campo iva_percentage existente)
      let subtotalNum = 0;
      let totalIvaNum = 0;
      for (const item of form.items) {
        const qty = item.quantity || 1;
        const up = parseNum(item.unitPrice) || 0;
        const discPct = parseFloat(item.discount) || 0;
        const bruto = qty * up;
        const base = Math.round((bruto - bruto * discPct / 100) * 100) / 100;
        subtotalNum += base;
        const pct = item.ivaPct === "0_M04" ? 0 : (parseFloat(item.ivaPct) || 0);
        totalIvaNum += Math.round((base * pct / 100) * 100) / 100;
      }

      const pdfInput: ProformaInvoicePdfInput = {
        documentNumber: docNumber,
        issueDateYYYYMMDD: form.issueDate,
        validityDays: parseInt(form.validityDays) || 30,
        schoolName,
        schoolNif,
        schoolAddress,
        schoolContactLines,
        clientName: resolvedClientName,
        clientLines: form.clientLines.split("\n").map((l) => l.trim()).filter(Boolean),
        clientNif: resolvedNif,
        clientEmail: form.clientEmail.trim() || undefined,
        hashExtract,
        lineItems: form.items.map((it) => {
          const ivaOpt = IVA_OPTIONS.find((o) => o.value === it.ivaPct) ?? IVA_OPTIONS[0];
          const qty = parseInt(String(it.quantity)) || 1;
          const up = parseNum(it.unitPrice) || 0;
          const discPct = parseFloat(it.discount) || 0;
          const bruto = qty * up;
          const base = Math.round((bruto - bruto * discPct / 100) * 100) / 100;
          const pct = it.ivaPct === "0_M04" ? 0 : (parseFloat(it.ivaPct) || 0);
          const lineTotal = Math.round((base + base * pct / 100) * 100) / 100;
          const fmtNum = (n: number) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(n) + " Kz";
          const fmtTotal = (n: number) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + " Kz";
          return {
            description: it.description,
            quantity: qty,
            unitPriceFmt: fmtNum(up),
            discountPct: discPct > 0 ? `${discPct}%` : undefined,
            totalAmountFmt: fmtTotal(lineTotal),
            taxLabel: ivaOpt.label,
          };
        }),
        subtotalFmt: totalsCalc.subtotal,
        ivaPercentage: 0,
        ivaFmt: totalsCalc.iva,
        totalFmt: totalsCalc.total,
        taxSummary: Object.entries(totalsCalc.taxGroups).map(([key, g]) => {
          const label = IVA_OPTIONS.find((o) => o.value === key)?.label ?? key;
          const fmt = (n: number) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + " Kz";
          return { label, base: fmt(g.base), iva: fmt(g.iva) };
        }),
        currencyLabel,
        exchangeRate: form.currency !== "AOA" ? (parseFloat(form.exchangeRate) || undefined) : undefined,
        exchangeDate: form.currency !== "AOA" ? form.exchangeDate : undefined,
        subtotalKzFmt: form.currency !== "AOA" && parseFloat(form.exchangeRate) > 0
          ? new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.baseImponivelNum * parseFloat(form.exchangeRate)) + " Kz"
          : undefined,
        ivaKzFmt: form.currency !== "AOA" && parseFloat(form.exchangeRate) > 0
          ? new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.ivaNum * parseFloat(form.exchangeRate)) + " Kz"
          : undefined,
        totalKzFmt: form.currency !== "AOA" && parseFloat(form.exchangeRate) > 0
          ? new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.totalNum * parseFloat(form.exchangeRate)) + " Kz"
          : undefined,
        footerNote: form.footerNote.trim() || null,
      };

      const dbPayload = {
          issue_date: form.issueDate,
          validity_days: parseInt(form.validityDays) || 30,
          client_name: resolvedClientName,
          client_lines: form.clientLines.split("\n").map((l) => l.trim()).filter(Boolean),
          client_nif: resolvedNif,
          client_email: form.clientEmail.trim() || null,
          items: form.items.map((it) => ({
            description: it.description,
            quantity: parseInt(String(it.quantity)) || 1,
            unit_price: it.unitPrice,
            discount_pct: it.discount || "0",
            total_amount: String(Math.round(((parseInt(String(it.quantity)) || 1) * (parseNum(it.unitPrice) || 0) * (1 - (parseFloat(it.discount) || 0) / 100)) * 100) / 100),
            iva_pct: it.ivaPct,
          })),
          subtotal: totalsCalc.subtotalRaw,
          iva_percentage: 0,
          iva_amount: totalsCalc.ivaRaw,
          total: totalsCalc.totalRaw,
          currency: form.currency,
          footer_note: form.footerNote.trim() || null,
          hash_control: hashExtract,
      };

      if (editingRow) {
        // Update existing proforma
        const { error: updateError } = await (supabase
          .from("proforma_invoices" as any)
          .update(dbPayload)
          .eq("id", editingRow.id) as any);
        if (updateError) throw updateError;
      } else {
        // Insert new proforma
        const { error: insertError } = await (supabase
          .from("proforma_invoices" as any)
          .insert({
            ...dbPayload,
            document_number: docNumber,
            school_id: schoolId,
            created_by_id: user?.id,
          }) as any);
        if (insertError) throw insertError;
      }

      const pdf = buildProformaInvoicePdf(pdfInput);
      pdf.save(`${docNumber.replace(/\s+/g, "_")}.pdf`);

      toast.success(editingRow ? `Orçamento ${docNumber} actualizado!` : `Orçamento ${docNumber} criado!`);
      setDialogOpen(false);
      setEditingRow(null);
      setForm({
        clientName: "", clientLines: "", clientNif: "", clientEmail: "",
        issueDate: new Date().toISOString().slice(0, 10), validityDays: "30",
        items: [{ description: "", quantity: 1, unitPrice: "", discount: "", ivaPct: "0" }],
        currency: "AOA", exchangeRate: "", exchangeDate: new Date().toISOString().slice(0, 10), footerNote: "",
      });
      setClientType("encarregado");
      setSelectedPersonId("");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao criar orçamento");
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = (row: ProformaRow) => {
    const pdfInput: ProformaInvoicePdfInput = {
      documentNumber: row.document_number,
      issueDateYYYYMMDD: row.issue_date,
      validityDays: row.validity_days,
      schoolName,
      schoolNif,
      schoolAddress,
      schoolContactLines,
      clientName: row.client_name,
      clientLines: row.client_lines,
      clientNif: row.client_nif,
      clientEmail: row.client_email,
      lineItems: row.items.map((it) => {
        const ivaPct = String((it as { iva_pct?: string | number }).iva_pct ?? "0");
        const ivaOpt = IVA_OPTIONS.find((o) => o.value === ivaPct);
        const qty = it.quantity || 1;
        const unitPrice = parseFloat((it as { unit_price?: string }).unit_price || it.unit_amount || it.total_amount || "0") || 0;
        const base = qty * unitPrice;
        const pct = ivaPct === "0_M04" ? 0 : (parseFloat(ivaPct) || 0);
        const lineTotal = Math.round((base + base * pct / 100) * 100) / 100;
        const fmtUp = new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(unitPrice) + " Kz";
        const fmtTotal = new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(lineTotal) + " Kz";
        return {
          description: it.description,
          quantity: qty,
          unitPriceFmt: fmtUp,
          totalAmountFmt: fmtTotal,
          taxLabel: ivaOpt?.label ?? (ivaPct === "0" ? "Isento (M11)" : `${ivaPct}%`),
        };
      }),
      subtotalFmt: ensureKz(row.subtotal),
      ivaPercentage: row.iva_percentage,
      ivaFmt: ensureKz(row.iva_amount),
      totalFmt: ensureKz(row.total),
      currencyLabel: row.currency === "AOA" ? "AKZ" : row.currency,
      footerNote: row.footer_note,
      hashExtract: row.hash_control ?? null,
    };
    const pdf = buildProformaInvoicePdf(pdfInput);
    pdf.save(`${row.document_number.replace(/\s+/g, "_")}.pdf`);
  };

  const rowsList = useMemo(() => rows ?? [], [rows]);
  const { paged, pageFrom, pageTo, page, totalPages, goPrev, goNext: goNextPage, canPrev, canNext } =
    useClientPagination(rowsList, "orcamentos");

  const [convertingId, setConvertingId] = useState<string | null>(null);
  const convertToInvoice = async (row: ProformaRow) => {
    if (row.converted_invoice_id) { toast.info("Já convertida."); return; }
    if (!confirm(`Converter ${row.document_number} numa Fatura (FT)?`)) return;
    setConvertingId(row.id);
    try {
      const { data, error } = await supabase.functions.invoke("convert-proforma-to-invoice", {
        body: { proforma_id: row.id, school_id: schoolId },
      });
      if (error) throw error;
      const result = data as { ok?: boolean; error?: string; document_number?: string; invoice_id?: string };
      if (!result?.ok && result?.error) { toast.error(result.error); return; }
      toast.success(`Fatura ${result.document_number} gerada!`);
      reload();
      // Download automático do PDF da FT gerada
      if (result.invoice_id) {
        try {
          await downloadFiscalInvoicePdfById(result.invoice_id);
        } catch (pdfErr) {
          console.error("Download PDF FT:", pdfErr);
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao converter");
    } finally {
      setConvertingId(null);
    }
  };

  const confirmEmitCreditNote = async () => {
    if (!creditNoteDialog) return;
    let reasonText: string;
    try {
      reasonText = resolveCreditNoteReasonText(creditNoteReasonCode, creditNoteReasonOther);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Motivo inválido");
      return;
    }

    // Determinar valor parcial baseado na seleção de item ou input manual
    let partialAmount: number | undefined;
    let selectedItemDesc: string | undefined;

    if (creditNoteItemSelection !== "all" && creditNoteDialog.items.length > 1) {
      // Item específico seleccionado — usar sempre este item
      const idx = parseInt(creditNoteItemSelection, 10);
      const item = creditNoteDialog.items[idx];
      if (item) {
        selectedItemDesc = `${item.description}:${item.amount}:${item.ivaPct}`;
        // Se valor parcial manual preenchido, usar esse; senão usar valor do item
        if (creditNotePartialAmount.trim()) {
          partialAmount = parseFloat(creditNotePartialAmount.replace(/\s/g, "").replace(/\./g, "").replace(",", "."));
          if (isNaN(partialAmount) || partialAmount <= 0 || partialAmount > creditNoteDialog.grossTotal) {
            toast.error("Valor parcial inválido.");
            return;
          }
        } else {
          partialAmount = item.amount;
        }
      }
    } else if (creditNotePartialAmount.trim()) {
      // Nenhum item seleccionado mas valor parcial preenchido — tentar encontrar item pelo valor
      partialAmount = parseFloat(creditNotePartialAmount.replace(/\s/g, "").replace(/\./g, "").replace(",", "."));
      if (isNaN(partialAmount) || partialAmount <= 0 || partialAmount > creditNoteDialog.grossTotal) {
        toast.error("Valor parcial inválido.");
        return;
      }
      // Procurar item com valor correspondente
      const matchedItem = creditNoteDialog.items.find((it) => Math.abs(it.amount - partialAmount!) < 1);
      if (matchedItem) {
        selectedItemDesc = `${matchedItem.description}:${matchedItem.amount}:${matchedItem.ivaPct}`;
      }
    }
    // Se nem item nem valor parcial → fatura total (partialAmount = undefined, selectedItemDesc = undefined)

    setEmittingCreditNote(true);
    const fx = await invokeCreditNote(creditNoteDialog.invoiceId, reasonText, partialAmount, selectedItemDesc);
    setEmittingCreditNote(false);
    if (!fx.ok) { toast.error(fx.message ?? "Erro ao emitir NC."); return; }
    setCreditNoteDialog(null);
    setCreditNoteReasonOther("");
    setCreditNoteReasonCode("data_error");
    setCreditNoteItemSelection("all");
    setCreditNotePartialAmount("");
    toast.success(`Nota de Crédito ${fx.documentNumber} emitida!`);
    if (fx.creditNoteId) {
      try { await downloadCreditNotePdfById(fx.creditNoteId); } catch { /* não bloqueia */ }
    }
  };

  const canManage =
    canWrite && (role === "ADMIN" || role === "SUPER_ADMIN" || role === "DIRECTOR" || role === "TREASURER");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div className="flex justify-between items-center gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Orçamentos</h1>
            <p className="text-muted-foreground text-sm">Faturas pró-forma e orçamentos da escola</p>
          </div>
          {canManage && (
            <Dialog open={dialogOpen} onOpenChange={(v) => { setDialogOpen(v); if (!v) setEditingRow(null); }}>
              <DialogTrigger asChild>
                <Button className="gap-2"><Plus className="w-4 h-4" /> Novo Orçamento</Button>
              </DialogTrigger>
            <DialogContent className="flex max-h-[min(90dvh,48rem)] max-w-3xl flex-col overflow-hidden">
              <DialogHeader>
                <DialogTitle>{editingRow ? "Editar Orçamento" : "Novo Orçamento / Fatura Pró-Forma"}</DialogTitle>
                <DialogDescription>Crie um orçamento com múltiplas taxas de IVA por item.</DialogDescription>
              </DialogHeader>
              <DialogStepNav
                current={step}
                onSelect={(target) => goTo(target, validateQuoteStep)}
                steps={[
                  { label: "Cliente", hint: "Quem recebe o orçamento e a data." },
                  { label: "Itens", hint: "Serviços, quantidades e IVA." },
                  { label: "Resumo", hint: "Totais, impostos e nota final." },
                ]}
              />
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">

              {step === 1 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label>Tipo de Cliente</Label>
                  <Select value={clientType} onValueChange={(v) => handleClientTypeChange(v as ClientType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="encarregado">Encarregado</SelectItem>
                      <SelectItem value="aluno">Aluno</SelectItem>
                      <SelectItem value="empresa">Empresa</SelectItem>
                      <SelectItem value="outro">Outro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {(clientType === "encarregado" || clientType === "aluno") && (
                  <div>
                    <Label>{clientType === "encarregado" ? "Encarregado" : "Aluno"}</Label>
                    <Select value={selectedPersonId} onValueChange={handlePersonSelect}>
                      <SelectTrigger><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                      <SelectContent>
                        {(clientType === "encarregado" ? guardians : students).map((p) => (
                          <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {(clientType === "empresa" || clientType === "outro") && (
                  <div>
                    <Label>Nome *</Label>
                    <Input value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} placeholder="Nome da empresa ou pessoa" />
                  </div>
                )}

                <div>
                  <Label>NIF</Label>
                  <Input value={form.clientNif} onChange={(e) => setForm({ ...form, clientNif: e.target.value })} placeholder="001699891LA037" maxLength={14} />
                </div>

                <div>
                  <Label>Email</Label>
                  <Input type="email" value={form.clientEmail} onChange={(e) => setForm({ ...form, clientEmail: e.target.value })} />
                </div>

                <div className="md:col-span-2">
                  <Label>Morada</Label>
                  <Textarea value={form.clientLines} onChange={(e) => setForm({ ...form, clientLines: e.target.value })} rows={2} placeholder="Morada do cliente" />
                </div>

                <div>
                  <Label>Data de Emissão</Label>
                  <Input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
                </div>
                <div>
                  <Label>Validade (dias)</Label>
                  <Input type="number" value={form.validityDays} onChange={(e) => setForm({ ...form, validityDays: e.target.value })} min="1" />
                </div>
                <div>
                  <Label>Moeda</Label>
                  <Select value={form.currency} onValueChange={(v) => setForm({ ...form, currency: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AOA">AOA (Kz)</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                      <SelectItem value="EUR">EUR</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.currency !== "AOA" && (
                  <>
                    <div>
                      <Label>Taxa de Câmbio (1 {form.currency} = ? Kz)</Label>
                      <Input type="text" value={form.exchangeRate} onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })} placeholder="Ex: 850" />
                    </div>
                    <div>
                      <Label>Data do Câmbio (BNA)</Label>
                      <Input type="date" value={form.exchangeDate} onChange={(e) => setForm({ ...form, exchangeDate: e.target.value })} />
                    </div>
                  </>
                )}
              </div>
              )}

              {step === 2 && (
              <div>
                <div className="flex justify-between items-center mb-3">
                  <h3 className="font-semibold">Itens</h3>
                  <Button variant="outline" size="sm" onClick={handleAddItem}><Plus className="w-4 h-4 mr-1" /> Item</Button>
                </div>
                <div className="space-y-2">
                  {form.items.map((item, idx) => (
                    <div key={idx} className="flex gap-2 items-end bg-muted/30 p-2 rounded flex-wrap">
                      <div className="flex-1 min-w-[140px]">
                        <Label className="text-xs">Descrição</Label>
                        <Input value={item.description} onChange={(e) => handleItemChange(idx, "description", e.target.value)} placeholder="Serviço" />
                      </div>
                      <div className="w-14">
                        <Label className="text-xs">Qtd</Label>
                        <Input type="number" value={item.quantity} onChange={(e) => handleItemChange(idx, "quantity", parseInt(e.target.value) || 1)} min="1" />
                      </div>
                      <div className="w-24">
                        <Label className="text-xs">P. Unitário</Label>
                        <Input value={item.unitPrice} onChange={(e) => handleItemChange(idx, "unitPrice", e.target.value)} placeholder="0,0000" />
                      </div>
                      <div className="w-16">
                        <Label className="text-xs">Desc. %</Label>
                        <Input value={item.discount} onChange={(e) => handleItemChange(idx, "discount", e.target.value)} placeholder="0" />
                      </div>
                      <div className="w-24">
                        <Label className="text-xs">Total</Label>
                        <Input value={(() => {
                          const qty = item.quantity || 1;
                          const up = parseNum(item.unitPrice) || 0;
                          const disc = parseFloat(item.discount) || 0;
                          const bruto = qty * up;
                          return (Math.round((bruto - bruto * disc / 100) * 100) / 100).toFixed(2);
                        })()} readOnly className="bg-muted/50" />
                      </div>
                      <div className="w-32">
                        <Label className="text-xs">IVA</Label>
                        <Select value={item.ivaPct} onValueChange={(v) => handleItemChange(idx, "ivaPct", v)}>
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {IVA_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => handleRemoveItem(idx)} className="text-destructive"><Trash2 className="w-4 h-4" /></Button>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {step === 3 && (
              <>
              <div>
                <div className="bg-muted/50 p-3 rounded text-sm space-y-2">
                  {totalsCalc.hasDiscount && (
                    <div className="grid grid-cols-2 gap-2 text-xs border-b pb-2 mb-1">
                      <span>Subtotal Bruto:</span><span className="text-right">{totalsCalc.subtotalBruto} {currencyLabel}</span>
                      <span>Total Desconto:</span><span className="text-right">-{totalsCalc.totalDesconto} {currencyLabel}</span>
                      <span className="font-medium">Base Imponível:</span><span className="text-right font-medium">{totalsCalc.baseImponivel} {currencyLabel}</span>
                    </div>
                  )}
                  <p className="font-semibold text-xs uppercase text-muted-foreground">Resumo de Impostos</p>
                  <div className="grid grid-cols-4 gap-2 text-xs font-medium border-b pb-1">
                    <span>Taxa</span><span className="text-right">Base</span><span className="text-right">IVA</span><span className="text-right">Total</span>
                  </div>
                  {Object.entries(totalsCalc.taxGroups).map(([key, g]) => {
                    const label = IVA_OPTIONS.find((o) => o.value === key)?.label ?? key;
                    const fmt = (n: number) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
                    return (
                      <div key={key} className="grid grid-cols-4 gap-2 text-xs">
                        <span>{label}</span>
                        <span className="text-right">{fmt(g.base)}</span>
                        <span className="text-right">{fmt(g.iva)}</span>
                        <span className="text-right">{fmt(g.base + g.iva)}</span>
                      </div>
                    );
                  })}
                  <div className="grid grid-cols-4 gap-2 text-xs font-bold border-t pt-1">
                    <span>Total</span>
                    <span className="text-right">{totalsCalc.subtotal}</span>
                    <span className="text-right">{totalsCalc.iva}</span>
                    <span className="text-right">{totalsCalc.total} {currencyLabel}</span>
                  </div>
                  {form.currency !== "AOA" && parseFloat(form.exchangeRate) > 0 && (
                    <div className="border-t pt-2 mt-2 text-xs text-muted-foreground space-y-1">
                      <p className="font-medium">Equivalente em Kz (câmbio: {form.exchangeRate} Kz/{form.currency})</p>
                      <div className="flex justify-between">
                        <span>Subtotal:</span>
                        <span>{new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.baseImponivelNum * parseFloat(form.exchangeRate))} Kz</span>
                      </div>
                      <div className="flex justify-between">
                        <span>IVA:</span>
                        <span>{new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.ivaNum * parseFloat(form.exchangeRate))} Kz</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Total:</span>
                        <span>{new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalsCalc.totalNum * parseFloat(form.exchangeRate))} Kz</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <Label>Nota adicional (opcional)</Label>
                <Textarea value={form.footerNote} onChange={(e) => setForm({ ...form, footerNote: e.target.value })} rows={2} />
              </div>
              </>
              )}
              </div>
              <DialogStepFooter
                step={step}
                stepCount={stepCount}
                loading={busy}
                onCancel={() => setDialogOpen(false)}
                onBack={goBack}
                onContinue={() => (step === stepCount ? void handleCreateProforma() : goNext(stepCount, validateQuoteStep))}
                cancelLabel="Cancelar"
                backLabel={tShared("shared.back")}
                continueLabel={tShared("shared.continue")}
                submitLabel={editingRow ? "Guardar Alterações" : "Criar Orçamento"}
                savingLabel="A guardar..."
              />
            </DialogContent>
          </Dialog>
          )}
        </div>
        <FinanceiroSubnav />
      </div>

      {/* List */}
      {!rows ? (
        <div className="text-center py-12"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>
      ) : rows.length === 0 ? (
        <Card className="p-12 text-center">
          <FileText className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">Nenhum orçamento criado</p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {paged.map((row) => (
            <Card key={row.id} className="p-4">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <h3 className="font-semibold">{row.document_number}</h3>
                  <p className="text-sm text-muted-foreground">{row.client_name}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {new Date(row.issue_date).toLocaleDateString("pt-PT")} · Validade: {row.validity_days} dias
                  </p>
                  <p className="font-bold text-primary mt-1">{row.total} {row.currency === "AOA" ? "AKZ" : row.currency}</p>
                </div>
                <div className="flex gap-2 flex-wrap justify-end items-center">
                  {row.converted_invoice_id && (
                    <span className="text-xs text-green-600 font-medium">✓ Convertida</span>
                  )}
                  <Button variant="outline" size="sm" onClick={() => downloadPdf(row)} className="gap-1">
                    <Download className="w-4 h-4" /> PDF
                  </Button>
                  {canManage && !row.converted_invoice_id && (
                    <Button variant="outline" size="sm" onClick={() => startEdit(row)} className="gap-1">
                      <Pencil className="w-4 h-4" /> Editar
                    </Button>
                  )}
                  {canManage && !row.converted_invoice_id && (
                    <Button size="sm" onClick={() => convertToInvoice(row)} disabled={convertingId === row.id} className="gap-1">
                      {convertingId === row.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4" />}
                      Converter em FT
                    </Button>
                  )}
                  {row.converted_invoice_id && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => void downloadFiscalInvoicePdfById(row.converted_invoice_id!)} className="gap-1" title="Descarregar Fatura">
                        <Download className="w-4 h-4" /> FT
                      </Button>
                      {canManage && (
                        <Button variant="outline" size="sm" onClick={async () => {
                          const totalNum = parseFloat(row.total.replace(/\s/g, "").replace(/\./g, "").replace(",", ".")) || 0;
                          // Carregar itens da FT para seleção
                          let items: Array<{ description: string; amount: number; ivaPct: string; taxLabel: string }> = [];
                          const { data: ft } = await supabase.from("invoices").select("line_description").eq("id", row.converted_invoice_id!).maybeSingle();
                          if (ft?.line_description) {
                            const parts = ft.line_description.split(";").map((s: string) => s.trim()).filter(Boolean);
                            for (const part of parts) {
                              const m = /^(.+):(\d[\d\s.,]*):(\d+(?:_M\d+)?)$/.exec(part);
                              if (m) {
                                const amount = parseFloat(m[2].replace(/\s/g, "").replace(",", ".")) || 0;
                                const ivaPct = m[3].trim();
                                const taxLabel = ivaPct === "0" ? "Isento (M11)" : ivaPct === "0_M04" ? "Não sujeito (M04)" : `${ivaPct}%`;
                                items.push({ description: m[1].trim(), amount, ivaPct, taxLabel });
                              }
                            }
                          }
                          setCreditNoteItemSelection("all");
                          setCreditNoteDialog({ invoiceId: row.converted_invoice_id!, documentNumber: row.document_number, grossTotal: totalNum, items });
                        }} className="gap-1" title="Emitir Nota de Crédito">
                          <Receipt className="w-4 h-4" /> NC
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
          <Card className="overflow-hidden">
            <ListPaginationFooter
              pageFrom={pageFrom}
              pageTo={pageTo}
              total={rowsList.length}
              currentPage={page}
              totalPages={totalPages}
              onPrev={goPrev}
              onNext={goNextPage}
              canPrev={canPrev}
              canNext={canNext}
              disabled={busy}
            />
          </Card>
        </div>
      )}

      {/* Credit Note Dialog */}
      <Dialog open={!!creditNoteDialog} onOpenChange={(o) => { if (!o && !emittingCreditNote) { setCreditNoteDialog(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Emitir Nota de Crédito</DialogTitle>
            <DialogDescription>A NC retifica a fatura de {creditNoteDialog?.documentNumber ?? "—"} sem apagar o documento original.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>Motivo da retificação</Label>
              <Select value={creditNoteReasonCode} onValueChange={(v) => setCreditNoteReasonCode(v as CreditNoteReasonCode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CREDIT_NOTE_REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {code === "data_error" ? "Erro de digitação nos dados" : code === "value_error" ? "Erro no valor cobrado" : code === "enrollment_cancellation" ? "Desistência de matrícula" : code === "commercial_discount" ? "Desconto comercial concedido" : code === "service_not_provided" ? "Serviço não prestado" : code === "duplicate_charge" ? "Cobrança duplicada" : "Outro motivo"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {creditNoteReasonCode === "other" && (
              <div className="grid gap-2">
                <Label>Descreva o motivo</Label>
                <Textarea rows={3} value={creditNoteReasonOther} onChange={(e) => setCreditNoteReasonOther(e.target.value)} placeholder="Mínimo 6 caracteres…" />
              </div>
            )}
            {/* Seleção de item a creditar */}
            {creditNoteDialog && creditNoteDialog.items.length > 1 && (
              <div className="grid gap-2">
                <Label>Item a creditar</Label>
                <Select value={creditNoteItemSelection} onValueChange={setCreditNoteItemSelection}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Fatura total (todos os itens)</SelectItem>
                    {creditNoteDialog.items.map((item, idx) => (
                      <SelectItem key={idx} value={String(idx)}>
                        {item.description} — {new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2 }).format(item.amount)} Kz ({item.taxLabel})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Selecione "Fatura total" para anular todos os itens, ou escolha um item específico para crédito parcial.
                </p>
              </div>
            )}
            <div className="grid gap-2">
              <Label>Valor parcial (opcional)</Label>
              <Input type="text" value={creditNotePartialAmount} onChange={(e) => setCreditNotePartialAmount(e.target.value)} placeholder="Deixe vazio para usar o valor do item seleccionado" />
              <p className="text-xs text-muted-foreground">Preencha apenas se quiser creditar um valor diferente do item completo.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={emittingCreditNote} onClick={() => setCreditNoteDialog(null)}>Cancelar</Button>
            <Button disabled={emittingCreditNote} onClick={() => void confirmEmitCreditNote()}>
              {emittingCreditNote ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Receipt className="w-4 h-4 mr-2" />}
              Emitir NC
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Orcamentos;
