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
import { Loader2, Plus, Trash2, FileText, Send } from "lucide-react";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { BillingEngineService, type BillingLineItemInput } from "@/lib/fiscal/services/billingEngineService";
import { submitInvoiceToAgtFe } from "@/lib/fiscal/feSubmitGate";
import { downloadFiscalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { EDUCATIONAL_TAX_RULES, type EducationalServiceCategory } from "@/lib/fiscal/educationalTaxRules";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 2 }).format(n || 0);

type StudentLite = {
  id: string;
  full_name: string;
  parent_id: string | null;
  tax_id: string | null;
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

export default function FinanceiroFaturas() {
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [studentId, setStudentId] = useState("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteNif, setClienteNif] = useState("999999999");
  const [docMode, setDocMode] = useState<"FR" | "FT">("FR");
  const [paymentMethod, setPaymentMethod] = useState("Numerário");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ComposerLine[]>([emptyLine()]);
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

  const fillFromStudent = useCallback(async (id: string) => {
    setStudentId(id);
    if (!id) return;
    const stud = students.find((s) => s.id === id);
    if (!stud) return;
    let nome = stud.full_name;
    let nif = stud.tax_id?.trim() || "999999999";
    if (stud.parent_id) {
      const { data: parent } = await supabase
        .from("profiles")
        .select("full_name, tax_id")
        .eq("id", stud.parent_id)
        .maybeSingle();
      if (parent?.full_name) nome = parent.full_name;
      if (parent?.tax_id?.trim()) nif = parent.tax_id.trim();
    }
    setClienteNome(nome);
    setClienteNif(nif);
  }, [students]);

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

  const emit = async () => {
    if (!schoolId) {
      toast({ title: "Escola não resolvida", variant: "destructive" });
      return;
    }
    if (!clienteNome.trim()) {
      toast({ title: "Indique o nome do cliente / adquirente", variant: "destructive" });
      return;
    }
    if (!parsedLines.length) {
      toast({ title: "Adicione pelo menos uma linha válida", variant: "destructive" });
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
      customerNif: (clienteNif.trim() || "999999999"),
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

    // Registar no ledger como itens manuais (store/fee)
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
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Faturas</h1>
          <p className="text-sm text-muted-foreground">
            Compositor manual AGT — linhas livres, FR (pronto pagamento) ou FT (crédito).
          </p>
        </div>
        <FinanceiroSubnav />
      </div>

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

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Linhas</Label>
                <Button type="button" size="sm" variant="outline" onClick={() => setLines((L) => [...L, emptyLine()])}>
                  <Plus className="mr-1 h-4 w-4" /> Linha
                </Button>
              </div>

              <div className="space-y-3">
                {lines.map((line, idx) => (
                  <div key={line.key} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary">#{idx + 1}</Badge>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={lines.length === 1}
                        onClick={() => setLines((L) => L.filter((x) => x.key !== line.key))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <Input
                      placeholder="Descrição (ex.: Uniforme escolar, Taxa de exame…)"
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
              <div className="flex justify-between"><span>Líquido</span><span>{fmtAOA(totals.net)}</span></div>
              <div className="flex justify-between"><span>IVA</span><span>{fmtAOA(totals.tax)}</span></div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold">
                <span>Total</span><span>{fmtAOA(totals.gross)}</span>
              </div>
              <Button className="mt-3 w-full" disabled={busy} onClick={() => void emit()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                Emitir {docMode}
              </Button>
              {lastDoc && (
                <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-2">
                  <div className="font-medium">{lastDoc.number}</div>
                  <Button size="sm" variant="outline" className="w-full" asChild>
                    <Link to="/financeiro/documentos">
                      <FileText className="mr-1 h-3.5 w-3.5" /> Ver documentos
                    </Link>
                  </Button>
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
            Documento certificado AGT FE/496. Para cobranças de propinas/transporte use o Balcão POS ou o ledger;
            este ecrã serve artigos e serviços avulsos.
          </p>
        </div>
      </div>
    </div>
  );
}
