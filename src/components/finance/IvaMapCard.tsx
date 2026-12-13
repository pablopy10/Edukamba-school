import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, RefreshCw } from "lucide-react";
import { EDUCATIONAL_TAX_RULES } from "@/lib/fiscal/educationalTaxRules";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type AggRow = {
  exemption_code: string;
  invoice_count: number;
  net_total: number;
  tax_payable: number;
  gross_total: number;
};

export function IvaMapCard({ schoolId }: { schoolId: string | null }) {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<AggRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("invoices")
      .select("exemption_code, net_total, tax_payable, gross_total, invoice_status, invoice_date")
      .eq("school_id", schoolId)
      .gte("invoice_date", from)
      .lte("invoice_date", to)
      .neq("invoice_status", "A");

    if (error) {
      setRows([]);
      setLoading(false);
      return;
    }

    const map = new Map<string, AggRow>();
    for (const inv of data || []) {
      const code = (inv.exemption_code || "M11").toUpperCase();
      const cur = map.get(code) || {
        exemption_code: code,
        invoice_count: 0,
        net_total: 0,
        tax_payable: 0,
        gross_total: 0,
      };
      cur.invoice_count += 1;
      cur.net_total += Number(inv.net_total) || 0;
      cur.tax_payable += Number(inv.tax_payable) || 0;
      cur.gross_total += Number(inv.gross_total) || 0;
      map.set(code, cur);
    }
    setRows([...map.values()].sort((a, b) => a.exemption_code.localeCompare(b.exemption_code)));
    setLoading(false);
  }, [schoolId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const ruleLabels = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of Object.values(EDUCATIONAL_TAX_RULES)) {
      if (r.exemptionCode) m.set(r.exemptionCode, r.exemptionReason || r.label || r.exemptionCode);
    }
    m.set("M11", m.get("M11") || "Isenção domínio da educação");
    m.set("M04", m.get("M04") || "Isenção (outras)");
    m.set("NOR", "IVA normal");
    return m;
  }, []);

  if (!schoolId) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Mapa IVA / isenções</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <Label>De</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label>Até</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 pr-2">Código</th>
                <th className="py-2 pr-2">Descrição</th>
                <th className="py-2 pr-2">Docs</th>
                <th className="py-2 pr-2">Líquido</th>
                <th className="py-2 pr-2">IVA</th>
                <th className="py-2">Bruto</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-3 text-muted-foreground">Sem documentos no período.</td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.exemption_code} className="border-b border-border/60">
                  <td className="py-2 pr-2 font-medium">{r.exemption_code}</td>
                  <td className="py-2 pr-2 text-xs">{ruleLabels.get(r.exemption_code) || "—"}</td>
                  <td className="py-2 pr-2">{r.invoice_count}</td>
                  <td className="py-2 pr-2">{fmtAOA(r.net_total)}</td>
                  <td className="py-2 pr-2">{fmtAOA(r.tax_payable)}</td>
                  <td className="py-2">{fmtAOA(r.gross_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Códigos educativos: M11 (educação). Exportação contabilística continua via SAF-T / ERP.
        </p>
      </CardContent>
    </Card>
  );
}
