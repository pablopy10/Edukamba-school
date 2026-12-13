import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";

type Topic = { id: string; title: string; planned_hours: number; sort_order: number };
type Coverage = {
  planned_hours: number;
  taught_hours: number;
  topics: Array<{ id: string; title: string; planned_hours: number; taught_hours: number; pct: number }>;
};

export function ProgramCoveragePanel({
  schoolId,
  subjectId,
  classroomId,
  canEdit,
}: {
  schoolId: string | null;
  subjectId: string;
  classroomId?: string | null;
  canEdit: boolean;
}) {
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [hours, setHours] = useState("2");
  const [planTitle, setPlanTitle] = useState("");
  const [planObjectives, setPlanObjectives] = useState("");
  const [plans, setPlans] = useState<Array<{ id: string; title: string; planned_date: string | null }>>([]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: cov }, { data: tops }, { data: pls }] = await Promise.all([
      supabase.rpc("program_coverage_for_subject" as never, {
        p_subject_id: subjectId,
        p_classroom_id: classroomId || null,
      } as never),
      supabase
        .from("program_topics" as never)
        .select("id, title, planned_hours, sort_order")
        .eq("subject_id", subjectId)
        .eq("school_id", schoolId)
        .order("sort_order"),
      supabase
        .from("lesson_plans" as never)
        .select("id, title, planned_date")
        .eq("subject_id", subjectId)
        .eq("school_id", schoolId)
        .order("planned_date", { ascending: false })
        .limit(20),
    ]);
    setCoverage((cov as Coverage) ?? null);
    setTopics((tops as unknown as Topic[]) ?? []);
    setPlans((pls as unknown as Array<{ id: string; title: string; planned_date: string | null }>) ?? []);
    setLoading(false);
  }, [schoolId, subjectId, classroomId]);

  useEffect(() => {
    void load();
  }, [load]);

  const addTopic = async () => {
    if (!schoolId || !title.trim()) return;
    const { error } = await supabase.from("program_topics" as never).insert({
      school_id: schoolId,
      subject_id: subjectId,
      title: title.trim(),
      planned_hours: Number(hours) || 1,
      sort_order: topics.length,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setTitle("");
    void load();
  };

  const removeTopic = async (id: string) => {
    await supabase.from("program_topics" as never).delete().eq("id", id);
    void load();
  };

  const addPlan = async () => {
    if (!schoolId || !planTitle.trim()) return;
    const { data: userRes } = await supabase.auth.getUser();
    const { error } = await supabase.from("lesson_plans" as never).insert({
      school_id: schoolId,
      subject_id: subjectId,
      classroom_id: classroomId || null,
      teacher_id: userRes.user?.id ?? null,
      title: planTitle.trim(),
      objectives: planObjectives.trim() || null,
      planned_date: new Date().toISOString().slice(0, 10),
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setPlanTitle("");
    setPlanObjectives("");
    toast({ title: "Plano de aula criado" });
    void load();
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  const pct =
    coverage && coverage.planned_hours > 0
      ? Math.min(100, Math.round((coverage.taught_hours / coverage.planned_hours) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cumprimento do programa</p>
        <p className="mt-1 text-3xl font-bold">{pct}%</p>
        <p className="text-sm text-muted-foreground">
          {coverage?.taught_hours ?? 0} h dadas / {coverage?.planned_hours ?? 0} h previstas
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-pastel-green transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <section className="space-y-2">
        <h4 className="font-semibold">Unidades / tópicos do programa</h4>
        {canEdit && (
          <div className="grid gap-2 sm:grid-cols-3">
            <Input placeholder="Título do tópico" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input type="number" min={0.5} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} />
            <Button onClick={() => void addTopic()}>
              <Plus className="mr-2 h-4 w-4" /> Tópico
            </Button>
          </div>
        )}
        <ul className="divide-y rounded-xl border text-sm">
          {(coverage?.topics ?? topics.map((t) => ({ ...t, taught_hours: 0, pct: 0 }))).map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div>
                <p className="font-medium">{t.title}</p>
                <p className="text-xs text-muted-foreground">
                  {t.taught_hours}/{t.planned_hours} h · {t.pct}%
                </p>
              </div>
              {canEdit && (
                <Button size="icon" variant="ghost" onClick={() => void removeTopic(t.id)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </li>
          ))}
          {(coverage?.topics?.length ?? topics.length) === 0 && (
            <li className="px-3 py-6 text-center text-muted-foreground">Sem tópicos — defina o programa.</li>
          )}
        </ul>
      </section>

      <section className="space-y-2">
        <h4 className="font-semibold">Planos de aula</h4>
        {canEdit && (
          <div className="space-y-2">
            <Input placeholder="Título do plano" value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} />
            <Textarea
              placeholder="Objectivos / actividades"
              rows={2}
              value={planObjectives}
              onChange={(e) => setPlanObjectives(e.target.value)}
            />
            <Button onClick={() => void addPlan()}>
              <Plus className="mr-2 h-4 w-4" /> Plano
            </Button>
          </div>
        )}
        <ul className="divide-y rounded-xl border text-sm">
          {plans.map((p) => (
            <li key={p.id} className="px-3 py-2">
              <p className="font-medium">{p.title}</p>
              <p className="text-xs text-muted-foreground">{p.planned_date ?? "—"}</p>
            </li>
          ))}
          {plans.length === 0 && (
            <li className="px-3 py-6 text-center text-muted-foreground">Sem planos de aula.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
