import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type Agreement = {
  id: string;
  title: string;
  total_amount: number;
  installment_count: number;
  status: string;
  student_id: string;
  notes: string | null;
  student?: { full_name: string } | null;
};

type Installment = {
  id: string;
  installment_number: number;
  amount: number;
  due_date: string;
  is_paid: boolean;
};

type FormState = {
  student_id: string;
  title: string;
  total_amount: string;
  installment_count: string;
  first_due: string;
};

const emptyForm = (): FormState => ({
  student_id: "",
  title: "Acordo de dívida",
  total_amount: "",
  installment_count: "3",
  first_due: new Date().toISOString().slice(0, 10),
});

function buildInstallmentRows(
  agreementId: string,
  schoolId: string,
  total: number,
  count: number,
  firstDue: string,
) {
  const base = Math.floor((total / count) * 100) / 100;
  const parts: {
    agreement_id: string;
    school_id: string;
    installment_number: number;
    amount: number;
    due_date: string;
  }[] = [];
  let sum = 0;
  const start = new Date(`${firstDue}T12:00:00`);
  for (let i = 1; i <= count; i++) {
    const due = new Date(start);
    due.setMonth(due.getMonth() + (i - 1));
    const amount = i === count ? Math.round((total - sum) * 100) / 100 : base;
    sum += amount;
    parts.push({
      agreement_id: agreementId,
      school_id: schoolId,
      installment_number: i,
      amount,
      due_date: due.toISOString().slice(0, 10),
    });
  }
  return parts;
}

