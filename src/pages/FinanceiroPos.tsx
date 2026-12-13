import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Printer, ShoppingCart, Zap } from "lucide-react";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import {
  checkoutBillingItems,
  payBillingItemNow,
  invoiceBillingItemsLater,
  type BillingLedgerTender,
} from "@/lib/fiscal/billingLedgerService";
import { downloadFiscalInvoicePdfById, downloadThermalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type BillingRow = {
  id: string;
  student_id: string;
  guardian_id: string | null;
  source_module: string;
  description: string;
  reference_month: string | null;
  due_date: string;
  total_amount: number;
  fine_amount: number;
  student?: { full_name: string } | null;
};

type GuardianLite = { id: string; full_name: string };

export default function FinanceiroPos() {
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [guardians, setGuardians] = useState<GuardianLite[]>([]);
  const [guardianId, setGuardianId] = useState("");
  const [items, setItems] = useState<BillingRow[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [includeFuture, setIncludeFuture] = useState(true);
  const [tenders, setTenders] = useState<BillingLedgerTender[]>([{ method: "numerario", amount: 0 }]);
  const [terminals, setTerminals] = useState<{ id: string; name: string; series_code: string }[]>([]);
  const [terminalId, setTerminalId] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedIds = useMemo(() => Object.keys(selected).filter((k) => selected[k]), [selected]);
  const cartTotal = useMemo(
    () => items.filter((i) => selected[i.id]).reduce((s, i) => s + (Number(i.total_amount) || 0), 0),
    [items, selected],
  );
  const tenderTotal = useMemo(() => tenders.reduce((s, t) => s + (Number(t.amount) || 0), 0), [tenders]);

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

      const [{ data: terms }, { data: openSess }] = await Promise.all([
        supabase.from("pos_terminals").select("id, name, series_code").eq("school_id", sid).eq("is_active", true),
        supabase.from("cash_sessions").select("id").eq("school_id", sid).eq("status", "open").limit(1).maybeSingle(),
      ]);
      setTerminals((terms as { id: string; name: string; series_code: string }[]) || []);
      if (terms?.[0]) setTerminalId(terms[0].id);
      setSessionId(openSess?.id ?? null);
    })();
  }, []);

  const loadItems = useCallback(async () => {
    if (!schoolId) return;
    let q = supabase
      .from("billing_items")
      .select(
        "id, student_id, guardian_id, source_module, description, reference_month, due_date, total_amount, fine_amount, student:students(full_name)",
      )
      .eq("school_id", schoolId)
      .eq("status", "PENDING")
      .order("due_date", { ascending: true })
      .limit(800);

    if (guardianId) q = q.eq("guardian_id", guardianId);

    const { data, error } = await q;
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    let rows = (data as BillingRow[]) || [];
    if (!includeFuture) {
      const today = new Date().toISOString().slice(0, 10);
      rows = rows.filter((r) => r.due_date <= today);
    }
    setItems(rows);

    const gIds = [...new Set(rows.map((r) => r.guardian_id).filter(Boolean))] as string[];
    if (gIds.length) {
      const { data: parents } = await supabase.from("profiles").select("id, full_name").in("id", gIds);
      setGuardians((parents as GuardianLite[]) || []);
    }
  }, [schoolId, guardianId, includeFuture]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    setTenders((prev) => (prev.length === 1 ? [{ ...prev[0], amount: cartTotal }] : prev));
  }, [cartTotal]);

  const toggle = (id: string) => setSelected((s) => ({ ...s, [id]: !s[id] }));

  const selectAllGuardian = () => {
    const next: Record<string, boolean> = {};
    for (const i of items) next[i.id] = true;
    setSelected(next);
  };

  const runCheckout = async (mode: "FR" | "FT", thermal: boolean) => {
    if (!selectedIds.length) {
      toast({ title: "Seleccione lançamentos", variant: "destructive" });
      return;
    }
    setBusy(true);
    const term = terminals.find((t) => t.id === terminalId);
    const result =
      mode === "FT"
        ? await invoiceBillingItemsLater(selectedIds)
        : await checkoutBillingItems({
            itemIds: selectedIds,
            mode: "FR",
            tenders: tenders.filter((t) => t.amount > 0),
            posTerminalId: terminalId || null,
            cashSessionId: sessionId,
            seriesCode: term?.series_code,
          });
    setBusy(false);

    if (!result.ok) {
      toast({ title: "Checkout", description: result.message, variant: "destructive" });
      return;
    }

    toast({ title: mode === "FT" ? "FT emitida" : "FR emitida", description: result.documentNumber });
    setSelected({});
    void loadItems();

    if (result.invoiceId) {
      try {
        if (thermal) await downloadThermalInvoicePdfById(result.invoiceId, 80);
        else await downloadFiscalInvoicePdfById(result.invoiceId);
      } catch (e) {
        toast({
          title: "PDF",
          description: e instanceof Error ? e.message : String(e),
          variant: "destructive",
        });
      }
    }
  };

  const oneClick = async (id: string) => {
    setBusy(true);
    const result = await payBillingItemNow(id);
    setBusy(false);
    if (!result.ok) {
      toast({ title: "1-clique", description: result.message, variant: "destructive" });
      return;
    }
    toast({ title: "Liquidado", description: result.documentNumber });
    void loadItems();
    if (result.invoiceId) {
      try {
        await downloadFiscalInvoicePdfById(result.invoiceId);
      } catch {
        /* ignore */
      }
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Balcão POS</h1>
          <p className="text-sm text-muted-foreground">
            Ledger `billing_items`: multi-filho, multi-serviço, antecipados — uma FR/FT.
          </p>
        </div>
        <FinanceiroSubnav />
      </div>

      {!sessionId && (
        <p className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Sem turno de caixa aberto. Abra um turno em Tesouraria para associar movimentos.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lançamentos PENDING</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <Label>Encarregado (multi-filho)</Label>
                <Select value={guardianId || "all"} onValueChange={(v) => setGuardianId(v === "all" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="Todos" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    {guardians.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.full_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Terminal</Label>
                <Select value={terminalId || "none"} onValueChange={(v) => setTerminalId(v === "none" ? "" : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem terminal</SelectItem>
                    {terminals.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={includeFuture} onCheckedChange={(v) => setIncludeFuture(Boolean(v))} />
                Incluir meses futuros (antecipado / anual)
              </label>
              <Button type="button" size="sm" variant="outline" onClick={selectAllGuardian}>
                Seleccionar visíveis
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void loadItems()}>Actualizar</Button>
            </div>

            <div className="max-h-96 space-y-1 overflow-y-auto">
              {items.length === 0 && (
                <p className="text-sm text-muted-foreground">Sem lançamentos PENDING no ledger.</p>
              )}
              {items.map((row) => (
                <div key={row.id} className="flex items-center gap-2 rounded-md border px-2 py-2 text-sm">
                  <Checkbox checked={!!selected[row.id]} onCheckedChange={() => toggle(row.id)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {(row.student as { full_name?: string } | null)?.full_name || "Aluno"} · {row.description}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {row.due_date}
                      {row.reference_month ? ` · ${row.reference_month}` : ""}
                      {row.fine_amount ? ` · multa/juros ${fmtAOA(Number(row.fine_amount))}` : ""}
                      {" · "}{row.source_module}
                    </div>
                  </div>
                  <span className="font-semibold whitespace-nowrap">{fmtAOA(Number(row.total_amount))}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="1-clique FR"
                    disabled={busy}
                    onClick={() => void oneClick(row.id)}
                  >
                    <Zap className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="h-4 w-4" /> Checkout
              <Badge variant="secondary">{selectedIds.length} itens</Badge>
              <Badge>{fmtAOA(cartTotal)}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label>Meios de pagamento (FR)</Label>
              {tenders.map((t, idx) => (
                <div key={idx} className="flex flex-wrap gap-2">
                  <Select
                    value={t.method}
                    onValueChange={(v) =>
                      setTenders((rows) =>
                        rows.map((r, i) => (i === idx ? { ...r, method: v as BillingLedgerTender["method"] } : r)),
                      )
                    }
                  >
                    <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="numerario">Numerário</SelectItem>
                      <SelectItem value="tpa">TPA</SelectItem>
                      <SelectItem value="transferencia">Transferência</SelectItem>
                      <SelectItem value="multicaixa">Multicaixa</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    className="w-32"
                    value={t.amount || ""}
                    onChange={(e) =>
                      setTenders((rows) =>
                        rows.map((r, i) => (i === idx ? { ...r, amount: Number(e.target.value) || 0 } : r)),
                      )
                    }
                  />
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setTenders((rows) => [...rows, { method: "tpa", amount: Math.max(0, cartTotal - tenderTotal) }])
                }
              >
                + Split
              </Button>
              {Math.abs(cartTotal - tenderTotal) > 0.05 && cartTotal > 0 && (
                <p className="text-xs text-destructive">Diferença: {fmtAOA(cartTotal - tenderTotal)}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button disabled={busy || !selectedIds.length} onClick={() => void runCheckout("FR", false)}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Emitir FR + PDF
              </Button>
              <Button disabled={busy || !selectedIds.length} variant="secondary" onClick={() => void runCheckout("FR", true)}>
                <Printer className="mr-2 h-4 w-4" /> FR térmico
              </Button>
              <Button disabled={busy || !selectedIds.length} variant="outline" onClick={() => void runCheckout("FT", false)}>
                FT (pagar depois)
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
