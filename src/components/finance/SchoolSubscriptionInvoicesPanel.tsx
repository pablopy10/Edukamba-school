import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, CreditCard, ExternalLink, FileText } from "lucide-react";
import { openFileUrl } from "@/lib/r2/resolveFileUrl";
import { cn } from "@/lib/utils";

type SchoolInvoiceRow = {
  id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  amount: number;
  currency: string;
  status: string;
  proof_url: string | null;
  paid_at: string | null;
  description: string | null;
};

const formatCurrency = (amount: number, currency: string) =>
  new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: currency === "AOA" || !currency ? "AOA" : currency,
    maximumFractionDigits: 0,
  }).format(amount || 0);

/** Lista de faturas/pagamentos da escola à plataforma Edukamba (subscrição SaaS). */
export function SchoolSubscriptionInvoicesPanel({ schoolId }: { schoolId: string | null }) {
  const { t } = useTranslation("pages", { keyPrefix: "financas.subscription" });
  const { t: trDef } = useTranslation("pages", { keyPrefix: "definicoes.faturacao.invoices" });
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState<SchoolInvoiceRow[]>([]);

  const load = useCallback(async () => {
    if (!schoolId) {
      setInvoices([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("school_invoices")
      .select(
        "id, invoice_number, issue_date, due_date, amount, currency, status, proof_url, paid_at, description",
      )
      .eq("school_id", schoolId)
      .order("issue_date", { ascending: false });
    if (error) {
      toast({ title: t("load_error"), description: error.message, variant: "destructive" });
      setInvoices([]);
    } else {
      setInvoices((data as SchoolInvoiceRow[]) || []);
    }
    setLoading(false);
  }, [schoolId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const statusBadge = (status: string) => {
    const label =
      status === "paid"
        ? trDef("status_paid")
        : status === "overdue"
          ? trDef("status_overdue")
          : status === "submitted"
            ? trDef("status_submitted")
            : trDef("status_pending");
    return (
      <Badge
        variant="secondary"
        className={cn(
          "font-normal",
          status === "paid" && "bg-pastel-green text-pastel-green-foreground",
          status === "overdue" && "bg-pastel-pink text-pastel-pink-foreground",
          status === "submitted" && "bg-pastel-blue text-pastel-blue-foreground",
          status !== "paid" &&
            status !== "overdue" &&
            status !== "submitted" &&
            "bg-pastel-yellow text-pastel-yellow-foreground",
        )}
      >
        {label}
      </Badge>
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            {t("title")}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-2 shrink-0">
          <Link to="/definicoes?tab=faturacao">
            <ExternalLink className="h-3.5 w-3.5" />
            {t("manage_in_settings")}
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            <FileText className="mx-auto mb-2 h-8 w-8 opacity-40" />
            {t("empty")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 px-2">{trDef("col_number")}</th>
                  <th className="py-2 px-2">{trDef("col_issue")}</th>
                  <th className="py-2 px-2">{trDef("col_due")}</th>
                  <th className="py-2 px-2">{trDef("col_amount")}</th>
                  <th className="py-2 px-2">{trDef("col_status")}</th>
                  <th className="py-2 px-2 text-right">{trDef("col_actions")}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id} className="border-b hover:bg-muted/30">
                    <td className="py-2.5 px-2 font-medium">{inv.invoice_number}</td>
                    <td className="py-2.5 px-2 whitespace-nowrap font-mono text-xs">{inv.issue_date}</td>
                    <td className="py-2.5 px-2 whitespace-nowrap font-mono text-xs">{inv.due_date}</td>
                    <td className="py-2.5 px-2 font-medium">
                      {formatCurrency(Number(inv.amount), inv.currency || "AOA")}
                    </td>
                    <td className="py-2.5 px-2">{statusBadge(inv.status)}</td>
                    <td className="py-2.5 px-2 text-right">
                      {inv.proof_url ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => void openFileUrl(inv.proof_url!)}
                        >
                          {trDef("btn_view_proof")}
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
