import { useState } from "react";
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
  onGenerated,
}: {
  schoolId: string | null;
  classrooms: Classroom[];
  onGenerated: () => void;
}) {
  const { selectedYearId } = useAcademicYear();
  const [classroomId, setClassroomId] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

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
      toast({ title: "Erro no gerador", description: error.message, variant: "destructive" });
      return;
    }
    const res = data as { created?: number; skipped?: number; errors?: unknown[] };
    toast({
      title: "Horário gerado",
      description: `Criadas ${res.created ?? 0} aulas. Ignoradas: ${res.skipped ?? 0}. Avisos: ${res.errors?.length ?? 0}.`,
    });
    onGenerated();
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-3 rounded-2xl border border-border p-4">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-5 w-5 text-pastel-yellow-foreground" />
        <div>
          <h3 className="font-semibold">Gerador inteligente</h3>
          <p className="text-sm text-muted-foreground">
            Aloca automaticamente aulas a partir da matriz curricular, blocos horários, salas e
            indisponibilidades docentes — respeitando o bloqueio de conflitos.
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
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
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          Substituir horário actual da turma
        </label>
      </div>
      <Button onClick={() => void run()} disabled={busy}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
        Gerar horário
      </Button>
    </div>
  );
}
