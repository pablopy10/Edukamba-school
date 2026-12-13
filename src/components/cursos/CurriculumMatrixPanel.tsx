import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { GRADE_LEVELS } from "@/lib/grade-levels";
import { useAcademicYear } from "@/context/AcademicYearContext";

type Course = { id: string; name: string };
type Subject = { id: string; name: string };
type Specialty = { id: string; course_id: string; name: string; code: string | null };
type MatrixRow = {
  id: string;
  course_id: string;
  specialty_id: string | null;
  grade_level: string;
  subject_id: string;
  weekly_hours: number;
  subject?: { name: string } | null;
  course?: { name: string } | null;
  specialty?: { name: string } | null;
};

export function CurriculumMatrixPanel({ schoolId }: { schoolId: string | null }) {
  const { selectedYearId } = useAcademicYear();
  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [specCourseId, setSpecCourseId] = useState("");
  const [specName, setSpecName] = useState("");
  const [specCode, setSpecCode] = useState("");

  const [mCourseId, setMCourseId] = useState("");
  const [mSpecialtyId, setMSpecialtyId] = useState<string>("none");
  const [mGrade, setMGrade] = useState<string>(GRADE_LEVELS[2] ?? "Ensino Primário");
  const [mSubjectId, setMSubjectId] = useState("");
  const [mHours, setMHours] = useState("2");

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [c, s, sp, m] = await Promise.all([
      supabase.from("courses").select("id, name").eq("school_id", schoolId).order("name"),
      supabase.from("subjects").select("id, name").eq("school_id", schoolId).order("name"),
      supabase.from("course_specialties" as never).select("id, course_id, name, code").eq("school_id", schoolId).order("name"),
      supabase
        .from("curriculum_matrix" as never)
        .select(
          "id, course_id, specialty_id, grade_level, subject_id, weekly_hours, subject:subjects(name), course:courses(name), specialty:course_specialties(name)",
        )
        .eq("school_id", schoolId)
        .order("grade_level"),
    ]);
    setCourses((c.data as Course[]) ?? []);
    setSubjects((s.data as Subject[]) ?? []);
    setSpecialties((sp.data as unknown as Specialty[]) ?? []);
    setRows((m.data as unknown as MatrixRow[]) ?? []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const addSpecialty = async () => {
    if (!schoolId || !specCourseId || !specName.trim()) {
      toast({ title: "Curso e nome da especialidade obrigatórios", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("course_specialties" as never).insert({
      school_id: schoolId,
      course_id: specCourseId,
      name: specName.trim(),
      code: specCode.trim() || null,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setSpecName("");
    setSpecCode("");
    toast({ title: "Especialidade criada" });
    void load();
  };

  const removeSpecialty = async (id: string) => {
    const { error } = await supabase.from("course_specialties" as never).delete().eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else void load();
  };

  const addMatrix = async () => {
    if (!schoolId || !mCourseId || !mSubjectId || !mGrade) {
      toast({ title: "Preencha curso, grau e disciplina", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("curriculum_matrix" as never).insert({
      school_id: schoolId,
      academic_year_id: selectedYearId || null,
      course_id: mCourseId,
      specialty_id: mSpecialtyId === "none" ? null : mSpecialtyId,
      grade_level: mGrade,
      subject_id: mSubjectId,
      weekly_hours: Number(mHours) || 1,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Linha curricular adicionada" });
    void load();
  };

  const removeMatrix = async (id: string) => {
    const { error } = await supabase.from("curriculum_matrix" as never).delete().eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else void load();
  };

  const specsForCourse = specialties.filter((s) => s.course_id === mCourseId);

  if (!schoolId) return null;
  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-base font-semibold">Especialidades (Ensino Médio / Técnico)</h3>
        <div className="grid gap-2 sm:grid-cols-4">
          <Select value={specCourseId} onValueChange={setSpecCourseId}>
            <SelectTrigger>
              <SelectValue placeholder="Curso" />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input placeholder="Nome" value={specName} onChange={(e) => setSpecName(e.target.value)} />
          <Input placeholder="Código" value={specCode} onChange={(e) => setSpecCode(e.target.value)} />
          <Button onClick={() => void addSpecialty()}>
            <Plus className="mr-2 h-4 w-4" /> Adicionar
          </Button>
        </div>
        {specialties.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma especialidade ainda.</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {specialties.map((s) => (
              <li key={s.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>
                  <span className="font-medium">{s.name}</span>
                  {s.code ? <span className="text-muted-foreground"> · {s.code}</span> : null}
                  <span className="text-muted-foreground">
                    {" "}
                    · {courses.find((c) => c.id === s.course_id)?.name}
                  </span>
                </span>
                <Button size="icon" variant="ghost" onClick={() => void removeSpecialty(s.id)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">Matriz curricular (disciplina × horas/semana)</h3>
        <p className="text-sm text-muted-foreground">
          Define a carga horária normativa MED por curso, grau e especialidade. Alimenta o gerador de horários e o
          cumprimento do programa.
        </p>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Select value={mCourseId} onValueChange={(v) => { setMCourseId(v); setMSpecialtyId("none"); }}>
            <SelectTrigger>
              <SelectValue placeholder="Curso" />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mSpecialtyId} onValueChange={setMSpecialtyId}>
            <SelectTrigger>
              <SelectValue placeholder="Especialidade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem especialidade</SelectItem>
              {specsForCourse.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mGrade} onValueChange={setMGrade}>
            <SelectTrigger>
              <SelectValue placeholder="Grau" />
            </SelectTrigger>
            <SelectContent>
              {GRADE_LEVELS.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mSubjectId} onValueChange={setMSubjectId}>
            <SelectTrigger>
              <SelectValue placeholder="Disciplina" />
            </SelectTrigger>
            <SelectContent>
              {subjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="space-y-1">
            <Label className="sr-only">Horas</Label>
            <Input type="number" min={0.5} step={0.5} value={mHours} onChange={(e) => setMHours(e.target.value)} placeholder="h/sem" />
          </div>
          <Button onClick={() => void addMatrix()}>
            <Plus className="mr-2 h-4 w-4" /> Linha
          </Button>
        </div>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Curso</th>
                <th className="px-3 py-2 text-left">Especialidade</th>
                <th className="px-3 py-2 text-left">Grau</th>
                <th className="px-3 py-2 text-left">Disciplina</th>
                <th className="px-3 py-2 text-right">h/sem</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2">{r.course?.name ?? "—"}</td>
                  <td className="px-3 py-2">{r.specialty?.name ?? "—"}</td>
                  <td className="px-3 py-2">{r.grade_level}</td>
                  <td className="px-3 py-2 font-medium">{r.subject?.name ?? "—"}</td>
                  <td className="px-3 py-2 text-right">{r.weekly_hours}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="icon" variant="ghost" onClick={() => void removeMatrix(r.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    Matriz vazia — adicione disciplinas e cargas horárias.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
