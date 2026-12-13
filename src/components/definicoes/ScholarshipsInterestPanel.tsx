import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plus, Trash2 } from "lucide-react";

type Scholarship = {
  id: string;
  student_id: string;
  name: string;
  discount_type: string;
  discount_value: number;
  applies_to: string;
  is_active: boolean;
  student?: { full_name: string } | null;
};

type StudentLite = { id: string; full_name: string };

export function ScholarshipsInterestPanel({ schoolId }: { schoolId: string | null }) {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<Scholarship[]>([]);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [earlyEnabled, setEarlyEnabled] = useState(false);
  const [earlyPct, setEarlyPct] = useState("5");
  const [earlyDays, setEarlyDays] = useState("5");
  const [interestEnabled, setInterestEnabled] = useState(false);
  const [interestRate, setInterestRate] = useState("0.1");
  const [form, setForm] = useState({
    student_id: "",
    name: "Bolsa",
    discount_type: "percent",
    discount_value: "100",
    applies_to: "tuition",
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: sch }, { data: studs }, { data: school }] = await Promise.all([
      supabase
        .from("scholarships")
        .select("id, student_id, name, discount_type, discount_value, applies_to, is_active, student:students(full_name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false }),
      supabase.from("students").select("id, full_name").eq("school_id", schoolId).order("full_name").limit(500),
      supabase
        .from("schools")
        .select(
          "early_payment_discount_enabled, early_payment_discount_percent, early_payment_days_before, daily_interest_enabled, daily_interest_rate_percent",
        )
        .eq("id", schoolId)
        .maybeSingle(),
    ]);
    setRows((sch as Scholarship[]) || []);
    setStudents((studs as StudentLite[]) || []);
    if (school) {
      setEarlyEnabled(Boolean((school as { early_payment_discount_enabled?: boolean }).early_payment_discount_enabled));
      setEarlyPct(String((school as { early_payment_discount_percent?: number }).early_payment_discount_percent ?? 5));
      setEarlyDays(String((school as { early_payment_days_before?: number }).early_payment_days_before ?? 5));
      setInterestEnabled(Boolean((school as { daily_interest_enabled?: boolean }).daily_interest_enabled));
      setInterestRate(String((school as { daily_interest_rate_percent?: number }).daily_interest_rate_percent ?? 0.1));
    }
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSchoolRules = async () => {
    if (!schoolId) return;
    setSaving(true);
    const { error } = await supabase
      .from("schools")
      .update({
        early_payment_discount_enabled: earlyEnabled,
        early_payment_discount_percent: Number(earlyPct) || 0,
        early_payment_days_before: Number(earlyDays) || 5,
        daily_interest_enabled: interestEnabled,
        daily_interest_rate_percent: Number(interestRate) || 0,
      } as never)
      .eq("id", schoolId);
    setSaving(false);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else toast({ title: "Regras financeiras guardadas" });
  };

  const addScholarship = async () => {
    if (!schoolId || !form.student_id) {
      toast({ title: "Seleccione o aluno", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("scholarships").insert({
      school_id: schoolId,
      student_id: form.student_id,
      name: form.name.trim() || "Bolsa",
      discount_type: form.discount_type,
      discount_value: form.discount_type === "full" ? 100 : Number(form.discount_value) || 0,
      applies_to: form.applies_to,
      is_active: true,
    } as never);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else {
      toast({ title: "Bolsa criada" });
      setForm((f) => ({ ...f, student_id: "", name: "Bolsa" }));
      void load();
    }
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("scholarships").delete().eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else {
      toast({ title: "Removida" });
      void load();
    }
  };

  const runInterest = async () => {
    const { data, error } = await supabase.rpc("apply_daily_interest_fees");
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else toast({ title: "Juros aplicados", description: JSON.stringify(data) });
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pronto pagamento e juros de mora</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label>Desconto pronto pagamento</Label>
              <p className="text-xs text-muted-foreground">Aplicável se pago N dias antes do vencimento.</p>
            </div>
            <Switch checked={earlyEnabled} onCheckedChange={setEarlyEnabled} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>% desconto</Label>
              <Input type="number" value={earlyPct} onChange={(e) => setEarlyPct(e.target.value)} disabled={!earlyEnabled} />
            </div>
            <div>
              <Label>Dias antes do vencimento</Label>
              <Input type="number" value={earlyDays} onChange={(e) => setEarlyDays(e.target.value)} disabled={!earlyEnabled} />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t pt-3">
            <div>
              <Label>Juros de mora diários</Label>
              <p className="text-xs text-muted-foreground">Acumulam sobre amount_due após vencimento (além da multa).</p>
            </div>
            <Switch checked={interestEnabled} onCheckedChange={setInterestEnabled} />
          </div>
          <div>
            <Label>% ao dia</Label>
            <Input type="number" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} disabled={!interestEnabled} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void saveSchoolRules()} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Guardar regras
            </Button>
            <Button variant="outline" onClick={() => void runInterest()}>Aplicar juros agora</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bolsas (totais / parciais)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label>Aluno</Label>
              <Select value={form.student_id || undefined} onValueChange={(v) => setForm((f) => ({ ...f, student_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Seleccionar…" /></SelectTrigger>
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Nome</Label>
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <Label>Tipo</Label>
              <Select value={form.discount_type} onValueChange={(v) => setForm((f) => ({ ...f, discount_type: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="full">Total (100%)</SelectItem>
                  <SelectItem value="percent">Percentual</SelectItem>
                  <SelectItem value="fixed">Valor fixo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.discount_type !== "full" && (
              <div>
                <Label>Valor</Label>
                <Input type="number" value={form.discount_value} onChange={(e) => setForm((f) => ({ ...f, discount_value: e.target.value }))} />
              </div>
            )}
            <div>
              <Label>Aplica-se a</Label>
              <Select value={form.applies_to} onValueChange={(v) => setForm((f) => ({ ...f, applies_to: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tuition">Propinas</SelectItem>
                  <SelectItem value="enrollment">Matrícula</SelectItem>
                  <SelectItem value="all">Tudo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button onClick={() => void addScholarship()}><Plus className="mr-1 h-4 w-4" /> Adicionar bolsa</Button>

          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <ul className="divide-y rounded-md border">
              {rows.length === 0 && <li className="p-3 text-sm text-muted-foreground">Sem bolsas.</li>}
              {rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <div>
                    <div className="font-medium">{r.name} · {(r.student as { full_name?: string } | null)?.full_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.discount_type === "full" ? "100%" : r.discount_type === "percent" ? `${r.discount_value}%` : `${r.discount_value} AOA`}
                      {" · "}{r.applies_to}
                      {!r.is_active ? " · inactiva" : ""}
                    </div>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => void remove(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