export function DebtAgreementsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<Agreement[]>([]);
  const [students, setStudents] = useState<{ id: string; full_name: string; parent_id: string | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [editing, setEditing] = useState<Agreement | null>(null);
  const { step, goTo, goNext, goBack } = useDialogSteps(!!editing);
  const stepCount = 2;
  const [editForm, setEditForm] = useState<FormState>(emptyForm());
  const [editStatus, setEditStatus] = useState("active");
  const [hasPaid, setHasPaid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Agreement | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: ag }, { data: studs }] = await Promise.all([
      supabase
        .from("debt_agreements")
        .select("id, title, total_amount, installment_count, status, student_id, notes, student:students(full_name)")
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

  const loadInstallments = async (id: string) => {
    const { data } = await supabase
      .from("debt_agreement_installments")
      .select("id, installment_number, amount, due_date, is_paid")
      .eq("agreement_id", id)
      .order("installment_number");
    return (data as Installment[]) || [];
  };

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
    if (!stud?.parent_id) {
      toast({
        title: "Encarregado em falta",
        description: "Atribua um encarregado ao aluno para gerar cobranças e alertas.",
        variant: "destructive",
      });
      return;
    }

    const { data, error } = await supabase.rpc("create_debt_agreement_with_charges" as never, {
      p_school_id: schoolId,
      p_student_id: form.student_id,
      p_title: form.title.trim() || "Acordo de dívida",
      p_total_amount: total,
      p_installment_count: count,
      p_first_due: form.first_due,
      p_notes: null,
    } as never);

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    const payload = data as { ok?: boolean; installment_count?: number; notified?: boolean } | null;
    toast({
      title: "Acordo criado",
      description: `${payload?.installment_count ?? count} prestações geradas como cobranças${
        payload?.notified ? " · encarregado notificado" : ""
      }`,
    });
    setForm(emptyForm());
    void load();
  };

  const openInstallments = async (id: string) => {
    setExpanded((cur) => (cur === id ? null : id));
    if (expanded === id) return;
    setInstallments(await loadInstallments(id));
  };

  const markPaid = async (instId: string) => {
    const { error } = await supabase
      .from("debt_agreement_installments")
      .update({ is_paid: true, paid_at: new Date().toISOString() } as never)
      .eq("id", instId);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else if (expanded) setInstallments(await loadInstallments(expanded));
  };

  const saveInstallment = async (inst: Installment) => {
    if (inst.is_paid) return;
    const { error } = await supabase
      .from("debt_agreement_installments")
      .update({ amount: inst.amount, due_date: inst.due_date } as never)
      .eq("id", inst.id);
    if (error) toast({ title: "Prestação", description: error.message, variant: "destructive" });
    else toast({ title: "Prestação actualizada" });
  };

  const openEdit = async (row: Agreement) => {
    const insts = await loadInstallments(row.id);
    const paid = insts.some((i) => i.is_paid);
    const firstUnpaid = insts.find((i) => !i.is_paid) ?? insts[0];
    setHasPaid(paid);
    setEditing(row);
    setEditStatus(row.status);
    setEditForm({
      student_id: row.student_id,
      title: row.title,
      total_amount: String(row.total_amount),
      installment_count: String(row.installment_count),
      first_due: firstUnpaid?.due_date || new Date().toISOString().slice(0, 10),
    });
  };

  const saveEdit = async () => {
    if (!schoolId || !editing) return;
    const title = editForm.title.trim() || "Acordo de dívida";
    const stud = students.find((s) => s.id === editForm.student_id);
    setSaving(true);

    if (hasPaid) {
      const { error } = await supabase
        .from("debt_agreements")
        .update({
          title,
          student_id: editForm.student_id || editing.student_id,
          parent_id: stud?.parent_id || null,
          status: editStatus,
          updated_at: new Date().toISOString(),
        } as never)
        .eq("id", editing.id);
      setSaving(false);
      if (error) {
        toast({ title: "Erro", description: error.message, variant: "destructive" });
        return;
      }
      toast({ title: "Acordo actualizado" });
      setEditing(null);
      void load();
      return;
    }

    const total = Number(editForm.total_amount);
    const count = Math.max(2, Number(editForm.installment_count) || 2);
    if (!Number.isFinite(total) || total <= 0) {
      setSaving(false);
      toast({ title: "Valor inválido", variant: "destructive" });
      return;
    }

    const { error } = await supabase
      .from("debt_agreements")
      .update({
        title,
        student_id: editForm.student_id || editing.student_id,
        parent_id: stud?.parent_id || null,
        total_amount: total,
        installment_count: count,
        status: editStatus,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", editing.id);

    if (error) {
      setSaving(false);
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }

    // Cancelar cobranças pendentes das prestações antigas antes de apagar
    const { data: oldInsts } = await supabase
      .from("debt_agreement_installments")
      .select("id, billing_item_id")
      .eq("agreement_id", editing.id);
    const billingIds = (oldInsts || [])
      .map((x) => (x as { billing_item_id?: string | null }).billing_item_id)
      .filter(Boolean) as string[];
    if (billingIds.length) {
      await supabase
        .from("billing_items")
        .update({ status: "CANCELLED", updated_at: new Date().toISOString() } as never)
        .in("id", billingIds)
        .eq("status", "PENDING");
    }

    const { error: delErr } = await supabase
      .from("debt_agreement_installments")
      .delete()
      .eq("agreement_id", editing.id);
    if (delErr) {
      setSaving(false);
      toast({ title: "Prestações", description: delErr.message, variant: "destructive" });
      return;
    }

    const { error: insErr } = await supabase
      .from("debt_agreement_installments")
      .insert(buildInstallmentRows(editing.id, schoolId, total, count, editForm.first_due) as never);

    setSaving(false);
    if (insErr) {
      toast({ title: "Prestações", description: insErr.message, variant: "destructive" });
      return;
    }

    toast({
      title: "Acordo actualizado",
      description: `${count} prestações e cobranças recalculadas`,
    });
    setEditing(null);
    if (expanded === editing.id) setInstallments(await loadInstallments(editing.id));
    void load();
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const { error } = await supabase.from("debt_agreements").delete().eq("id", toDelete.id);
    if (error) {
      toast({ title: "Não foi possível remover", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Acordo removido" });
    if (expanded === toDelete.id) {
      setExpanded(null);
      setInstallments([]);
    }
    setToDelete(null);
    void load();
  };

  if (!schoolId) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Acordos de dívida parcelada</CardTitle>
        <p className="text-sm text-muted-foreground">
          Ao criar um acordo, cada prestação gera uma cobrança na lista e o encarregado é alertado.
        </p>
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
            {rows.length === 0 && (
              <li className="text-sm text-muted-foreground">Ainda não há acordos.</li>
            )}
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
                    <Button size="icon" variant="outline" title="Editar" onClick={() => void openEdit(r)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="outline" title="Remover" onClick={() => setToDelete(r)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {expanded === r.id && (
                  <ul className="mt-2 space-y-1 border-t pt-2">
                    {installments.map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="flex flex-wrap items-center gap-2">
                          #{i.installment_number}
                          {i.is_paid ? (
                            <span>· {i.due_date} · {fmtAOA(i.amount)}</span>
                          ) : (
                            <>
                              <Input
                                type="date"
                                className="h-8 w-[140px]"
                                value={i.due_date}
                                onChange={(e) =>
                                  setInstallments((rows) =>
                                    rows.map((x) => (x.id === i.id ? { ...x, due_date: e.target.value } : x)),
                                  )
                                }
                                onBlur={() => void saveInstallment(i)}
                              />
                              <Input
                                type="number"
                                className="h-8 w-28"
                                value={i.amount}
                                onChange={(e) =>
                                  setInstallments((rows) =>
                                    rows.map((x) =>
                                      x.id === i.id ? { ...x, amount: Number(e.target.value) || 0 } : x,
                                    ),
                                  )
                                }
                                onBlur={() => void saveInstallment(installments.find((x) => x.id === i.id) ?? i)}
                              />
                            </>
                          )}
                        </span>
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

      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="flex max-h-[min(90dvh,44rem)] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Editar acordo</DialogTitle>
          </DialogHeader>
          <DialogStepNav
            current={step}
            onSelect={(target) => goTo(target)}
            steps={[
              { label: "Acordo", hint: "Aluno, título e estado." },
              { label: "Prestações", hint: "Valor, número e primeira data." },
            ]}
          />
          <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1">
            {step === 1 && (
            <>
            <div>
              <Label>Aluno</Label>
              <Select
                value={editForm.student_id || undefined}
                onValueChange={(v) => setEditForm((f) => ({ ...f, student_id: v }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Título</Label>
              <Input value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} />
            </div>
            <div>
              <Label>Estado</Label>
              <Select value={editStatus} onValueChange={setEditStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Activo</SelectItem>
                  <SelectItem value="completed">Concluído</SelectItem>
                  <SelectItem value="cancelled">Cancelado</SelectItem>
                  <SelectItem value="defaulted">Incumprido</SelectItem>
                </SelectContent>
              </Select>
            </div>
            </>
            )}
            {step === 2 && hasPaid ? (
              <p className="text-xs text-muted-foreground">
                Já há prestações pagas: o calendário e o total não são recalculados. Pode alterar aluno, título e estado.
              </p>
            ) : step === 2 ? (
              <>
                <div>
                  <Label>Total AOA</Label>
                  <Input
                    type="number"
                    value={editForm.total_amount}
                    onChange={(e) => setEditForm((f) => ({ ...f, total_amount: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Nº prestações</Label>
                  <Input
                    type="number"
                    min={2}
                    value={editForm.installment_count}
                    onChange={(e) => setEditForm((f) => ({ ...f, installment_count: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>1.ª prestação</Label>
                  <Input
                    type="date"
                    value={editForm.first_due}
                    onChange={(e) => setEditForm((f) => ({ ...f, first_due: e.target.value }))}
                  />
                </div>
                <p className="text-xs text-muted-foreground">As prestações em aberto serão recalculadas.</p>
              </>
            ) : null}
          </div>
          <DialogStepFooter
            step={step}
            stepCount={stepCount}
            loading={saving}
            onCancel={() => setEditing(null)}
            onBack={goBack}
            onContinue={() => (step === stepCount ? void saveEdit() : goNext(stepCount))}
            cancelLabel="Cancelar"
            backLabel="Voltar"
            continueLabel="Continuar"
            submitLabel="Guardar"
            savingLabel="A guardar..."
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => { if (!open) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover acordo?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `«${toDelete.title}» e as respectivas prestações serão apagados. Esta acção não pode ser desfeita.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
