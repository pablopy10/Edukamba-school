import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAcademicYear } from "@/context/AcademicYearContext";

type Classroom = { id: string; name: string };

export function GenerateTimetablePanel({
  schoolId,
  classrooms,
  initialClassroomId,
  onGenerated,
}: {
  schoolId: string | null;
  classrooms: Classroom[];
  initialClassroomId?: string;
  onGenerated: () => void;
}) {
  const { selectedYearId } = useAcademicYear();
  const [classroomId, setClassroomId] = useState(initialClassroomId ?? "");
  const [overwrite, setOverwrite] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialClassroomId) setClassroomId(initialClassroomId);
  }, [initialClassroomId]);

  const run = async () => {
    if (!classroomId) {
      toast({ title: "Seleccione uma turma", variant: "destructive" });
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("generate_timetable_from_curriculum" as never, {
      p_classroom_id: classroomId,
      p_academic_year_id: selectedYearId || null,
      p_overwrite: overwrite,
    } as never);
    setBusy(false);
    if (error) {
      toast({ title: "Não foi possível gerar", description: error.message, variant: "destructive" });
      return;
    }
    const res = data as { created?: number };
    toast({
      title: "Horário preenchido",
      description: `${res.created ?? 0} aulas criadas para a turma. Pode editar ou arrastar na grelha.`,
    });
    onGenerated();
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Preenche a semana com as disciplinas da escola (cerca de 1–2 aulas por disciplina), espalhando
        cada disciplina por dias diferentes. Depois ajuste professor, sala ou horário na grelha.
      </p>
      <div className="space-y-2">
        <Label>Turma</Label>
        <Select value={classroomId} onValueChange={setClassroomId}>
          <SelectTrigger>
            <SelectValue placeholder="Seleccionar turma" />
          </SelectTrigger>
          <SelectContent>
            {classrooms.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
        Limpar e substituir o horário actual desta turma
      </label>
      <Button onClick={() => void run()} disabled={busy} className="w-full sm:w-auto">
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
        Preencher horário
      </Button>
    </div>
  );
}
