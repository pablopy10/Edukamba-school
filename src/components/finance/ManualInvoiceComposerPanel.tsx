import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Plus, Trash2, Send } from "lucide-react";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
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

type StudentLite = {
  id: string;
  full_name: string;
  parent_id: string | null;
  tax_id: string | null;
};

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

/** Compositor manual FR/FT — linhas livres e/ou ligação opcional a cobranças em aberto. */
export function ManualInvoiceComposerPanel() {
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [studentId, setStudentId] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteNif, setClienteNif] = useState("999999999");
  const [docMode, setDocMode] = useState<"FR" | "FT">("FR");
  const [paymentMethod, setPaymentMethod] = useState("Numerário");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ComposerLine[]>([emptyLine()]);
  const [pendingCharges, setPendingCharges] = useState<PendingCharge[]>([]);
  const [linkedChargeIds, setLinkedChargeIds] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [lastDoc, setLastDoc] = useState<{ id: string; number: string } | null>(null);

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
        .select("id, full_name, parent_id, tax_id")
        .eq("school_id", sid)
        .order("full_name")
        .limit(800);
      setStudents((studs as StudentLite[]) || []);
    })();
  }, []);

  const loadPendingCharges = useCallback(async () => {
    if (!schoolId) {
      setPendingCharges([]);
      return;
    }
    try {
      const rows = await listPendingBillingItems({
        schoolId,
        studentId: studentId || null,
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
  }, [schoolId, studentId]);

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
      setLinkedChargeIds({});
      if (!id) return;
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

  const toggleCharge = async (charge: PendingCharge, checked: boolean) => {
    setLinkedChargeIds((prev) => ({ ...prev, [charge.id]: checked }));
    if (!checked) return;
    await applyCustomerFromParty({
      guardianId: charge.guardian_id,
      studentId: charge.student_id,
      studentName: charge.student?.full_name,
    });
    if (!studentId && charge.student_id) setStudentId(charge.student_id);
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

  const displayGross = selectedChargeIds.length > 0 ? linkedTotal : totals.gross;

  const emit = async () => {
    if (!schoolId) {
      toast({ title: "Escola não resolvida", variant: "destructive" });
      return;
    }

    // Caminho A: ligar cobranças em aberto (ledger → FR/FT)
    if (selectedChargeIds.length > 0) {
      if (parsedLines.length > 0) {
        toast({
          title: "Escolha um modo",
          description: "Com cobranças ligadas, remova as linhas livres (ou desmarque as cobranças).",
          variant: "destructive",
        });
        return;
      }
      setBusy(true);
      setLastDoc(null);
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
              tenders: [{ method: mapPaymentToTender(paymentMethod), amount: linkedTotal }],
              customerName: clienteNome.trim() || null,
              customerNif: clienteNif.trim() || null,
              paymentMethod,
              posTerminalId: null,
              cashSessionId: null,
            });
      setBusy(false);
      if (!result.ok || !result.invoiceId) {
        toast({ title: "Emissão falhou", description: result.message, variant: "destructive" });
        return;
      }
      setLastDoc({ id: result.invoiceId, number: result.documentNumber || result.invoiceId.slice(0, 8) });
      toast({
        title: docMode === "FR" ? "FR emitida" : "FT emitida",
        description: result.documentNumber,
      });
      try {
        await downloadFiscalInvoicePdfById(result.invoiceId);
      } catch {
        /* ignore */
      }
      setLinkedChargeIds({});
      setNotes("");
      void loadPendingCharges();
      return;
    }

    // Caminho B: linhas livres (comportamento actual)
    if (!clienteNome.trim()) {
      toast({ title: "Indique o nome do cliente / adquirente", variant: "destructive" });
      return;
    }
    if (!parsedLines.length) {
      toast({ title: "Adicione linhas ou ligue cobranças em aberto", variant: "destructive" });
      return;
    }

    setBusy(true);
    setLastDoc(null);

    const stud = students.find((s) => s.id === studentId);
    const common = {
      schoolId,
      studentId: studentId || null,
      parentProfileId: stud?.parent_id || null,
      customerName: clienteNome.trim(),
      customerNif: clienteNif.trim() || "999999999",
      lines: parsedLines,
      notes: notes.trim() || null,
      sendEmailWithPdf: false,
    };

    const result =
      docMode === "FR"
        ? await BillingEngineService.issueCashInvoice({
            ...common,
            paymentMethod,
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
      const ledgerRows = parsedLines.map((l) => {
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

    await submitInvoiceToAgtFe({ schoolId, invoiceId: result.invoiceId, strict: false });

    setBusy(false);
    setLastDoc({ id: result.invoiceId, number: result.documentNumber || result.invoiceId.slice(0, 8) });
    toast({
      title: docMode === "FR" ? "FR emitida" : "FT emitida",
      description: result.documentNumber,
    });

    try {
      await downloadFiscalInvoicePdfById(result.invoiceId);
    } catch {
      /* ignore */
    }

    setLines([emptyLine()]);
    setNotes("");
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Pode emitir com linhas livres ou ligar opcionalmente cobranças em aberto (propinas, extracurriculares,
        transporte, refeições, eventos). No balcão:{" "}
        <Link to="/financeiro/cobrancas?view=balcao" className="text-primary underline">
          Cobranças → Balcão
        </Link>
        .
      </p>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Compositor</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Aluno (opcional)</Label>
                <Select value={studentId || "none"} onValueChange={(v) => void fillFromStudent(v === "none" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="Consumidor / escolher aluno" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem aluno (cliente livre)</SelectItem>
                    {students.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Tipo de documento</Label>
                <Select value={docMode} onValueChange={(v) => setDocMode(v as "FR" | "FT")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FR">FR — Fatura/Recibo (pago agora)</SelectItem>
                    <SelectItem value="FT">FT — Fatura a crédito (pagar depois)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Nome do adquirente</Label>
                <Input value={clienteNome} onChange={(e) => setClienteNome(e.target.value)} placeholder="Nome / Encargado" />
              </div>
              <div>
                <Label>NIF</Label>
                <Input value={clienteNif} onChange={(e) => setClienteNif(e.target.value)} placeholder="999999999" />
              </div>
              {docMode === "FR" && (
                <div>
                  <Label>Meio de pagamento</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Numerário">Numerário</SelectItem>
                      <SelectItem value="TPA">TPA</SelectItem>
                      <SelectItem value="Transferência">Transferência</SelectItem>
                      <SelectItem value="Multicaixa">Multicaixa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label>Ligar cobranças em aberto (opcional)</Label>
                  <p className="text-xs text-muted-foreground">
                    Ao seleccionar, o nome do encarregado ou aluno preenche o adquirente automaticamente.
                  </p>
                </div>
                {selectedChargeIds.length > 0 && (
                  <Badge variant="secondary">{selectedChargeIds.length} ligadas</Badge>
                )}
              </div>
              {pendingCharges.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">
                  {studentId
                    ? "Sem cobranças pendentes para este aluno."
                    : "Escolha um aluno para ver cobranças, ou use o balcão para vários filhos."}
                </p>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {pendingCharges.map((c) => (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={!!linkedChargeIds[c.id]}
                        onCheckedChange={(v) => void toggleCharge(c, v === true)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="font-medium">{c.description}</span>
                        <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                          <span>{MODULE_LABEL[c.source_module] || c.source_module}</span>
                          <span>{c.student?.full_name || "—"}</span>
                          <span>venc. {c.due_date}</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-medium">{fmtAOA(Number(c.total_amount) || 0)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Linhas livres {selectedChargeIds.length > 0 ? "(desactive as cobranças ligadas para usar)" : ""}</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={selectedChargeIds.length > 0}
                  onClick={() => setLines((L) => [...L, emptyLine()])}
                >
                  <Plus className="mr-1 h-4 w-4" /> Linha
                </Button>
              </div>

              <div className={`space-y-3 ${selectedChargeIds.length > 0 ? "pointer-events-none opacity-50" : ""}`}>
                {lines.map((line, idx) => (
                  <div key={line.key} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary">#{idx + 1}</Badge>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={lines.length === 1 || selectedChargeIds.length > 0}
                        onClick={() => setLines((L) => L.filter((x) => x.key !== line.key))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <Input
                      placeholder="Descrição"
                      value={line.description}
                      onChange={(e) =>
                        setLines((L) => L.map((x) => (x.key === line.key ? { ...x, description: e.target.value } : x)))
                      }
                    />
                    <div className="grid gap-2 sm:grid-cols-4">
                      <div>
                        <Label className="text-xs">Qtd</Label>
                        <Input
                          type="number"
                          value={line.quantity}
                          onChange={(e) =>
                            setLines((L) => L.map((x) => (x.key === line.key ? { ...x, quantity: e.target.value } : x)))
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">P. unitário</Label>
                        <Input
                          type="number"
                          value={line.unitPrice}
                          onChange={(e) =>
                            setLines((L) => L.map((x) => (x.key === line.key ? { ...x, unitPrice: e.target.value } : x)))
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Desconto</Label>
                        <Input
                          type="number"
                          value={line.discount}
                          onChange={(e) =>
                            setLines((L) => L.map((x) => (x.key === line.key ? { ...x, discount: e.target.value } : x)))
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">IVA / isenção</Label>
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
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {(Object.keys(EDUCATIONAL_TAX_RULES) as EducationalServiceCategory[]).map((k) => (
                              <SelectItem key={k} value={k}>
                                {EDUCATIONAL_TAX_RULES[k].label}
                                {EDUCATIONAL_TAX_RULES[k].defaultTaxPercentage
                                  ? ` (${EDUCATIONAL_TAX_RULES[k].defaultTaxPercentage}%)`
                                  : ` (${EDUCATIONAL_TAX_RULES[k].taxExemptionCode || "ISE"})`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <Label>Notas internas</Label>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Totais</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {selectedChargeIds.length > 0 ? (
                <>
                  <div className="flex justify-between">
                    <span>Cobranças ligadas</span>
                    <span>{selectedChargeIds.length}</span>
                  </div>
                  <div className="flex justify-between border-t pt-2 text-base font-semibold">
                    <span>Total</span>
                    <span>{fmtAOA(displayGross)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between"><span>Líquido</span><span>{fmtAOA(totals.net)}</span></div>
                  <div className="flex justify-between"><span>IVA</span><span>{fmtAOA(totals.tax)}</span></div>
                  <div className="flex justify-between border-t pt-2 text-base font-semibold">
                    <span>Total</span><span>{fmtAOA(totals.gross)}</span>
                  </div>
                </>
              )}
              <Button className="mt-3 w-full" disabled={busy} onClick={() => void emit()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                Emitir {docMode}
              </Button>
              {lastDoc && (
                <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
                  <div className="font-medium">{lastDoc.number}</div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    onClick={() => void downloadFiscalInvoicePdfById(lastDoc.id)}
                  >
                    Descarregar PDF
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">
            Propostas comerciais sem documento fiscal:{" "}
            <Link to="/orcamentos" className="text-primary underline">
              Orçamentos
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
