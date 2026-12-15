import { Fragment, useCallback, useEffect, useState } from "react";
import { Loader2, CheckCircle2, XCircle, FileText, ExternalLink, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type AppDoc = {
  id: string;
  application_id: string;
  doc_type: string;
  file_url: string;
  file_name: string | null;
  validation_status: string;
  uploaded_at: string;
};

type AppRow = {
  id: string;
  student_name: string;
  parent_name: string;
  parent_phone: string;
  desired_grade: string | null;
  status: string;
  fee_amount: number | null;
  fee_proof_url: string | null;
  contract_signed_at: string | null;
  public_token: string;
  created_at: string;
  student_id: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  submitted: "Submetida",
  under_review: "Em análise",
  accepted: "Aceite",
  rejected: "Recusada",
  converted: "Convertida",
  cancelled: "Cancelada",
  draft: "Rascunho",
};

const DOC_LABEL: Record<string, string> = {
  bi: "BI / Passaporte do encarregado",
  cedula: "Cédula / BI do aluno",
  vaccine: "Cartão de vacinas",
  certificate: "Certificado de habilitações",
  contract: "Contrato",
  fee_proof: "Comprovativo",
  other: "Outro",
};

export function ApplicationsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<AppRow[]>([]);
  const [docsByApp, setDocsByApp] = useState<Record<string, AppDoc[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("applications" as never)
      .select(
        "id, student_name, parent_name, parent_phone, desired_grade, status, fee_amount, fee_proof_url, contract_signed_at, public_token, created_at, student_id",
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      toast({ title: "Erro ao carregar candidaturas", description: error.message, variant: "destructive" });
      setRows([]);
      setDocsByApp({});
      setLoading(false);
      return;
    }

    const apps = (data as unknown as AppRow[]) ?? [];
    setRows(apps);

    if (apps.length === 0) {
      setDocsByApp({});
      setLoading(false);
      return;
    }

    const ids = apps.map((a) => a.id);
    const { data: docs, error: docsErr } = await supabase
      .from("application_documents" as never)
      .select("id, application_id, doc_type, file_url, file_name, validation_status, uploaded_at")
      .in("application_id", ids)
      .order("uploaded_at", { ascending: true });

    if (docsErr) {
      toast({ title: "Erro ao carregar documentos", description: docsErr.message, variant: "destructive" });
      setDocsByApp({});
    } else {
      const map: Record<string, AppDoc[]> = {};
      for (const d of (docs as unknown as AppDoc[]) ?? []) {
        const list = map[d.application_id] ?? [];
        list.push(d);
        map[d.application_id] = list;
      }
      setDocsByApp(map);
    }
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const review = async (id: string, status: "accepted" | "rejected") => {
    setBusyId(id);
    const { data, error } = await supabase.rpc("review_school_application" as never, {
      p_application_id: id,
      p_status: status,
    } as never);
    setBusyId(null);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    const result = data as { enrollment_created?: boolean; status?: string } | null;
    if (status === "accepted") {
      toast({
        title: "Pré-inscrição aceite",
        description: result?.enrollment_created
          ? "Foi criada uma matrícula no estado Pendente."
          : "Estado actualizado. A matrícula pendente já existia ou o ano lectivo não está definido.",
      });
    } else {
      toast({ title: "Pré-inscrição recusada" });
    }
    void load();
  };

  if (!schoolId) return null;
  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="space-y-2 rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        <p>Ainda não há pré-inscrições online.</p>
        <p className="text-xs">
          Pedidos de informação ou visita do site público aparecem em{" "}
          <a href="/leads" className="font-medium text-primary underline-offset-2 hover:underline">
            Leads
          </a>
          . A pré-inscrição completa usa o formulário{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-[11px]">/s/…/pre-matricula</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full min-w-[860px] text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="w-10 px-3 py-3" />
            <th className="px-4 py-3">Aluno</th>
            <th className="px-4 py-3">Encarregado</th>
            <th className="px-4 py-3">Turma</th>
            <th className="px-4 py-3">Documentos</th>
            <th className="px-4 py-3">Assinatura</th>
            <th className="px-4 py-3">Estado</th>
            <th className="px-4 py-3">Acções</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const docs = docsByApp[r.id] ?? [];
            const expanded = expandedId === r.id;
            const isAccepted = r.status === "accepted" || r.status === "converted";
            const isRejected = r.status === "rejected";
            return (
              <Fragment key={r.id}>
                <tr className="border-b border-border/70">
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setExpandedId(expanded ? null : r.id)}
                      aria-label={expanded ? "Ocultar documentos" : "Ver documentos"}
                    >
                      {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  </td>
                  <td className="px-4 py-3 font-medium">{r.student_name}</td>
                  <td className="px-4 py-3">
                    <div>{r.parent_name}</div>
                    <div className="text-xs text-muted-foreground">{r.parent_phone}</div>
                  </td>
                  <td className="px-4 py-3">{r.desired_grade || "—"}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : r.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                        docs.length > 0
                          ? "bg-pastel-blue/50 text-pastel-blue-foreground hover:opacity-90"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {docs.length > 0 ? `${docs.length} ficheiro(s)` : "Sem documentos"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {r.contract_signed_at ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <span className="text-muted-foreground">Pendente</span>
                    )}
                  </td>
                  <td className="px-4 py-3">{STATUS_LABEL[r.status] ?? r.status}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant={isAccepted ? "default" : "outline"}
                        disabled={busyId === r.id}
                        onClick={() => void review(r.id, "accepted")}
                      >
                        {busyId === r.id && !isRejected ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isAccepted ? (
                          "Aceite"
                        ) : (
                          "Aceitar"
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant={isRejected ? "destructive" : "ghost"}
                        disabled={busyId === r.id}
                        onClick={() => void review(r.id, "rejected")}
                        title="Recusar"
                      >
                        {busyId === r.id && isRejected ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <XCircle className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
                {expanded ? (
                  <tr className="border-b border-border/70 bg-muted/20">
                    <td colSpan={8} className="px-4 py-3">
                      {docs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Ainda não foram enviados documentos nesta candidatura.</p>
                      ) : (
                        <ul className="grid gap-2 sm:grid-cols-2">
                          {docs.map((d) => (
                            <li
                              key={d.id}
                              className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground">
                                  {DOC_LABEL[d.doc_type] ?? d.doc_type}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {d.file_name || "Ficheiro"} · {d.validation_status}
                                </p>
                              </div>
                              <a
                                href={d.file_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                              >
                                Abrir
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
