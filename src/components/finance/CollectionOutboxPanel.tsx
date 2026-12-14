import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, RefreshCw, Send } from "lucide-react";

type OutboxRow = {
  id: string;
  channel: string;
  template_key: string;
  status: string;
  payload: Record<string, unknown>;
  created_at: string;
  error: string | null;
  student_id: string | null;
};

const TEMPLATE_LABELS: Record<string, string> = {
  debt_agreement_created: "Acordo criado",
  debt_d_minus_5: "Acordo D-5",
  debt_d0: "Acordo D0",
  debt_d_plus_7: "Acordo atraso D+7",
  debt_d_plus_15: "Acordo atraso D+15",
  tuition_d_minus_5: "Propina D-5",
  tuition_d0: "Propina D0 (vence hoje)",
  tuition_d_plus_7: "Atraso D+7",
  tuition_d_plus_15: "Atraso D+15",
};

export function CollectionOutboxPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data } = await supabase
      .from("collection_message_outbox")
      .select("id, channel, template_key, status, payload, created_at, error, student_id")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(80);
    setRows((data as OutboxRow[]) || []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runReminders = async () => {
    const { error } = await supabase.rpc("process_daily_payment_reminders");
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else {
      toast({ title: "Régua executada", description: "Notificações + outbox D-5/D0/D+7/D+15" });
      void load();
    }
  };

  const markSent = async (id: string) => {
    const { error } = await supabase
      .from("collection_message_outbox")
      .update({ status: "sent", sent_at: new Date().toISOString() } as never)
      .eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else void load();
  };

  const buildWhatsAppLink = (row: OutboxRow) => {
    const p = row.payload || {};
    const name = String(p.student_name || "educando");
    const amount = p.amount_due != null ? String(p.amount_due) : "";
    const due = p.due_date ? String(p.due_date) : "";
    const label = TEMPLATE_LABELS[row.template_key] || row.template_key;
    const text = encodeURIComponent(
      `Olá. ${label}: propina de ${name}${amount ? ` (${amount} AOA)` : ""}${due ? `, vencimento ${due}` : ""}. Por favor regularize. Obrigado.`,
    );
    return `https://wa.me/?text=${text}`;
  };

  if (!schoolId) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Régua WhatsApp / email (outbox)</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
          <Button size="sm" onClick={() => void runReminders()}>
            <Send className="mr-1 h-4 w-4" /> Correr régua agora
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-muted-foreground">
          Cron diário gera notificações in-app + filas email/WhatsApp (D-5, D0, D+7, D+15) para propinas.
          WhatsApp: abra o link e envie; depois marque como enviado.
        </p>
        <ul className="space-y-2 text-sm">
          {rows.length === 0 && <li className="text-muted-foreground">Fila vazia.</li>}
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <div className="font-medium">
                  {TEMPLATE_LABELS[r.template_key] || r.template_key} · {r.channel}
                </div>
                <div className="text-xs text-muted-foreground">
                  {new Date(r.created_at).toLocaleString("pt-PT")}
                  {r.payload?.student_name ? ` · ${String(r.payload.student_name)}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={r.status === "pending" ? "default" : "secondary"}>{r.status}</Badge>
                {r.channel === "whatsapp" && r.status === "pending" && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={buildWhatsAppLink(r)} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  </Button>
                )}
                {r.status === "pending" && (
                  <Button size="sm" variant="secondary" onClick={() => void markSent(r.id)}>
                    Marcar enviado
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
