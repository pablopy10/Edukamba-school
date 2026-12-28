import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";

type YearLite = { id: string; label: string; is_active?: boolean | null };
type StudentLite = { id: string; full_name: string; classroom_id: string | null };
type ClassroomLite = { id: string; name: string };

type Scope = "all" | "classroom" | "students";

export function GenerateTuitionFeesDialog({
  open,
  onOpenChange,
  onGenerated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGenerated?: () => void;
}) {
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [years, setYears] = useState<YearLite[]>([]);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomLite[]>([]);
  const [yearId, setYearId] = useState("");
  const [scope, setScope] = useState<Scope>("students");
  const [classroomId, setClassroomId] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const { step, goTo, goNext, goBack } = useDialogSteps(open);
  const stepCount = 2;

  const load = useCallback(async () => {
    setLoading(true);
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .single();
    const sid = effectiveSchoolIdFromProfile(profile);
    setSchoolId(sid);
    if (!sid) {
      setLoading(false);
      return;
    }
    const [{ data: ys }, { data: studs }, { data: cls }] = await Promise.all([
      supabase.from("academic_years").select("id, label, is_active").eq("school_id", sid).order("start_date", { ascending: false }),
      supabase.from("students").select("id, full_name, classroom_id").eq("school_id", sid).order("full_name").limit(2000),
      supabase.from("classrooms").select("id, name").eq("school_id", sid).order("name"),
    ]);
    const yearRows = (ys as YearLite[]) || [];
    setYears(yearRows);
    setStudents((studs as StudentLite[]) || []);
    setClassrooms((cls as ClassroomLite[]) || []);
    const active = yearRows.find((y) => y.is_active) ?? yearRows[0];
    if (active) setYearId(active.id);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open) {
      setSelected({});
      setSearch("");
      setScope("students");
      void load();
    }
  }, [open, load]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (classroomId && s.classroom_id !== classroomId) return false;
      if (q && !s.full_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [students, search, classroomId]);

  const selectedIds = useMemo(() => Object.keys(selected).filter((k) => selected[k]), [selected]);

  const targetIds = useMemo(() => {
    if (scope === "all") return students.map((s) => s.id);
    if (scope === "classroom") {
      if (!classroomId) return [];
      return students.filter((s) => s.classroom_id === classroomId).map((s) => s.id);
    }
    return selectedIds;
  }, [scope, students, classroomId, selectedIds]);

  const toggle = (id: string) => setSelected((s) => ({ ...s, [id]: !s[id] }));

  const selectVisible = () => {
    const next: Record<string, boolean> = { ...selected };
    for (const s of filteredStudents) next[s.id] = true;
    setSelected(next);
  };

  const validateStep = (from: number) => {
    if (from === 1 && !yearId) {
      toast({ title: "Seleccione o ano letivo", variant: "destructive" });
      return false;
    }
    if (from === 1 && scope === "classroom" && !classroomId) {
      toast({ title: "Seleccione a turma", variant: "destructive" });
      return false;
    }
    if (from === 2 && !targetIds.length) {
      toast({ title: "Seleccione alunos", variant: "destructive" });
      return false;
    }
    return true;
  };

  const run = async () => {
    if (!schoolId || !yearId) return;
    if (!validateStep(2)) return;
    setRunning(true);
    let total = 0;
    let errors = 0;
    for (const studentId of targetIds) {
      const { data, error } = await supabase.rpc("generate_student_fees_for_year", {
        _student_id: studentId,
        _academic_year_id: yearId,
        _force_all: false,
      });
      if (error) {
        errors += 1;
        continue;
      }
      total += (data as number | null) ?? 0;
    }
    setRunning(false);
    if (errors && total === 0) {
      toast({
        title: "Não foi possível gerar",
        description: "Confirme se há regras de propina para estes alunos.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: total > 0 ? "Propinas geradas" : "Nada a criar",
      description:
        total > 0
          ? `${total} cobrança(s) criada(s) para ${targetIds.length} aluno(s) (meses já iniciados, até ao mês corrente).`
          : "Não havia meses em falta até ao mês corrente (já existem, ou não há calendário de propina para estes alunos).",
    });
    onOpenChange(false);
    onGenerated?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-4 overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>Gerar propinas</DialogTitle>
          <DialogDescription>
            Cria cobranças dos meses já iniciados (passados e o mês corrente, a partir do dia 1). Não duplica
            períodos que já existem, pagos ou em aberto. Meses futuros ficam de fora.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
          <DialogStepNav
            current={step}
            onSelect={(target) => goTo(target, validateStep)}
            steps={[
              { label: "Âmbito", hint: "Ano letivo e quem entra na geração." },
              { label: "Alunos", hint: "Confirme os alunos a processar." },
            ]}
          />
          <div className="min-h-0 flex-1 overflow-y-auto pr-1 grid content-start gap-3">
            {step === 1 && (
            <>
            <div className="grid gap-2">
              <Label>Ano letivo</Label>
              <Select value={yearId} onValueChange={setYearId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.label}
                      {y.is_active ? " (activo)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label>Alvo</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as Scope)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="students">Alunos seleccionados</SelectItem>
                  <SelectItem value="classroom">Uma turma</SelectItem>
                  <SelectItem value="all">Todos os alunos</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(scope === "classroom" || scope === "students") && (
              <div className="grid gap-2">
                <Label>Turma {scope === "students" ? "(filtro)" : ""}</Label>
                <Select value={classroomId || "all"} onValueChange={(v) => setClassroomId(v === "all" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="Todas" /></SelectTrigger>
                  <SelectContent>
                    {scope === "students" && <SelectItem value="all">Todas</SelectItem>}
                    {classrooms.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            </>
            )}

            {step === 2 && scope === "students" && (
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Alunos ({selectedIds.length})</Label>
                  <Button type="button" size="sm" variant="ghost" onClick={selectVisible}>
                    Seleccionar visíveis
                  </Button>
                </div>
                <Input
                  placeholder="Pesquisar…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <ul className="space-y-1 rounded-md border p-2">
                    {filteredStudents.length === 0 && (
                      <li className="px-1 py-2 text-sm text-muted-foreground">Sem alunos.</li>
                    )}
                    {filteredStudents.map((s) => (
                      <li key={s.id}>
                        <label className="flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/60">
                          <Checkbox checked={!!selected[s.id]} onCheckedChange={() => toggle(s.id)} />
                          <span className="truncate">{s.full_name}</span>
                        </label>
                      </li>
                    ))}
                </ul>
              </div>
            )}

            {step === 2 && (
            <p className="text-xs text-muted-foreground">
              {targetIds.length} aluno(s) serão processados. Só entram períodos com vencimento no passado ou no mês
              corrente.
            </p>
            )}
          </div>
          </>
        )}

        {!loading && (
        <DialogStepFooter
          step={step}
          stepCount={stepCount}
          loading={running}
          onCancel={() => onOpenChange(false)}
          onBack={goBack}
          onContinue={() => (step === stepCount ? void run() : goNext(stepCount, validateStep))}
          cancelLabel="Cancelar"
          backLabel="Voltar"
          continueLabel="Continuar"
          submitLabel="Gerar"
          savingLabel="A gerar..."
        />
        )}
      </DialogContent>
    </Dialog>
  );
}
