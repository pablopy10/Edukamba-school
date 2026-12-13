import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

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

export function ApplicationsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<AppRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("applications" as never)
      .select(
        "id, student_name, parent_name, parent_phone, desired_grade, status, fee_amount, fee_proof_url, contract_signed_at, public_token, created_at",
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      toast({ title: "Erro ao carregar candidaturas", description: error.message, variant: "destructive" });
      setRows([]);
    } else {
      setRows((data as unknown as AppRow[]) ?? []);
    }
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (id: string, status: string) => {
    setBusyId(id);
    const { error } = await supabase
      .from("applications" as never)
      .update({ status, updated_at: new Date().toISOString() } as never)
      .eq("id", id);
    setBusyId(null);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Estado actualizado" });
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
      <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        Ainda não há pré-inscrições online. O link público é{" "}
        <code className="text-xs">/s/&#123;slug&#125;/pre-matricula</code>.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Aluno</th>
            <th className="px-4 py-3">Encarregado</th>
            <th className="px-4 py-3">Classe</th>
            <th className="px-4 py-3">Contrato</th>
            <th className="px-4 py-3">Taxa</th>
            <th className="px-4 py-3">Estado</th>
            <th className="px-4 py-3">Acções</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border/70">
              <td className="px-4 py-3 font-medium">{r.student_name}</td>
              <td className="px-4 py-3">
                <div>{r.parent_name}</div>
                <div className="text-xs text-muted-foreground">{r.parent_phone}</div>
              </td>
              <td className="px-4 py-3">{r.desired_grade || "—"}</td>
              <td className="px-4 py-3">
                {r.contract_signed_at ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className="px-4 py-3">
                {r.fee_proof_url ? (
                  <a href={r.fee_proof_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700">
                    Comprovativo <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  "—"
                )}
              </td>
              <td className="px-4 py-3">{STATUS_LABEL[r.status] ?? r.status}</td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === r.id || r.status === "accepted"}
                    onClick={() => void setStatus(r.id, "accepted")}
                  >
                    Aceitar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === r.id || r.status === "rejected"}
                    onClick={() => void setStatus(r.id, "rejected")}
                  >
                    <XCircle className="h-4 w-4" />
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
