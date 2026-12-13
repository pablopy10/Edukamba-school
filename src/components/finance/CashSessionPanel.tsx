import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Lock, Unlock } from "lucide-react";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type Session = {
  id: string;
  status: string;
  opened_at: string;
  closed_at: string | null;
  opening_float: number;
  expected_cash: number | null;
  counted_cash: number | null;
  variance_cash: number | null;
  expected_tpa: number | null;
  counted_tpa: number | null;
  expected_transfer: number | null;
  counted_transfer: number | null;
  notes: string | null;
};

export function CashSessionPanel({ schoolId }: { schoolId: string | null }) {
  const [openSession, setOpenSession] = useState<Session | null>(null);
  const [history, setHistory] = useState<Session[]>([]);
  const [terminals, setTerminals] = useState<{ id: string; name: string }[]>([]);
  const [terminalId, setTerminalId] = useState("none");
  const [openingFloat, setOpeningFloat] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [countedTpa, setCountedTpa] = useState("");
  const [countedTransfer, setCountedTransfer] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [closeResult, setCloseResult] = useState<Record<string, number> | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    const [{ data: open }, { data: hist }, { data: terms }] = await Promise.all([
      supabase.from("cash_sessions").select("*").eq("school_id", schoolId).eq("status", "open").maybeSingle(),
      supabase.from("cash_sessions").select("*").eq("school_id", schoolId).eq("status", "closed").order("closed_at", { ascending: false }).limit(10),
      supabase.from("pos_terminals").select("id, name").eq("school_id", schoolId).eq("is_active", true),
    ]);
    setOpenSession((open as Session) || null);
    setHistory((hist as Session[]) || []);
    setTerminals(terms || []);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTurn = async () => {
    if (!schoolId) return;
    setBusy(true);
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) {
      setBusy(false);
      toast({ title: "Não autenticado", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("cash_sessions").insert({
      school_id: schoolId,
      pos_terminal_id: terminalId === "none" ? null : terminalId,
      opened_by: user.user.id,
      opening_float: Number(openingFloat) || 0,
      status: "open",
    } as never);
    setBusy(false);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else {
      toast({ title: "Turno aberto" });
      void load();
    }
  };

  const closeTurn = async () => {
    if (!openSession) return;
    const cash = Number(countedCash);
    if (!Number.isFinite(cash)) {
      toast({ title: "Indique a contagem de numerário (conferência cega)", variant: "destructive" });
      return;
    }
    setBusy(true);
    setCloseResult(null);
    const { data, error } = await supabase.rpc("close_cash_session", {
      p_session_id: openSession.id,
      p_counted_cash: cash,
      p_counted_tpa: Number(countedTpa) || 0,
      p_counted_transfer: Number(countedTransfer) || 0,
      p_notes: notes || null,
    });
    setBusy(false);
    if (error) {
      toast({ title: "Erro no fecho", description: error.message, variant: "destructive" });
      return;
    }
    setCloseResult(data as Record<string, number>);
    toast({ title: "Turno fechado", description: `Diferença numerário: ${fmtAOA(Number((data as { variance_cash?: number })?.variance_cash) || 0)}` });
    setCountedCash("");
    setCountedTpa("");
    setCountedTransfer("");
    setNotes("");
    void load();
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {openSession ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            Turno de caixa
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {openSession ? (
            <>
              <p className="text-sm text-muted-foreground">
                Aberto em {new Date(openSession.opened_at).toLocaleString("pt-PT")} · fundo {fmtAOA(openSession.opening_float)}
              </p>
              <p className="text-sm font-medium">Conferência cega — conte sem ver o esperado:</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <Label>Numerário contado</Label>
                  <Input type="number" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
                </div>
                <div>
                  <Label>TPA contado</Label>
                  <Input type="number" value={countedTpa} onChange={(e) => setCountedTpa(e.target.value)} />
                </div>
                <div>
                  <Label>Transferências</Label>
                  <Input type="number" value={countedTransfer} onChange={(e) => setCountedTransfer(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>Notas</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <Button disabled={busy} onClick={() => void closeTurn()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Fechar turno
              </Button>
              {closeResult && (
                <div className="rounded-md border bg-muted/40 p-3 text-sm">
                  <div>Esperado numerário: {fmtAOA(Number(closeResult.expected_cash) || 0)}</div>
                  <div>Contado: {fmtAOA(Number(closeResult.counted_cash) || 0)}</div>
                  <div className="font-medium">Diferença: {fmtAOA(Number(closeResult.variance_cash) || 0)}</div>
                  <div>TPA esperado: {fmtAOA(Number(closeResult.expected_tpa) || 0)}</div>
                  <div>Transferências esperadas: {fmtAOA(Number(closeResult.expected_transfer) || 0)}</div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>Terminal</Label>
                  <Select value={terminalId} onValueChange={setTerminalId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Geral</SelectItem>
                      {terminals.map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Fundo de caixa (abertura)</Label>
                  <Input type="number" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} />
                </div>
              </div>
              <Button disabled={busy} onClick={() => void openTurn()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Abrir turno
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de fechos</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {history.length === 0 && <li className="text-muted-foreground">Sem fechos ainda.</li>}
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                <span>{h.closed_at ? new Date(h.closed_at).toLocaleString("pt-PT") : "—"}</span>
                <Badge variant={Math.abs(Number(h.variance_cash) || 0) < 1 ? "secondary" : "destructive"}>
                  Dif. {fmtAOA(Number(h.variance_cash) || 0)}
                </Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
