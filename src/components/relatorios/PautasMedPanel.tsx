import { useCallback, useEffect, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { inferMedComponent } from "@/lib/med/computeMedClient";

type Classroom = { id: string; name: string };
type Subject = { id: string; name: string };
type Term = { id: string; name: string };

export function PautasMedPanel({ schoolId, schoolName }: { schoolId: string | null; schoolName?: string }) {
  const { selectedYearId } = useAcademicYear();
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classroomId, setClassroomId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [termId, setTermId] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    void (async () => {
      const [c, s, t] = await Promise.all([
        supabase.from("classrooms").select("id, name").eq("school_id", schoolId).order("name"),
        supabase.from("subjects").select("id, name").eq("school_id", schoolId).order("name"),
        supabase
          .from("academic_terms")
          .select("id, name")
          .eq("school_id", schoolId)
          .order("term_number"),
      ]);
      setClassrooms((c.data as Classroom[]) ?? []);
      setSubjects((s.data as Subject[]) ?? []);
      setTerms((t.data as Term[]) ?? []);
    })();
  }, [schoolId]);

  const loadStudents = useCallback(async () => {
    if (!classroomId) return [];
    const { data } = await supabase
      .from("students")
      .select("id, full_name, enrollment_number")
      .eq("classroom_id", classroomId)
      .order("full_name");
    return (data ?? []) as Array<{ id: string; full_name: string; enrollment_number: string | null }>;
  }, [classroomId]);

  const exportMiniPauta = async () => {
    if (!classroomId || !subjectId || !termId) {
      toast({ title: "Seleccione turma, disciplina e trimestre", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const students = await loadStudents();
      const { data: assessments } = await supabase
        .from("assessments")
        .select("id, title, type, weight, med_component")
        .eq("classroom_id", classroomId)
        .eq("subject_id", subjectId)
        .eq("term_id", termId);
      const asses = (assessments ?? []) as Array<{
        id: string;
        title: string;
        type: string | null;
        weight: number | null;
        med_component?: string | null;
      }>;
      const ids = asses.map((a) => a.id);
      const { data: grades } = ids.length
        ? await supabase.from("grades").select("student_id, assessment_id, score").in("assessment_id", ids)
        : { data: [] };
      const gradeMap = new Map<string, number>();
      for (const g of grades ?? []) {
        gradeMap.set(`${(g as { student_id: string }).student_id}:${(g as { assessment_id: string }).assessment_id}`, Number((g as { score: number }).score));
      }

      const doc = new jsPDF({ orientation: "landscape" });
      const cls = classrooms.find((c) => c.id === classroomId)?.name ?? "";
      const sub = subjects.find((s) => s.id === subjectId)?.name ?? "";
      const term = terms.find((t) => t.id === termId)?.name ?? "";
      doc.setFontSize(14);
      doc.text(schoolName || "Escola", 14, 14);
      doc.setFontSize(11);
      doc.text(`Mini-pauta — ${sub} · ${cls} · ${term}`, 14, 22);

      const head = ["Nº", "Aluno", ...asses.map((a) => `${a.title.slice(0, 12)} (${inferMedComponent(a.type, a.med_component) ?? "—"})`), "Média"];
      const body = students.map((st, i) => {
        const scores = asses.map((a) => gradeMap.get(`${st.id}:${a.id}`));
        const nums = scores.filter((x): x is number => x != null);
        const media = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : "—";
        return [
          st.enrollment_number || String(i + 1),
          st.full_name,
          ...scores.map((s) => (s == null ? "—" : String(s))),
          media,
        ];
      });
      autoTable(doc, { startY: 28, head: [head], body, styles: { fontSize: 8 } });
      doc.save(`mini-pauta-${sub}-${cls}.pdf`);
      toast({ title: "Mini-pauta gerada" });
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Falha", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const exportPautaGeral = async () => {
    if (!classroomId || !termId) {
      toast({ title: "Seleccione turma e trimestre", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const students = await loadStudents();
      const { data: assessments } = await supabase
        .from("assessments")
        .select("id, subject_id, type, med_component")
        .eq("classroom_id", classroomId)
        .eq("term_id", termId);
      const asses = (assessments ?? []) as Array<{
        id: string;
        subject_id: string | null;
        type: string | null;
        med_component?: string | null;
      }>;
      const subjectIds = [...new Set(asses.map((a) => a.subject_id).filter(Boolean))] as string[];
      const subjectNames = new Map(subjects.filter((s) => subjectIds.includes(s.id)).map((s) => [s.id, s.name]));
      const { data: grades } = asses.length
        ? await supabase
            .from("grades")
            .select("student_id, assessment_id, score")
            .in(
              "assessment_id",
              asses.map((a) => a.id),
            )
        : { data: [] };

      const byStudentSubject = new Map<string, number[]>();
      for (const g of grades ?? []) {
        const row = g as { student_id: string; assessment_id: string; score: number };
        const a = asses.find((x) => x.id === row.assessment_id);
        if (!a?.subject_id) continue;
        const key = `${row.student_id}:${a.subject_id}`;
        const arr = byStudentSubject.get(key) ?? [];
        arr.push(Number(row.score));
        byStudentSubject.set(key, arr);
      }

      // Prefer MED RPC when possible
      const medCache = new Map<string, number | null>();
      for (const st of students) {
        for (const sid of subjectIds) {
          const { data } = await supabase.rpc("compute_med_term_average" as never, {
            p_student_id: st.id,
            p_subject_id: sid,
            p_term_id: termId,
          } as never);
          const final = (data as { final?: number | null } | null)?.final ?? null;
          medCache.set(`${st.id}:${sid}`, final);
        }
      }

      const doc = new jsPDF({ orientation: "landscape" });
      const cls = classrooms.find((c) => c.id === classroomId)?.name ?? "";
      const term = terms.find((t) => t.id === termId)?.name ?? "";
      doc.setFontSize(14);
      doc.text(schoolName || "Escola", 14, 14);
      doc.text(`Pauta geral — ${cls} · ${term}`, 14, 22);
      const head = ["Aluno", ...subjectIds.map((id) => subjectNames.get(id) ?? id.slice(0, 6)), "Média"];
      const body = students.map((st) => {
        const vals = subjectIds.map((sid) => {
          const med = medCache.get(`${st.id}:${sid}`);
          if (med != null) return med.toFixed(1);
          const arr = byStudentSubject.get(`${st.id}:${sid}`) ?? [];
          return arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : "—";
        });
        const nums = vals.map(Number).filter((n) => !Number.isNaN(n));
        const media = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : "—";
        return [st.full_name, ...vals, media];
      });
      autoTable(doc, { startY: 28, head: [head], body, styles: { fontSize: 8 } });
      doc.save(`pauta-geral-${cls}.pdf`);
      toast({ title: "Pauta geral gerada" });
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Falha", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const exportBoletim = async () => {
    if (!classroomId || !termId) {
      toast({ title: "Seleccione turma e trimestre", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const students = await loadStudents();
      const first = students[0];
      if (!first) {
        toast({ title: "Sem alunos", variant: "destructive" });
        return;
      }
      // Generate one boletim per student into a multi-page PDF
      const doc = new jsPDF();
      const cls = classrooms.find((c) => c.id === classroomId)?.name ?? "";
      const term = terms.find((t) => t.id === termId)?.name ?? "";
      let page = 0;
      for (const st of students) {
        if (page > 0) doc.addPage();
        page += 1;
        doc.setFontSize(14);
        doc.text(schoolName || "Escola", 14, 16);
        doc.setFontSize(12);
        doc.text("Boletim individual", 14, 24);
        doc.setFontSize(10);
        doc.text(`Aluno: ${st.full_name}`, 14, 34);
        doc.text(`Turma: ${cls} · ${term}`, 14, 40);

        const rows: string[][] = [];
        for (const sub of subjects) {
          const { data } = await supabase.rpc("compute_med_term_average" as never, {
            p_student_id: st.id,
            p_subject_id: sub.id,
            p_term_id: termId,
          } as never);
          const r = data as {
            mac?: number | null;
            npp?: number | null;
            npt?: number | null;
            exam?: number | null;
            mt?: number | null;
            final?: number | null;
            passed?: boolean | null;
          } | null;
          if (!r || (r.mt == null && r.final == null && r.mac == null && r.npp == null)) continue;
          rows.push([
            sub.name,
            r.mac != null ? String(r.mac) : "—",
            r.npp != null ? String(r.npp) : "—",
            r.npt != null ? String(r.npt) : "—",
            r.exam != null ? String(r.exam) : "—",
            r.mt != null ? String(r.mt) : "—",
            r.final != null ? String(r.final) : "—",
            r.passed == null ? "—" : r.passed ? "Apto" : "Não apto",
          ]);
        }
        autoTable(doc, {
          startY: 46,
          head: [["Disciplina", "MAC", "NPP", "NPT", "Exame", "MT", "Final", "Resultado"]],
          body: rows.length ? rows : [["—", "—", "—", "—", "—", "—", "—", "Sem notas"]],
          styles: { fontSize: 9 },
        });
      }
      doc.save(`boletins-${cls}-${term}.pdf`);
      toast({ title: "Boletins gerados" });
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Falha", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const exportAtaConselho = async () => {
    if (!classroomId || !termId) {
      toast({ title: "Seleccione turma e trimestre", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const students = await loadStudents();
      const cls = classrooms.find((c) => c.id === classroomId)?.name ?? "";
      const term = terms.find((t) => t.id === termId)?.name ?? "";
      const honor: string[] = [];
      const risk: string[] = [];
      for (const st of students) {
        let sum = 0;
        let n = 0;
        for (const sub of subjects.slice(0, 12)) {
          const { data } = await supabase.rpc("compute_med_term_average" as never, {
            p_student_id: st.id,
            p_subject_id: sub.id,
            p_term_id: termId,
          } as never);
          const final = (data as { final?: number | null } | null)?.final;
          if (final != null) {
            sum += final;
            n += 1;
          }
        }
        if (n === 0) continue;
        const avg = sum / n;
        if (avg >= 16) honor.push(`${st.full_name} (${avg.toFixed(1)})`);
        if (avg < 10) risk.push(`${st.full_name} (${avg.toFixed(1)})`);
      }
      const doc = new jsPDF();
      doc.setFontSize(14);
      doc.text(schoolName || "Escola", 14, 16);
      doc.text("Ata de Conselho de Notas", 14, 24);
      doc.setFontSize(10);
      doc.text(`Turma ${cls} · ${term} · ${new Date().toLocaleDateString("pt-PT")}`, 14, 32);
      doc.text(`Presentes: direcção pedagógica e conselho de turma.`, 14, 40);
      doc.text(`Quadro de honra (≥16):`, 14, 52);
      let y = 58;
      for (const h of honor.length ? honor : ["—"]) {
        doc.text(`• ${h}`, 18, y);
        y += 6;
      }
      y += 4;
      doc.text(`Alunos em risco (<10):`, 14, y);
      y += 6;
      for (const r of risk.length ? risk : ["—"]) {
        doc.text(`• ${r}`, 18, y);
        y += 6;
      }
      y += 10;
      doc.text("Deliberações: aprovado o quadro de honra e plano de recuperação para alunos em risco.", 14, y, {
        maxWidth: 180,
      });
      doc.save(`ata-conselho-${cls}.pdf`);
      toast({ title: "Ata gerada" });
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Falha", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const exportQuadroHonra = async () => {
    await exportAtaConselho();
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-4 rounded-2xl border border-border p-4">
      <div>
        <h3 className="font-semibold">Pautas, atas e boletins MED</h3>
        <p className="text-sm text-muted-foreground">Geração em 1 clique (PDF) com componentes MAC/NPP/NPT quando disponíveis.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Turma</Label>
          <Select value={classroomId} onValueChange={setClassroomId}>
            <SelectTrigger>
              <SelectValue placeholder="Turma" />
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
        <div className="space-y-1">
          <Label>Trimestre</Label>
          <Select value={termId} onValueChange={setTermId}>
            <SelectTrigger>
              <SelectValue placeholder="Trimestre" />
            </SelectTrigger>
            <SelectContent>
              {terms.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Disciplina (mini-pauta)</Label>
          <Select value={subjectId} onValueChange={setSubjectId}>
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
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void exportMiniPauta()}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
          Mini-pauta
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void exportPautaGeral()}>
          <FileText className="mr-2 h-4 w-4" /> Pauta geral
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void exportBoletim()}>
          <FileText className="mr-2 h-4 w-4" /> Boletins
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void exportAtaConselho()}>
          <FileText className="mr-2 h-4 w-4" /> Ata conselho
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void exportQuadroHonra()}>
          <FileText className="mr-2 h-4 w-4" /> Quadro de honra
        </Button>
      </div>
      {selectedYearId ? null : (
        <p className="text-xs text-muted-foreground">Dica: seleccione o ano letivo na barra superior.</p>
      )}
    </div>
  );
}
