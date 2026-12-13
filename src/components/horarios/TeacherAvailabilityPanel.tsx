import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

const DAYS = [
  { id: 1, label: "Segunda" },
  { id: 2, label: "Terça" },
  { id: 3, label: "Quarta" },
  { id: 4, label: "Quinta" },
  { id: 5, label: "Sexta" },
  { id: 6, label: "Sábado" },
];

type Teacher = { profile_id: string; name: string };
type Row = {
  id: string;
  teacher_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_available: boolean;
};

export function TeacherAvailabilityPanel({ schoolId }: { schoolId: string | null }) {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [teacherId, setTeacherId] = useState("");
  const [day, setDay] = useState("1");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("12:00");
  const [available, setAvailable] = useState("false");

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: tch }, { data: av }] = await Promise.all([
      supabase
        .from("teachers")
        .select("profile_id, profiles(full_name)")
        .eq("school_id", schoolId)
        .not("profile_id", "is", null),
      supabase
        .from("teacher_availabilities" as never)
        .select("id, teacher_id, day_of_week, start_time, end_time, is_available")
        .eq("school_id", schoolId)
        .order("day_of_week"),
    ]);
    setTeachers(
      ((tch ?? []) as Array<{ profile_id: string | null; profiles: { full_name: string } | null }>)
        .filter((t) => t.profile_id)
        .map((t) => ({ profile_id: t.profile_id!, name: t.profiles?.full_name ?? "—" })),
    );
    setRows((av as unknown as Row[]) ?? []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!schoolId || !teacherId) return;
    const { error } = await supabase.from("teacher_availabilities" as never).insert({
      school_id: schoolId,
      teacher_id: teacherId,
      day_of_week: Number(day),
      start_time: start.length === 5 ? `${start}:00` : start,
      end_time: end.length === 5 ? `${end}:00` : end,
      is_available: available === "true",
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Disponibilidade guardada" });
    void load();
  };

  const remove = async (id: string) => {
    await supabase.from("teacher_availabilities" as never).delete().eq("id", id);
    void load();
  };

  if (!schoolId) return null;
  if (loading) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Marque janelas de <strong>indisponibilidade</strong> (ou disponibilidade) dos professores. O gerador evita
        slots marcados como indisponíveis.
      </p>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Select value={teacherId} onValueChange={setTeacherId}>
          <SelectTrigger>
            <SelectValue placeholder="Professor" />
          </SelectTrigger>
          <SelectContent>
            {teachers.map((t) => (
              <SelectItem key={t.profile_id} value={t.profile_id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={day} onValueChange={setDay}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DAYS.map((d) => (
              <SelectItem key={d.id} value={String(d.id)}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        <Select value={available} onValueChange={setAvailable}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="false">Indisponível</SelectItem>
            <SelectItem value="true">Disponível</SelectItem>
          </SelectContent>
        </Select>
        <Button onClick={() => void add()}>
          <Plus className="mr-2 h-4 w-4" /> Guardar
        </Button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between px-3 py-2">
            <span>
              {teachers.find((t) => t.profile_id === r.teacher_id)?.name ?? "Professor"} ·{" "}
              {DAYS.find((d) => d.id === r.day_of_week)?.label} · {String(r.start_time).slice(0, 5)}–
              {String(r.end_time).slice(0, 5)} ·{" "}
              <span className={r.is_available ? "text-emerald-700" : "text-destructive"}>
                {r.is_available ? "Disponível" : "Indisponível"}
              </span>
            </span>
            <Button size="icon" variant="ghost" onClick={() => void remove(r.id)}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-3 py-6 text-center text-muted-foreground">Sem regras de disponibilidade.</li>
        )}
      </ul>
    </div>
  );
}
