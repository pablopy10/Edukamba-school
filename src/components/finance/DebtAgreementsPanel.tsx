import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus } from "lucide-react";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type Agreement = {
  id: string;
  title: string;
  total_amount: number;
  installment_count: number;
  status: string;
  student_id: string;
  student?: { full_name: string } | null;
};

type Installment = {
  id: string;
  installment_number: number;
  amount: number;
  due_date: string;
  is_paid: boolean;
};

export function DebtAgreementsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<Agreement[]>([]);
  const [students, setStudents] = useState<{ id: string; full_name: string; parent_id: string | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    student_id: "",
    title: "Acordo de dívida",
    total_amount: "",
    installment_count: "3",
    first_due: new Date().toISOString().slice(0, 10),
  });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [installments, setInstallments] = useState<Installment[]>([]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: ag }, { data: studs }] = await Promise.all([
      supabase
        .from("debt_agreements")
        .select("id, title, total_amount, installment_count, status, student_id, student:students(full_name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false }),
      supabase.from("students").select("id, full_name, parent_id").eq("school_id", schoolId).order("full_name").limit(500),
    ]);
    setRows((ag as Agreement[]) || []);
    setStudents(studs || []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createAgreement = async () => {
    if (!schoolId || !form.student_id) {
      toast({ title: "Seleccione o aluno", variant: "destructive" });
      return;
    }
    const total = Number(form.total_amount);
    const count = Math.max(2, Number(form.installment_count) || 2);
    if (!Number.isFinite(total) || total <= 0) {
      toast({ title: "Valor inválido", variant: "destructive" });
      return;
    }
    const stud = students.find((s) => s.id === form.student_id);
    const { data: user } = await supabase.auth.getUser();
    const { data: ag, error } = await supabase
      .from("debt_agreements")
      .insert({
        school_id: schoolId,
        student_id: form.student_id,
        parent_id: stud?.parent_id || null,
        title: form.title.trim() || "Acordo de dívida",
        total_amount: total,
        installment_count: count,
        status: "active",
        created_by: user.user?.id || null,
      } as never)
      .select("id")
      .single();

    if (error || !ag) {
      toast({ title: "Erro", description: error?.message, variant: "destructive" });
      return;
    }

    const base = Math.floor((total / count) * 100) / 100;
    const parts: { agreement_id: string; school_id: string; installment_number: number; amount: number; due_date: string }[] = [];
    let sum = 0;
    const start = new Date(form.first_due + "T12:00:00");
    for (let i = 1; i <= count; i++) {
      const due = new Date(start);
      due.setMonth(due.getMonth() + (i - 1));
      const amount = i === count ? Math.round((total - sum) * 100) / 100 : base;
      sum += amount;
      parts.push({
        agreement_id: ag.id,
        school_id: schoolId,
        installment_number: i,
        amount,
        due_date: due.toISOString().slice(0, 10),
      });
    }
    const { error: iErr } = await supabase.from("debt_agreement_installments").insert(parts as never);
    if (iErr) toast({ title: "Parcelas", description: iErr.message, variant: "destructive" });
    else toast({ title: "Acordo criado", description: `${count} prestações` });
    setForm((f) => ({ ...f, student_id: "", total_amount: "" }));
    void load();
  };

  const openInstallments = async (id: string) => {
    setExpanded(id);
    const { data } = await supabase
      .from("debt_agreement_installments")
      .select("id, installment_number, amount, due_date, is_paid")
      .eq("agreement_id", id)
      .order("installment_number");
    setInstallments((data as Installment[]) || []);
  };

  const markPaid = async (instId: string) => {
    const { error } = await supabase
      .from("debt_agreement_installments")
      .update({ is_paid: true, paid_at: new Date().toISOString() } as never)
      .eq("id", instId);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else if (expanded) void openInstallments(expanded);
  };

  if (!schoolId) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Acordos de dívida parcelada</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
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
            <Label>Título</Label>
            <Input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div>
            <Label>Total AOA</Label>
            <Input type="number" value={form.total_amount} onChange={(e) => setForm((f) => ({ ...f, total_amount: e.target.value }))} />
          </div>
          <div>
            <Label>Nº prestações</Label>
            <Input type="number" min={2} value={form.installment_count} onChange={(e) => setForm((f) => ({ ...f, installment_count: e.target.value }))} />
          </div>
          <div>
            <Label>1.ª prestação</Label>
            <Input type="date" value={form.first_due} onChange={(e) => setForm((f) => ({ ...f, first_due: e.target.value }))} />
          </div>
        </div>
        <Button onClick={() => void createAgreement()}><Plus className="mr-1 h-4 w-4" /> Criar acordo</Button>

        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{r.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {(r.student as { full_name?: string } | null)?.full_name} · {fmtAOA(r.total_amount)} · {r.installment_count}x
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={r.status === "active" ? "default" : "secondary"}>{r.status}</Badge>
                    <Button size="sm" variant="outline" onClick={() => void openInstallments(r.id)}>Prestações</Button>
                  </div>
                </div>
                {expanded === r.id && (
                  <ul className="mt-2 space-y-1 border-t pt-2">
                    {installments.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-2 text-xs">
                        <span>#{i.installment_number} · {i.due_date} · {fmtAOA(i.amount)}</span>
                        {i.is_paid ? (
                          <Badge variant="secondary">Pago</Badge>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => void markPaid(i.id)}>Marcar pago</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
