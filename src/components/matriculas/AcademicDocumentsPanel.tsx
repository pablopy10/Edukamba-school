import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, ExternalLink, Loader2, QrCode } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAcademicYear } from "@/context/AcademicYearContext";

const DOC_TYPES = [
  { id: "declaration_with_grades", label: "Declaração com notas" },
  { id: "declaration_without_grades", label: "Declaração sem notas" },
  { id: "certificate", label: "Certificado" },
  { id: "transfer_guide", label: "Guia de transferência" },
  { id: "school_pass", label: "Passe escolar" },
  { id: "student_card", label: "Cartão de estudante" },
] as const;

type StudentOpt = { id: string; full_name: string };
type DocRow = {
  id: string;
  title: string;
  doc_type: string;
  verify_code: string;
  issued_at: string;
  revoked_at: string | null;
  student: { full_name: string } | null;
};

function makeVerifyCode() {
  const part = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  return `EK${part}`;
}

export function AcademicDocumentsPanel({ schoolId }: { schoolId: string | null }) {
  const { selectedYearId } = useAcademicYear();
  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [rows, setRows] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [studentId, setStudentId] = useState("");
  const [docType, setDocType] = useState<string>("declaration_without_grades");
  const [title, setTitle] = useState("Declaração de matrícula");
  const [body, setBody] = useState("");

  const verifyBase = useMemo(() => {
    if (typeof window === "undefined") return "/verificar";
    return `${window.location.origin}/verificar`;
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: st }, { data: docs, error }] = await Promise.all([
      supabase.from("students").select("id, full_name").eq("school_id", schoolId).order("full_name"),
      supabase
        .from("academic_documents" as never)
        .select("id, title, doc_type, verify_code, issued_at, revoked_at, student:students(full_name)")
        .eq("school_id", schoolId)
        .order("issued_at", { ascending: false })
        .limit(50),
    ]);
    setStudents((st as StudentOpt[]) ?? []);
    if (error) {
      toast({ title: "Erro ao carregar documentos", description: error.message, variant: "destructive" });
      setRows([]);
    } else {
      setRows((docs as unknown as DocRow[]) ?? []);
    }
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const issue = async () => {
    if (!schoolId || !studentId || !title.trim()) {
      toast({ title: "Seleccione aluno e título", variant: "destructive" });
      return;
    }
    setBusy(true);
    const code = makeVerifyCode();
    const { data: userRes } = await supabase.auth.getUser();
    const { error } = await supabase.from("academic_documents" as never).insert({
      school_id: schoolId,
      student_id: studentId,
      doc_type: docType,
      title: title.trim(),
      body_text: body.trim() || null,
      academic_year_id: selectedYearId || null,
      issued_by: userRes.user?.id ?? null,
      verify_code: code,
      payload: { verify_url: `${verifyBase}/${code}` },
    } as never);
    setBusy(false);
    if (error) {
      toast({ title: "Erro ao emitir", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Documento emitido", description: `Código ${code}` });
    setBody("");
    void load();
  };

  const revoke = async (id: string) => {
    const { error } = await supabase
      .from("academic_documents" as never)
      .update({ revoked_at: new Date().toISOString() } as never)
      .eq("id", id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Documento revogado" });
    void load();
  };

  const copyLink = async (code: string) => {
    const url = `${verifyBase}/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copiado" });
    } catch {
      toast({ title: url });
    }
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Emite declarações, certificados e passes com QR verificável em{" "}
        <code className="text-xs">/verificar/:código</code> (independente do QR fiscal AGT).
      </p>

      <div className="grid gap-3 rounded-2xl border border-border p-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label>Aluno</Label>
          <Select value={studentId} onValueChange={setStudentId}>
            <SelectTrigger>
              <SelectValue placeholder="Seleccionar aluno" />
            </SelectTrigger>
            <SelectContent>
              {students.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Tipo</Label>
          <Select value={docType} onValueChange={setDocType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOC_TYPES.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Título</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label>Texto / conteúdo</Label>
          <Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Texto da declaração…" />
        </div>
        <div className="sm:col-span-2">
          <Button onClick={() => void issue()} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <QrCode className="mr-2 h-4 w-4" />}
            Emitir com QR
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum documento emitido ainda.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Aluno</th>
                <th className="px-3 py-2 text-left">Documento</th>
                <th className="px-3 py-2 text-left">Código</th>
                <th className="px-3 py-2 text-left">Estado</th>
                <th className="px-3 py-2 text-right">Acções</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-3 py-2 font-medium">{r.student?.full_name ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div>{r.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {DOC_TYPES.find((d) => d.id === r.doc_type)?.label ?? r.doc_type} ·{" "}
                      {new Date(r.issued_at).toLocaleDateString("pt-PT")}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{r.verify_code}</td>
                  <td className="px-3 py-2">
                    {r.revoked_at ? (
                      <span className="text-destructive">Revogado</span>
                    ) : (
                      <span className="text-emerald-700">Válido</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => void copyLink(r.verify_code)}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" asChild>
                        <a href={`/verificar/${r.verify_code}`} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                      {!r.revoked_at && (
                        <Button size="sm" variant="outline" onClick={() => void revoke(r.id)}>
                          Revogar
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
