import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

type RecordRow = {
  id: string;
  record_type: string;
  title: string;
  description: string | null;
  occurred_on: string;
  suspension_days: number | null;
};

type AbsenceRisk = {
  unjustified_absences: number;
  max_allowed: number;
  at_risk: boolean;
  remaining: number;
};

const TYPES = [
  { id: "praise", label: "Elogio" },
  { id: "warning", label: "Advertência" },
  { id: "suspension", label: "Suspensão" },
  { id: "note", label: "Nota disciplinar" },
];

export function StudentDisciplinePanel({
  studentId,
  schoolId,
  canEdit,
}: {
  studentId: string;
  schoolId: string | null;
  canEdit: boolean;
}) {
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [risk, setRisk] = useState<AbsenceRisk | null>(null);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState("warning");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [days, setDays] = useState("1");

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data }, { data: riskData }] = await Promise.all([
      supabase
        .from("student_discipline_records" as never)
        .select("id, record_type, title, description, occurred_on, suspension_days")
        .eq("student_id", studentId)
        .order("occurred_on", { ascending: false }),
      supabase.rpc("student_absence_risk" as never, { p_student_id: studentId } as never),
    ]);
    setRows((data as unknown as RecordRow[]) ?? []);
    setRisk((riskData as AbsenceRisk) ?? null);
    setLoading(false);
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!schoolId || !title.trim()) {
      toast({ title: "Título obrigatório", variant: "destructive" });
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    const { error } = await supabase.from("student_discipline_records" as never).insert({
      school_id: schoolId,
      student_id: studentId,
      record_type: type,
      title: title.trim(),
      description: description.trim() || null,
      suspension_days: type === "suspension" ? Number(days) || 1 : null,
      created_by: userRes.user?.id ?? null,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setTitle("");
    setDescription("");
    toast({ title: "Ocorrência registada" });
    void load();
  };

  const remove = async (id: string) => {
    await supabase.from("student_discipline_records" as never).delete().eq("id", id);
    void load();
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-5">
      {risk && (
        <div
          className={`flex items-start gap-3 rounded-xl border p-3 ${
            risk.at_risk ? "border-destructive/40 bg-destructive/5" : "border-border"
          }`}
        >
          <AlertTriangle className={`mt-0.5 h-5 w-5 ${risk.at_risk ? "text-destructive" : "text-muted-foreground"}`} />
          <div>
            <p className="font-semibold">
              {risk.at_risk ? "Risco de reprovação por faltas" : "Assiduidade dentro do limite"}
            </p>
            <p className="text-sm text-muted-foreground">
              {risk.unjustified_absences} faltas injustificadas / {risk.max_allowed} permitidas
              {!risk.at_risk ? ` (${risk.remaining} restantes)` : ""}.
            </p>
          </div>
        </div>
      )}

      <h3 className="font-semibold">Ocorrências disciplinares</h3>
      {canEdit && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Select value={type} onValueChange={setType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {type === "suspension" && (
            <Input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="Dias" />
          )}
          <Input
            className="sm:col-span-2"
            placeholder="Título"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            className="sm:col-span-2"
            rows={2}
            placeholder="Descrição"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Button onClick={() => void add()}>
            <Plus className="mr-2 h-4 w-4" /> Registar
          </Button>
        </div>
      )}
      <ul className="divide-y rounded-xl border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-2 px-3 py-2">
            <div>
              <p className="font-medium">
                {TYPES.find((t) => t.id === r.record_type)?.label ?? r.record_type}: {r.title}
              </p>
              <p className="text-xs text-muted-foreground">
                {new Date(r.occurred_on).toLocaleDateString("pt-PT")}
                {r.suspension_days ? ` · ${r.suspension_days} dias` : ""}
              </p>
              {r.description ? <p className="mt-1 text-muted-foreground">{r.description}</p> : null}
            </div>
            {canEdit && (
              <Button size="icon" variant="ghost" onClick={() => void remove(r.id)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-3 py-6 text-center text-muted-foreground">Sem ocorrências.</li>
        )}
      </ul>
    </div>
  );
}
