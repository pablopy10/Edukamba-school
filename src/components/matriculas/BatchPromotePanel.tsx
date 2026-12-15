import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAcademicYear } from "@/context/AcademicYearContext";

type YearOpt = { id: string; label: string };
type ClassroomOpt = { id: string; name: string; grade_level: string | null; academic_year_id: string | null };
type Candidate = {
  student_id: string;
  student_name: string;
  from_classroom_id: string | null;
  from_classroom_name: string | null;
  grade_level: string | null;
  result: string | null;
  has_debt: boolean;
  target_classroom_id: string;
  selected: boolean;
};

export function BatchPromotePanel({ schoolId }: { schoolId: string | null }) {
  const { years } = useAcademicYear();
  const [fromYearId, setFromYearId] = useState<string>("");
  const [toYearId, setToYearId] = useState<string>("");
  const [classrooms, setClassrooms] = useState<ClassroomOpt[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [blockDebtors, setBlockDebtors] = useState(true);

  const yearOpts: YearOpt[] = useMemo(
    () => (years ?? []).map((y) => ({ id: y.id, label: y.label || y.id })),
    [years],
  );

  useEffect(() => {
    if (!schoolId) return;
    void (async () => {
      const { data } = await supabase
        .from("classrooms")
        .select("id, name, grade_level, academic_year_id")
        .eq("school_id", schoolId);
      setClassrooms((data as ClassroomOpt[]) ?? []);
    })();
  }, [schoolId]);

  const toYearClassrooms = useMemo(
    () => classrooms.filter((c) => c.academic_year_id === toYearId),
    [classrooms, toYearId],
  );

  const loadCandidates = useCallback(async () => {
    if (!fromYearId || !toYearId) return;
    setLoading(true);
    const { data: enrollments, error } = await supabase
      .from("enrollments")
      .select(
        "student_id, result, classroom_id, students(id, full_name), classrooms(id, name, grade_level)",
      )
      .eq("academic_year_id", fromYearId)
      .eq("status", "ACTIVE");

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      setCandidates([]);
      setLoading(false);
      return;
    }

    const rows = (enrollments ?? []) as unknown as Array<{
      student_id: string;
      result: string | null;
      classroom_id: string | null;
      students: { id: string; full_name: string } | null;
      classrooms: { id: string; name: string; grade_level: string | null } | null;
    }>;

    const next: Candidate[] = [];
    for (const row of rows) {
      if (!row.student_id || !row.students) continue;
      const { data: debt } = await supabase.rpc("student_has_overdue_fees" as never, {
        p_student_id: row.student_id,
      } as never);
      const approved = !row.result || row.result === "APROVADO";
      const matchClassroom =
        toYearClassrooms.find((c) => c.grade_level && c.grade_level === row.classrooms?.grade_level)?.id ||
        toYearClassrooms[0]?.id ||
        "";
      next.push({
        student_id: row.student_id,
        student_name: row.students.full_name,
        from_classroom_id: row.classroom_id,
        from_classroom_name: row.classrooms?.name ?? null,
        grade_level: row.classrooms?.grade_level ?? null,
        result: row.result,
        has_debt: Boolean(debt),
        target_classroom_id: matchClassroom,
        selected: approved && !(Boolean(debt) && blockDebtors),
      });
    }
    setCandidates(next);
    setLoading(false);
  }, [fromYearId, toYearId, toYearClassrooms, blockDebtors]);

  useEffect(() => {
    if (fromYearId && toYearId) void loadCandidates();
  }, [fromYearId, toYearId, loadCandidates]);

  const runPromote = async () => {
    const items = candidates
      .filter((c) => c.selected && c.target_classroom_id)
      .map((c) => ({ student_id: c.student_id, classroom_id: c.target_classroom_id }));
    if (items.length === 0) {
      toast({ title: "Seleccione pelo menos um aluno com turma de destino", variant: "destructive" });
      return;
    }
    setRunning(true);
    const { data, error } = await supabase.rpc("batch_promote_enrollments" as never, {
      p_from_year_id: fromYearId,
      p_to_year_id: toYearId,
      p_items: items,
      p_block_debtors: blockDebtors,
    } as never);
    setRunning(false);
    if (error) {
      toast({ title: "Erro na promoção", description: error.message, variant: "destructive" });
      return;
    }
    const res = data as {
      created?: number;
      skipped_debtors?: number;
      skipped_duplicates?: number;
    };
    toast({
      title: "Promoção concluída",
      description: `Criadas: ${res.created ?? 0}. Devedores: ${res.skipped_debtors ?? 0}. Duplicados: ${res.skipped_duplicates ?? 0}.`,
    });
    void loadCandidates();
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Promove em lote alunos com matrícula activa no ano de origem para o novo ano (cria nova matrícula na turma de
        destino). As turmas e matrículas do ano de origem mantêm-se no histórico. Devedores podem ser bloqueados
        automaticamente (regularizam em Propinas / Cobranças).
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Ano de origem</Label>
          <Select value={fromYearId} onValueChange={setFromYearId}>
            <SelectTrigger>
              <SelectValue placeholder="Seleccionar" />
            </SelectTrigger>
            <SelectContent>
              {yearOpts.map((y) => (
                <SelectItem key={y.id} value={y.id}>
                  {y.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Ano de destino</Label>
          <Select value={toYearId} onValueChange={setToYearId}>
            <SelectTrigger>
              <SelectValue placeholder="Seleccionar" />
            </SelectTrigger>
            <SelectContent>
              {yearOpts.map((y) => (
                <SelectItem key={y.id} value={y.id}>
                  {y.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={blockDebtors} onChange={(e) => setBlockDebtors(e.target.checked)} />
        Bloquear renovação de alunos com propinas/taxas em atraso
      </label>

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : candidates.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Sel.</th>
                <th className="px-3 py-2 text-left">Aluno</th>
                <th className="px-3 py-2 text-left">Origem</th>
                <th className="px-3 py-2 text-left">Resultado</th>
                <th className="px-3 py-2 text-left">Dívida</th>
                <th className="px-3 py-2 text-left">Turma destino</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.student_id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={c.selected}
                      disabled={c.has_debt && blockDebtors}
                      onChange={(e) =>
                        setCandidates((prev) =>
                          prev.map((x) =>
                            x.student_id === c.student_id ? { ...x, selected: e.target.checked } : x,
                          ),
                        )
                      }
                    />
                  </td>
                  <td className="px-3 py-2 font-medium">{c.student_name}</td>
                  <td className="px-3 py-2">{c.from_classroom_name || "—"}</td>
                  <td className="px-3 py-2">{c.result || "—"}</td>
                  <td className="px-3 py-2">
                    {c.has_debt ? (
                      <span className="text-destructive">Em atraso</span>
                    ) : (
                      <span className="text-emerald-700">OK</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <select
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      value={c.target_classroom_id}
                      onChange={(e) =>
                        setCandidates((prev) =>
                          prev.map((x) =>
                            x.student_id === c.student_id
                              ? { ...x, target_classroom_id: e.target.value }
                              : x,
                          ),
                        )
                      }
                    >
                      <option value="">—</option>
                      {toYearClassrooms.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : fromYearId && toYearId ? (
        <p className="text-sm text-muted-foreground">Sem candidatos neste ano.</p>
      ) : null}

      <Button onClick={() => void runPromote()} disabled={running || candidates.every((c) => !c.selected)}>
        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : "Promover seleccionados"}
      </Button>
    </div>
  );
}
