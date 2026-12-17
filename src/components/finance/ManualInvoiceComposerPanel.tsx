import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Loader2,
  Plus,
  Trash2,
  Send,
  FileText,
  ListChecks,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { BillingEngineService, type BillingLineItemInput } from "@/lib/fiscal/services/billingEngineService";
import { submitInvoiceToAgtFe } from "@/lib/fiscal/feSubmitGate";
import { downloadFiscalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { EDUCATIONAL_TAX_RULES, type EducationalServiceCategory } from "@/lib/fiscal/educationalTaxRules";
import {
  checkoutBillingItems,
  invoiceBillingItemsLater,
  listPendingBillingItems,
  type BillingLedgerTender,
} from "@/lib/fiscal/billingLedgerService";
import { issueAdvanceInvoice } from "@/lib/fiscal/processStudentPayment";
import { getStudentCreditBalance } from "@/lib/fiscal/studentCreditService";

const ALL_CLASSES = "__ALL__";

function mapPaymentToTender(method: string): BillingLedgerTender["method"] {
  const m = method.toLowerCase();
  if (m.includes("tpa")) return "tpa";
  if (m.includes("transf")) return "transferencia";
  if (m.includes("multi")) return "multicaixa";
  if (m.includes("numer")) return "numerario";
  return "outro";
}

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 2 }).format(n || 0);

const LINKABLE_MODULES = new Set([
  "tuition",
  "extracurricular",
  "transport",
  "meal",
  "event",
  "enrollment",
]);

const MODULE_LABEL: Record<string, string> = {
  tuition: "Propina",
  extracurricular: "Extracurricular",
  transport: "Transporte",
  meal: "Refeição",
  event: "Evento",
  enrollment: "Matrícula",
};

const WIZARD_STEPS = [
  { id: 1 as const, title: "Tipo", hint: "O que pretende faturar?" },
  { id: 2 as const, title: "Cliente", hint: "Quem é o adquirente?" },
  { id: 3 as const, title: "Itens", hint: "O que entra na fatura?" },
  { id: 4 as const, title: "Emitir", hint: "Confirme e emita o documento." },
];

type WizardStep = 1 | 2 | 3 | 4;

type StudentLite = {
  id: string;
  full_name: string;
  parent_id: string | null;
  tax_id: string | null;
  classroom_id: string | null;
  classroom?: { name: string | null; academic_year_id?: string | null } | null;
};

type ClassroomLite = { id: string; name: string };

type PendingCharge = {
  id: string;
  student_id: string;
  guardian_id: string | null;
  source_module: string;
  description: string;
  due_date: string;
  total_amount: number;
  student?: { full_name: string } | null;
};

type ComposerLine = {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxPreset: EducationalServiceCategory;
};

type EmitMode = "charges" | "manual";

function emptyLine(): ComposerLine {
  return {
    key: crypto.randomUUID(),
    description: "",
    quantity: "1",
    unitPrice: "",
    discount: "0",
    taxPreset: "outro",
  };
}

function lineToBilling(l: ComposerLine): BillingLineItemInput | null {
  const qty = Number(l.quantity);
  const unit = Number(l.unitPrice);
  const discount = Number(l.discount) || 0;
  if (!l.description.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unit) || unit < 0) {
    return null;
  }
  const rule = EDUCATIONAL_TAX_RULES[l.taxPreset] || EDUCATIONAL_TAX_RULES.outro;
  return {
    itemType:
      l.taxPreset === "propina"
        ? "PROPINA"
        : l.taxPreset === "transporte"
          ? "TRANSPORTE"
          : l.taxPreset === "refeicao"
            ? "REFEICAO"
            : l.taxPreset === "extracurricular"
              ? "EXTRACURRICULAR"
              : l.taxPreset === "matricula"
                ? "MATRICULA"
                : "OUTRO",
    description: l.description.trim(),
    quantity: qty,
    unitPrice: unit,
    discountAmount: discount,
    taxPercentage: rule.defaultTaxPercentage,
    taxCode: rule.taxCode,
    taxExemptionCode: rule.taxExemptionCode,
    taxExemptionReason: rule.taxExemptionReason,
  };
}

/** Assistente em 4 passos para emitir FR/FT (cobranças em aberto ou serviço avulso). */
export function ManualInvoiceComposerPanel() {
  const { selectedYearId } = useAcademicYear();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomLite[]>([]);
  const [studentId, setStudentId] = useState("");
  /** Multi-selecção no modo cobranças (ex.: irmãos do mesmo encarregado). */
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [classroomFilter, setClassroomFilter] = useState(ALL_CLASSES);
  const [studentSearch, setStudentSearch] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteNif, setClienteNif] = useState("999999999");
  const [emitMode, setEmitMode] = useState<EmitMode>("charges");
  const [docMode, setDocMode] = useState<"FR" | "FT">("FR");
  const [paymentMethod, setPaymentMethod] = useState("Numerário");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ComposerLine[]>([emptyLine()]);
  const [pendingCharges, setPendingCharges] = useState<PendingCharge[]>([]);
  const [linkedChargeIds, setLinkedChargeIds] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [lastDoc, setLastDoc] = useState<{ id: string; number: string } | null>(null);
  const [chargeSearch, setChargeSearch] = useState("");
  const [step, setStep] = useState<WizardStep>(1);
  const [tenderAmount, setTenderAmount] = useState("");
  const [excessMode, setExcessMode] = useState<"change" | "advance" | null>(null);
  /** Usar crédito do aluno no passo Emitir (FR). */
  const [useStudentCredit, setUseStudentCredit] = useState(false);
  const [studentCreditBalance, setStudentCreditBalance] = useState(0);
  const [creditStudentId, setCreditStudentId] = useState<string | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id")
        .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
        .single();
      const sid = effectiveSchoolIdFromProfile(profile);
      setSchoolId(sid);
      if (!sid) return;
      const { data: studs } = await supabase
        .from("students")
        .select("id, full_name, parent_id, tax_id, classroom_id, classroom:classrooms(name, academic_year_id)")
        .eq("school_id", sid)
        .order("full_name")
        .limit(1200);
      setStudents((studs as StudentLite[]) || []);
    })();
  }, []);

  useEffect(() => {
    if (!schoolId) {
      setClassrooms([]);
      return;
    }
    void (async () => {
      let q = supabase.from("classrooms").select("id, name").eq("school_id", schoolId).order("name");
      if (selectedYearId) q = q.eq("academic_year_id", selectedYearId);
      const { data } = await q;
      setClassrooms((data as ClassroomLite[]) || []);
      setClassroomFilter(ALL_CLASSES);
    })();
  }, [schoolId, selectedYearId]);

  const loadPendingCharges = useCallback(async () => {
    if (!schoolId) {
      setPendingCharges([]);
      return;
    }
    try {
      // Sempre carregar todas as pendentes da escola — o filtro por aluno é local.
      const rows = await listPendingBillingItems({
        schoolId,
        studentId: null,
        includeFuture: true,
      });
      const filtered = (rows as PendingCharge[]).filter((r) => LINKABLE_MODULES.has(r.source_module));
      setPendingCharges(filtered);
      setLinkedChargeIds((prev) => {
        const next: Record<string, boolean> = {};
        for (const r of filtered) {
          if (prev[r.id]) next[r.id] = true;
        }
        return next;
      });
    } catch (e) {
      toast({
        title: "Cobranças em aberto",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    }
  }, [schoolId]);

  useEffect(() => {
    void loadPendingCharges();
  }, [loadPendingCharges]);

  const applyCustomerFromParty = useCallback(async (opts: {
    guardianId?: string | null;
    studentId?: string | null;
    studentName?: string | null;
    studentTaxId?: string | null;
  }) => {
    let nome = "";
    let nif = "";
    if (opts.guardianId) {
      const { data: parent } = await supabase
        .from("profiles")
        .select("full_name, tax_id")
        .eq("id", opts.guardianId)
        .maybeSingle();
      if (parent?.full_name) nome = parent.full_name;
      if (parent?.tax_id?.trim()) nif = parent.tax_id.trim();
    }
    if (!nome && opts.studentName) nome = opts.studentName;
    if (!nif && opts.studentTaxId?.trim()) nif = opts.studentTaxId.trim();
    if (!nome && opts.studentId) {
      const { data: stud } = await supabase
        .from("students")
        .select("full_name, tax_id")
        .eq("id", opts.studentId)
        .maybeSingle();
      if (stud?.full_name) nome = stud.full_name;
      if (!nif && stud?.tax_id?.trim()) nif = stud.tax_id.trim();
    }
    if (nome) setClienteNome(nome);
    setClienteNif(nif || "999999999");
  }, []);

  const fillFromStudent = useCallback(
    async (id: string) => {
      setStudentId(id);
      if (!id) {
        setClienteNome("");
        setClienteNif("999999999");
        return;
      }
      const stud = students.find((s) => s.id === id);
      if (!stud) return;
      await applyCustomerFromParty({
        guardianId: stud.parent_id,
        studentId: stud.id,
        studentName: stud.full_name,
        studentTaxId: stud.tax_id,
      });
    },
    [students, applyCustomerFromParty],
  );

  const syncCustomerFromStudents = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) {
        setClienteNome("");
        setClienteNif("999999999");
        return;
      }
      const first = students.find((s) => s.id === ids[0]);
      if (!first) return;
      await applyCustomerFromParty({
        guardianId: first.parent_id,
        studentId: first.id,
        studentName: first.full_name,
        studentTaxId: first.tax_id,
      });
    },
    [students, applyCustomerFromParty],
  );

  const toggleSelectedStudent = useCallback(
    (id: string) => {
      const next = selectedStudentIds.includes(id)
        ? selectedStudentIds.filter((x) => x !== id)
        : [...selectedStudentIds, id];
      setSelectedStudentIds(next);
      const keep = new Set(next);
      setLinkedChargeIds((linked) => {
        const out: Record<string, boolean> = {};
        for (const [chargeId, on] of Object.entries(linked)) {
          if (!on) continue;
          const charge = pendingCharges.find((c) => c.id === chargeId);
          if (charge && keep.has(charge.student_id)) out[chargeId] = true;
        }
        return out;
      });
      void syncCustomerFromStudents(next);
    },
    [selectedStudentIds, pendingCharges, syncCustomerFromStudents],
  );

  const studentById = useMemo(() => {
    const m = new Map<string, StudentLite>();
    for (const s of students) m.set(s.id, s);
    return m;
  }, [students]);

  /** Alunos com pelo menos uma cobrança pendente (e turma do ano letivo, quando aplicável). */
  const studentsWithPending = useMemo(() => {
    const totals = new Map<string, { count: number; amount: number }>();
    for (const c of pendingCharges) {
      const cur = totals.get(c.student_id) ?? { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += Number(c.total_amount) || 0;
      totals.set(c.student_id, cur);
    }
    const yearClassroomIds = new Set(classrooms.map((c) => c.id));
    const rows: Array<StudentLite & { pendingCount: number; pendingAmount: number }> = [];
    for (const [sid, agg] of totals) {
      const stud = studentById.get(sid);
      if (!stud) continue;
      if (selectedYearId && classrooms.length > 0) {
        // Só alunos da turma do ano corrente, ou sem turma.
        if (stud.classroom_id && !yearClassroomIds.has(stud.classroom_id)) continue;
      }
      rows.push({ ...stud, pendingCount: agg.count, pendingAmount: agg.amount });
    }
    rows.sort((a, b) => a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" }));
    return rows;
  }, [pendingCharges, studentById, classrooms, selectedYearId]);

  const filteredDebtors = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return studentsWithPending.filter((s) => {
      if (classroomFilter !== ALL_CLASSES && s.classroom_id !== classroomFilter) return false;
      if (q && !s.full_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [studentsWithPending, classroomFilter, studentSearch]);

  const selectedStudentsPendingTotal = useMemo(() => {
    const set = new Set(selectedStudentIds);
    return studentsWithPending
      .filter((s) => set.has(s.id))
      .reduce(
        (acc, s) => {
          acc.count += s.pendingCount;
          acc.amount += s.pendingAmount;
          return acc;
        },
        { count: 0, amount: 0 },
      );
  }, [studentsWithPending, selectedStudentIds]);

  const chargesForSelectedStudents = useMemo(() => {
    if (selectedStudentIds.length === 0) return [];
    const set = new Set(selectedStudentIds);
    return pendingCharges.filter((c) => set.has(c.student_id));
  }, [pendingCharges, selectedStudentIds]);

  const selectedChargeIds = useMemo(
    () => Object.keys(linkedChargeIds).filter((k) => linkedChargeIds[k]),
    [linkedChargeIds],
  );

  const linkedTotal = useMemo(
    () =>
      pendingCharges
        .filter((c) => linkedChargeIds[c.id])
        .reduce((s, c) => s + (Number(c.total_amount) || 0), 0),
    [pendingCharges, linkedChargeIds],
  );

  const visibleCharges = useMemo(() => {
    const base = emitMode === "charges" ? chargesForSelectedStudents : pendingCharges;
    const q = chargeSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) => {
      const hay = [c.description, c.student?.full_name, MODULE_LABEL[c.source_module], c.due_date]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [emitMode, chargesForSelectedStudents, pendingCharges, chargeSearch]);

  const toggleCharge = (charge: PendingCharge, checked: boolean) => {
    setLinkedChargeIds((prev) => ({ ...prev, [charge.id]: checked }));
  };

  const selectAllVisibleCharges = () => {
    setLinkedChargeIds((prev) => {
      const next = { ...prev };
      for (const c of visibleCharges) next[c.id] = true;
      return next;
    });
  };

  const parsedLines = useMemo(() => lines.map(lineToBilling).filter(Boolean) as BillingLineItemInput[], [lines]);

  const totals = useMemo(() => {
    let net = 0;
    let tax = 0;
    for (const l of parsedLines) {
      const base = Math.max(0, l.quantity * l.unitPrice - (l.discountAmount || 0));
      const t = l.taxPercentage ? (base * l.taxPercentage) / 100 : 0;
      net += base;
      tax += t;
    }
    return { net, tax, gross: net + tax };
  }, [parsedLines]);

  const serviceGross = emitMode === "charges" ? linkedTotal : totals.gross;
  const creditAppliedPreview =
    useStudentCredit && docMode === "FR"
      ? Math.min(studentCreditBalance, serviceGross)
      : 0;
  const payableTotal = Math.max(0, Math.round((serviceGross - creditAppliedPreview) * 100) / 100);
  const displayGross = payableTotal;

  // Crédito disponível dos alunos das cobranças (ou do aluno no modo avulso)
  useEffect(() => {
    if (step !== 4 || !schoolId) {
      return;
    }
    let cancelled = false;
    void (async () => {
      setLoadingCredit(true);
      try {
        let sid: string | null = null;
        if (emitMode === "charges") {
          const selected = pendingCharges.filter((c) => linkedChargeIds[c.id]);
          const studentIds = [...new Set(selected.map((c) => c.student_id).filter(Boolean))];
          // Um aluno (ou o primeiro) — crédito aplica-se a esse saldo
          sid = studentIds[0] || selectedStudentIds[0] || null;
        } else {
          sid = studentId || null;
        }
        if (!sid) {
          if (!cancelled) {
            setStudentCreditBalance(0);
            setCreditStudentId(null);
            setUseStudentCredit(false);
          }
          return;
        }
        const bal = await getStudentCreditBalance(sid);
        if (!cancelled) {
          setCreditStudentId(sid);
          setStudentCreditBalance(Math.max(0, bal));
          if (!(bal > 0.01)) setUseStudentCredit(false);
        }
      } finally {
        if (!cancelled) setLoadingCredit(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    step,
    schoolId,
    emitMode,
    studentId,
    selectedStudentIds,
    linkedChargeIds,
    pendingCharges,
  ]);

  const switchMode = (mode: EmitMode) => {
    setEmitMode(mode);
    setLastDoc(null);
    setStudentSearch("");
    setClassroomFilter(ALL_CLASSES);
    setLinkedChargeIds({});
    setSelectedStudentIds([]);
    if (mode === "charges") {
      setLines([emptyLine()]);
      setStudentId("");
      setClienteNome("");
      setClienteNif("999999999");
    }
  };

  const validateStep = (s: WizardStep): boolean => {
    if (s === 1) return true;
    if (s === 2) {
      if (emitMode === "charges" && selectedStudentIds.length === 0) {
        toast({ title: "Seleccione pelo menos um aluno com cobranças em aberto", variant: "destructive" });
        return false;
      }
      if (!clienteNome.trim()) {
        toast({ title: "Indique o nome do adquirente", variant: "destructive" });
        return false;
      }
      return true;
    }
    if (s === 3) {
      if (emitMode === "charges") {
        if (selectedChargeIds.length === 0) {
          toast({ title: "Seleccione pelo menos uma cobrança", variant: "destructive" });
          return false;
        }
        return true;
      }
      if (!parsedLines.length) {
        toast({ title: "Adicione um serviço com descrição e valor", variant: "destructive" });
        return false;
      }
      return true;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(4, s + 1) as WizardStep);
  };

  const goBack = () => setStep((s) => Math.max(1, s - 1) as WizardStep);

  const goToStep = (target: WizardStep) => {
    if (target <= step) {
      setStep(target);
      return;
    }
    for (let s = step; s < target; s++) {
      if (!validateStep(s as WizardStep)) return;
    }
    setStep(target);
  };

  const resetWizard = () => {
    setStep(1);
    setLinkedChargeIds({});
    setSelectedStudentIds([]);
    setLines([emptyLine()]);
    setNotes("");
    setChargeSearch("");
    setLastDoc(null);
    setUseStudentCredit(false);
    setTenderAmount("");
    setExcessMode(null);
  };

  const emit = async () => {
    if (!schoolId) {
      toast({ title: "Escola não resolvida", variant: "destructive" });
      return;
    }
    if (!validateStep(2) || !validateStep(3)) return;

    if (emitMode === "charges") {
      const creditToApply =
        docMode === "FR" && useStudentCredit
          ? Math.min(studentCreditBalance, linkedTotal)
          : 0;
      const netPayable = Math.max(0, Math.round((linkedTotal - creditToApply) * 100) / 100);
      const delivered = Number(tenderAmount) || netPayable;
      const excess = Math.round((delivered - netPayable) * 100) / 100;
      if (docMode === "FR" && excess > 0.01 && excessMode !== "change" && excessMode !== "advance") {
        toast({
          title: "Escolha o destino do excedente",
          description: "Devolver troco ou guardar como adiantamento (FA).",
          variant: "destructive",
        });
        return;
      }
      setBusy(true);
      setLastDoc(null);

      const frTenders: BillingLedgerTender[] = [];
      if (netPayable > 0.01) {
        frTenders.push({ method: mapPaymentToTender(paymentMethod), amount: netPayable });
      }
      if (creditToApply > 0.01) {
        frTenders.push({ method: "outro", amount: creditToApply });
      }
      if (!frTenders.length) {
        frTenders.push({ method: mapPaymentToTender(paymentMethod), amount: linkedTotal });
      }

      const result =
        docMode === "FT"
          ? await invoiceBillingItemsLater(selectedChargeIds, {
              customerName: clienteNome.trim() || null,
              customerNif: clienteNif.trim() || null,
              paymentMethod,
            })
          : await checkoutBillingItems({
              itemIds: selectedChargeIds,
              mode: "FR",
              // Checkout exige tender = total do serviço; crédito entra como meio «outro».
              tenders: frTenders,
              customerName: clienteNome.trim() || null,
              customerNif: clienteNif.trim() || null,
              paymentMethod,
              posTerminalId: null,
              cashSessionId: null,
              creditToApply,
              creditStudentId: creditStudentId || selectedStudentIds[0] || null,
            });
      if (!result.ok || !result.invoiceId) {
        setBusy(false);
        toast({ title: "Emissão falhou", description: result.message, variant: "destructive" });
        return;
      }

      let faNote = "";
      if (creditToApply > 0.01) {
        faNote = ` · crédito ${creditToApply.toLocaleString("pt-PT")} Kz`;
      }
      if (docMode === "FR" && excess > 0.01 && excessMode === "advance") {
        const studId = creditStudentId || selectedStudentIds[0] || studentId;
        const stud = students.find((s) => s.id === studId);
        const fa = await issueAdvanceInvoice({
          schoolId,
          studentId: studId,
          amount: excess,
          studentName: stud?.full_name,
          guardianId: stud?.parent_id || null,
          clienteNome: clienteNome.trim() || null,
          clienteNif: clienteNif.trim() || null,
          paymentMethod,
          paymentId: result.paymentId || null,
        });
        if (fa.ok && fa.faDocumentNumber) {
          faNote = `${faNote} · FA ${fa.faDocumentNumber}`;
          await supabase
            .from("invoices")
            .update({
              advance_invoice_id: fa.faInvoiceId,
              excess_handled_as: "advance",
            } as never)
            .eq("id", result.invoiceId);
        } else if (!fa.ok) {
          toast({
            title: "FR emitida; FA de adiantamento falhou",
            description: fa.error,
            variant: "destructive",
          });
        }
      } else if (docMode === "FR" && excess > 0.01 && excessMode === "change") {
        await supabase
          .from("invoices")
          .update({
            change_returned: excess,
            excess_handled_as: "change",
          } as never)
          .eq("id", result.invoiceId);
        faNote = `${faNote} · troco ${excess.toLocaleString("pt-PT")} Kz`;
      }

      setBusy(false);
      setLastDoc({ id: result.invoiceId, number: result.documentNumber || result.invoiceId.slice(0, 8) });
      toast({
        title: docMode === "FR" ? "Fatura/recibo emitida" : "Fatura a crédito emitida",
        description: `${result.documentNumber || ""}${faNote}`.trim(),
      });
      try {
        await downloadFiscalInvoicePdfById(result.invoiceId);
      } catch {
        /* ignore */
      }
      setLinkedChargeIds({});
      setNotes("");
      setTenderAmount("");
      setExcessMode(null);
      setUseStudentCredit(false);
      void loadPendingCharges();
      return;
    }

    setBusy(true);
    setLastDoc(null);

    const stud = students.find((s) => s.id === studentId);
    const manualCredit =
      docMode === "FR" && useStudentCredit ? Math.min(studentCreditBalance, totals.gross) : 0;
    let linesForEmit = parsedLines;
    if (manualCredit > 0.01) {
      let remaining = manualCredit;
      linesForEmit = parsedLines.map((l) => {
        const base = Math.max(0, l.quantity * l.unitPrice - (l.discountAmount || 0));
        const take = Math.min(remaining, base);
        remaining = Math.round((remaining - take) * 100) / 100;
        return { ...l, discountAmount: (l.discountAmount || 0) + take };
      });
    }

    const common = {
      schoolId,
      studentId: studentId || null,
      parentProfileId: stud?.parent_id || null,
      customerName: clienteNome.trim(),
      customerNif: clienteNif.trim() || "999999999",
      lines: linesForEmit,
      notes: notes.trim() || null,
      sendEmailWithPdf: false,
    };

    const result =
      docMode === "FR"
        ? await BillingEngineService.issueCashInvoice({
            ...common,
            paymentMethod: manualCredit > 0.01 && payableTotal <= 0.01 ? "Crédito do aluno" : paymentMethod,
            paymentDate: new Date().toISOString().slice(0, 10),
          })
        : await BillingEngineService.issueCreditInvoice({
            ...common,
            dueDate: new Date().toISOString().slice(0, 10),
          });

    if (!result.ok || !result.invoiceId) {
      setBusy(false);
      toast({ title: "Emissão falhou", description: result.message, variant: "destructive" });
      return;
    }

    const guardianId = stud?.parent_id || null;
    const status = docMode === "FR" ? "PAID" : "INVOICED";
    const today = new Date().toISOString().slice(0, 10);
    if (studentId) {
      const ledgerRows = linesForEmit.map((l) => {
        const base = Math.max(0, l.quantity * l.unitPrice - (l.discountAmount || 0));
        return {
          school_id: schoolId,
          student_id: studentId,
          guardian_id: guardianId,
          source_module: l.itemType === "OUTRO" || l.itemType === "MATERIAL" ? "store" : "fee",
          description: l.description,
          due_date: today,
          base_amount: base,
          discount_amount: l.discountAmount || 0,
          fine_amount: 0,
          tax_code: l.taxCode || "ISE",
          tax_exemption_reason: l.taxExemptionCode || (l.taxPercentage ? null : "M11"),
          status,
          invoice_id: result.invoiceId,
          paid_at: docMode === "FR" ? new Date().toISOString() : null,
        };
      });
      const { error: biErr } = await supabase.from("billing_items").insert(ledgerRows as never);
      if (biErr) console.warn("billing_items manual insert:", biErr.message);
    }

    if (manualCredit > 0.01 && studentId) {
      const { postStudentCredit } = await import("@/lib/fiscal/studentCreditService");
      const debit = await postStudentCredit({
        schoolId,
        studentId,
        direction: "debit",
        amount: manualCredit,
        reason: "apply_to_invoice",
        guardianId,
        appliedInvoiceId: result.invoiceId,
        notes: result.documentNumber
          ? `Abate na FR ${result.documentNumber}`
          : `Abate de crédito: ${manualCredit.toLocaleString("pt-PT")} Kz`,
      });
      if (!debit.ok) {
        console.warn("manual emit credit debit:", debit.error);
      }
    }

    await submitInvoiceToAgtFe({ schoolId, invoiceId: result.invoiceId, strict: false });

    setBusy(false);
    setLastDoc({ id: result.invoiceId, number: result.documentNumber || result.invoiceId.slice(0, 8) });
    toast({
      title: docMode === "FR" ? "Fatura/recibo emitida" : "Fatura a crédito emitida",
      description:
        manualCredit > 0.01
          ? `${result.documentNumber || ""} · crédito ${manualCredit.toLocaleString("pt-PT")} Kz`
          : result.documentNumber,
    });

    try {
      await downloadFiscalInvoicePdfById(result.invoiceId);
    } catch {
      /* ignore */
    }

    setLines([emptyLine()]);
    setNotes("");
    setUseStudentCredit(false);
  };

  const currentHint = WIZARD_STEPS.find((s) => s.id === step)?.hint ?? "";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Emitir fatura</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Siga os passos. Pode selecionar vários alunos (ex.: irmãos) no mesmo recibo.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        {WIZARD_STEPS.map((s) => {
          const active = step === s.id;
          const done = step > s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => goToStep(s.id)}
              className={cn(
                "rounded-xl border px-3 py-2.5 text-left transition-colors",
                active
                  ? "border-primary bg-primary/10 text-foreground"
                  : done
                    ? "border-border bg-muted/40 text-foreground"
                    : "border-border text-muted-foreground",
              )}
            >
              <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide">
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full text-[10px]",
                    active || done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : s.id}
                </span>
                {s.id}. {s.title}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">{currentHint}</p>

      <Card className="shadow-card">
        <CardContent className="space-y-5 pt-6" key={`step-${step}`}>
          {step === 1 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => switchMode("charges")}
                className={cn(
                  "rounded-xl border px-4 py-5 text-left transition-colors",
                  emitMode === "charges"
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border hover:bg-muted/40",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <ListChecks className="h-4 w-4" /> Cobranças em aberto
                  </span>
                  {emitMode === "charges" ? <CheckCircle2 className="h-4 w-4 text-primary" /> : null}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Propinas, matrículas, transporte, extracurriculares, refeições ou eventos já registados.
                </p>
              </button>
              <button
                type="button"
                onClick={() => switchMode("manual")}
                className={cn(
                  "rounded-xl border px-4 py-5 text-left transition-colors",
                  emitMode === "manual"
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border hover:bg-muted/40",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <FileText className="h-4 w-4" /> Serviço avulso
                  </span>
                  {emitMode === "manual" ? <CheckCircle2 className="h-4 w-4 text-primary" /> : null}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Descrição e valor livres — material, uniformes, taxas administrativas, etc.
                </p>
              </button>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              {emitMode === "charges" ? (
                <div className="space-y-3">
                  <div>
                    <Label>Alunos com cobranças em aberto *</Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Pode seleccionar vários alunos (ex.: irmãos). O total soma as cobranças escolhidas no passo seguinte.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_1fr]">
                    <div>
                      <Label className="text-xs">Turma</Label>
                      <Select value={classroomFilter} onValueChange={setClassroomFilter}>
                        <SelectTrigger>
                          <SelectValue placeholder="Turma" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL_CLASSES}>Todas as turmas</SelectItem>
                          {classrooms.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">Pesquisar</Label>
                      <Input
                        placeholder="Nome do aluno…"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                      />
                    </div>
                  </div>

                  {filteredDebtors.length === 0 ? (
                    <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                      {studentsWithPending.length === 0
                        ? "Não há alunos com cobranças em aberto."
                        : "Nenhum aluno corresponde aos filtros."}
                    </div>
                  ) : (
                    <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border">
                      {filteredDebtors.map((s) => {
                        const selected = selectedStudentIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={cn(
                              "flex w-full cursor-pointer items-center gap-3 border-b px-3 py-2.5 text-left last:border-b-0 transition-colors",
                              selected ? "bg-primary/5" : "hover:bg-muted/40",
                            )}
                          >
                            <Checkbox
                              checked={selected}
                              onCheckedChange={() => void toggleSelectedStudent(s.id)}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">{s.full_name}</span>
                              <span className="text-xs text-muted-foreground">
                                {s.classroom?.name?.trim() || "Sem turma"}
                                {" · "}
                                {s.pendingCount} cobrança(s)
                              </span>
                            </span>
                            <span className="shrink-0 text-sm font-semibold tabular-nums">
                              {fmtAOA(s.pendingAmount)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {selectedStudentIds.length > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {selectedStudentIds.length} aluno(s) · {selectedStudentsPendingTotal.count} cobrança(s) em aberto ·{" "}
                      <span className="font-semibold text-foreground">
                        {fmtAOA(selectedStudentsPendingTotal.amount)}
                      </span>
                    </p>
                  ) : null}
                </div>
              ) : (
                <div>
                  <Label>Aluno (opcional)</Label>
                  <Select
                    value={studentId || "none"}
                    onValueChange={(v) => void fillFromStudent(v === "none" ? "" : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Escolher aluno" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem aluno (cliente livre)</SelectItem>
                      {students.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Ao escolher o aluno, o nome do encarregado preenche-se automaticamente.
                  </p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Nome do adquirente *</Label>
                  <Input
                    value={clienteNome}
                    onChange={(e) => setClienteNome(e.target.value)}
                    placeholder="Nome do encarregado ou cliente"
                  />
                </div>
                <div>
                  <Label>NIF</Label>
                  <Input
                    value={clienteNif}
                    onChange={(e) => setClienteNif(e.target.value)}
                    placeholder="999999999"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {step === 3 && emitMode === "charges" ? (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  placeholder="Pesquisar cobrança ou aluno…"
                  value={chargeSearch}
                  onChange={(e) => setChargeSearch(e.target.value)}
                  className="sm:flex-1"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={visibleCharges.length === 0}
                    onClick={selectAllVisibleCharges}
                  >
                    Seleccionar visíveis
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={selectedChargeIds.length === 0}
                    onClick={() => setLinkedChargeIds({})}
                  >
                    Limpar
                  </Button>
                </div>
              </div>

              {chargesForSelectedStudents.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
                  Os alunos seleccionados não têm cobranças pendentes. Volte e escolha outros alunos.
                </div>
              ) : visibleCharges.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
                  Nenhuma cobrança corresponde à pesquisa.
                </div>
              ) : (
                <div className="max-h-80 space-y-1 overflow-y-auto rounded-xl border">
                  {visibleCharges.map((c) => {
                    const checked = !!linkedChargeIds[c.id];
                    return (
                      <label
                        key={c.id}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 border-b px-3 py-2.5 last:border-b-0 transition-colors",
                          checked ? "bg-primary/5" : "hover:bg-muted/40",
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => void toggleCharge(c, v === true)}
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="font-medium text-foreground">{c.description}</span>
                          <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                            <Badge variant="secondary" className="font-normal">
                              {MODULE_LABEL[c.source_module] || c.source_module}
                            </Badge>
                            <span>{c.student?.full_name || "—"}</span>
                            <span>venc. {c.due_date}</span>
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">
                          {fmtAOA(Number(c.total_amount) || 0)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              {selectedChargeIds.length > 0 ? (
                <p className="text-sm font-medium text-foreground">
                  {selectedChargeIds.length} seleccionada(s) · {fmtAOA(linkedTotal)}
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 3 && emitMode === "manual" ? (
            <div className="space-y-3">
              {lines.map((line, idx) => (
                <div key={line.key} className="space-y-3 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Serviço {idx + 1}
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={lines.length === 1}
                      onClick={() => setLines((L) => L.filter((x) => x.key !== line.key))}
                      aria-label="Remover linha"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div>
                    <Label className="text-xs">Descrição *</Label>
                    <Input
                      placeholder="Ex.: Uniforme, material, taxa administrativa…"
                      value={line.description}
                      onChange={(e) =>
                        setLines((L) =>
                          L.map((x) => (x.key === line.key ? { ...x, description: e.target.value } : x)),
                        )
                      }
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <Label className="text-xs">Quantidade</Label>
                      <Input
                        type="number"
                        min={1}
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((L) =>
                            L.map((x) => (x.key === line.key ? { ...x, quantity: e.target.value } : x)),
                          )
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Valor unitário (AOA) *</Label>
                      <Input
                        type="number"
                        min={0}
                        value={line.unitPrice}
                        onChange={(e) =>
                          setLines((L) =>
                            L.map((x) => (x.key === line.key ? { ...x, unitPrice: e.target.value } : x)),
                          )
                        }
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Tipo / IVA</Label>
                      <Select
                        value={line.taxPreset}
                        onValueChange={(v) =>
                          setLines((L) =>
                            L.map((x) =>
                              x.key === line.key ? { ...x, taxPreset: v as EducationalServiceCategory } : x,
                            ),
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(EDUCATIONAL_TAX_RULES) as EducationalServiceCategory[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {EDUCATIONAL_TAX_RULES[k].label}
                              {EDUCATIONAL_TAX_RULES[k].defaultTaxPercentage
                                ? ` (${EDUCATIONAL_TAX_RULES[k].defaultTaxPercentage}%)`
                                : " (isento)"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => setLines((L) => [...L, emptyLine()])}>
                <Plus className="mr-1 h-4 w-4" /> Adicionar serviço
              </Button>
              <div>
                <Label className="text-xs">Notas internas (opcional)</Label>
                <Textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Só para uso interno da escola"
                />
              </div>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-5">
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDocMode("FR")}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-left transition-colors",
                    docMode === "FR"
                      ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                      : "border-border hover:bg-muted/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">Pago agora</span>
                    {docMode === "FR" ? <CheckCircle2 className="h-4 w-4 text-primary" /> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">FR — Fatura/recibo</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDocMode("FT");
                    setUseStudentCredit(false);
                    setTenderAmount("");
                    setExcessMode(null);
                  }}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-left transition-colors",
                    docMode === "FT"
                      ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                      : "border-border hover:bg-muted/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">Pagar depois</span>
                    {docMode === "FT" ? <CheckCircle2 className="h-4 w-4 text-primary" /> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">FT — Fatura a crédito</p>
                </button>
              </div>

              {docMode === "FR" ? (
                <div className="space-y-3 max-w-md">
                  {studentCreditBalance > 0.01 ? (
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition-colors",
                        useStudentCredit
                          ? "border-emerald-500/50 bg-emerald-500/5"
                          : "border-border hover:bg-muted/40",
                      )}
                    >
                      <Checkbox
                        checked={useStudentCredit}
                        disabled={loadingCredit || busy}
                        onCheckedChange={(v) => {
                          setUseStudentCredit(v === true);
                          setTenderAmount("");
                          setExcessMode(null);
                        }}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-sm font-semibold">
                          <Wallet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          Usar crédito do aluno
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          Disponível: {fmtAOA(studentCreditBalance)}
                          {creditAppliedPreview > 0.01
                            ? ` · Abate: ${fmtAOA(creditAppliedPreview)}`
                            : ""}
                        </span>
                      </span>
                    </label>
                  ) : loadingCredit ? (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> A verificar crédito do aluno…
                    </p>
                  ) : null}
                  <div>
                    <Label>Meio de pagamento</Label>
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Numerário">Numerário</SelectItem>
                        <SelectItem value="TPA">TPA</SelectItem>
                        <SelectItem value="Transferência">Transferência</SelectItem>
                        <SelectItem value="Multicaixa">Multicaixa</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {emitMode === "charges" ? (
                    <>
                      <div>
                        <Label>Valor entregue (AOA)</Label>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder={String(payableTotal)}
                          value={tenderAmount}
                          onChange={(e) => {
                            setTenderAmount(e.target.value);
                            setExcessMode(null);
                          }}
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                          A pagar: {fmtAOA(payableTotal)}
                          {creditAppliedPreview > 0.01
                            ? ` (serviço ${fmtAOA(serviceGross)} − crédito ${fmtAOA(creditAppliedPreview)})`
                            : `. Deixe vazio para pagar exactamente o total.`}
                        </p>
                      </div>
                      {(() => {
                        const delivered = Number(tenderAmount) || payableTotal;
                        const excess = Math.round((delivered - payableTotal) * 100) / 100;
                        if (excess <= 0.01) return null;
                        return (
                          <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5">
                            <p className="text-sm font-medium">Excedente de {fmtAOA(excess)}</p>
                            <label className="flex cursor-pointer items-start gap-2 text-sm">
                              <input
                                type="radio"
                                name="composer-excess"
                                className="mt-1"
                                checked={excessMode === "change"}
                                onChange={() => setExcessMode("change")}
                              />
                              <span>Devolver troco ao encarregado</span>
                            </label>
                            <label className="flex cursor-pointer items-start gap-2 text-sm">
                              <input
                                type="radio"
                                name="composer-excess"
                                className="mt-1"
                                checked={excessMode === "advance"}
                                onChange={() => setExcessMode("advance")}
                              />
                              <span>Guardar como adiantamento (FA + crédito do aluno)</span>
                            </label>
                          </div>
                        );
                      })()}
                    </>
                  ) : null}
                </div>
              ) : null}

              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Resumo
                </h3>
                <dl className="space-y-2">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Tipo</dt>
                    <dd className="text-right font-medium">
                      {emitMode === "charges" ? "Cobranças em aberto" : "Serviço avulso"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Adquirente</dt>
                    <dd className="text-right font-medium">{clienteNome.trim() || "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">NIF</dt>
                    <dd className="text-right font-medium tabular-nums">{clienteNif || "—"}</dd>
                  </div>
                  {emitMode === "charges" ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Alunos</dt>
                      <dd className="text-right font-medium">
                        {selectedStudentIds
                          .map((id) => studentById.get(id)?.full_name)
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Itens</dt>
                    <dd className="text-right font-medium">
                      {emitMode === "charges" ? selectedChargeIds.length : parsedLines.length}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Documento</dt>
                    <dd className="text-right font-medium">
                      {docMode === "FR" ? "FR (pago agora)" : "FT (crédito)"}
                    </dd>
                  </div>
                  {emitMode === "manual" ? (
                    <>
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Líquido</dt>
                        <dd className="tabular-nums">{fmtAOA(totals.net)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">IVA</dt>
                        <dd className="tabular-nums">{fmtAOA(totals.tax)}</dd>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Serviço</dt>
                      <dd className="tabular-nums">{fmtAOA(serviceGross)}</dd>
                    </div>
                  )}
                  {creditAppliedPreview > 0.01 ? (
                    <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
                      <dt>Crédito do aluno</dt>
                      <dd className="tabular-nums">− {fmtAOA(creditAppliedPreview)}</dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-3 border-t pt-3 text-base font-semibold">
                    <dt>{creditAppliedPreview > 0.01 ? "Total a pagar" : "Total"}</dt>
                    <dd className="tabular-nums">{fmtAOA(displayGross)}</dd>
                  </div>
                </dl>
              </div>

              {lastDoc ? (
                <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    Documento emitido: {lastDoc.number}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void downloadFiscalInvoicePdfById(lastDoc.id)}
                    >
                      Descarregar PDF
                    </Button>
                    <Button size="sm" variant="outline" onClick={resetWizard}>
                      Emitir outra
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" disabled={step === 1 || busy} onClick={goBack}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          Voltar
        </Button>
        <div className="flex flex-wrap gap-2">
          {step < 4 ? (
            <Button type="button" onClick={goNext}>
              Continuar
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          ) : lastDoc ? null : (
            <Button type="button" disabled={busy} onClick={() => void emit()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Emitir e descarregar PDF
            </Button>
          )}
        </div>
      </div>

    </div>
  );
}
