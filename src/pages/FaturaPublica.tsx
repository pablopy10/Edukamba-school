import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, AlertTriangle, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  AgtCertifiedInvoiceTemplate,
  type AgtCertifiedInvoiceData,
} from "@/components/fiscal/AgtCertifiedInvoiceTemplate";
import { buildInvoicePublicViewUrl } from "@/lib/fiscal/qr/invoicePublicUrl";
import { generateAgtQrDataUrl } from "@/lib/fiscal/qr/agtQrCode";
import { parseInvoiceLineDescription } from "@/lib/fiscal/parseInvoiceLineDescription";
import { isMobileAppExperience } from "@/lib/nativeApp";

type PublicInvoicePayload = {
  id: string;
  document_number: string;
  doc_type: string;
  invoice_date: string;
  invoice_issued_at: string | null;
  invoice_status: string;
  cliente_nome: string;
  cliente_nif: string;
  gross_total: number;
  net_total: number | null;
  tax_payable: number | null;
  currency: string;
  line_description: string | null;
  hash_control: string | null;
  digital_signature_sha1_b64: string | null;
  pdf_url: string | null;
  student_name: string | null;
  school: {
    name: string | null;
    nif: string | null;
    address: string | null;
    logo_url: string | null;
    phone: string | null;
    email: string | null;
  } | null;
};

function formatSystemEntry(iso: string | null, invoiceDate: string): string {
  if (iso) {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
  }
  return `${(invoiceDate || "").slice(0, 10)} 12:00:00`;
}

function isMobileInvoiceView(): boolean {
  if (typeof window === "undefined") return false;
  return isMobileAppExperience() || window.innerWidth < 768;
}

export default function FaturaPublica() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicInvoicePayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const backTo = searchParams.get("voltar")?.trim() || "";
  const showBack = Boolean(backTo) || isMobileInvoiceView();

  const goBack = () => {
    if (backTo.startsWith("/")) {
      navigate(backTo);
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate("/propinas");
  };

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const id = invoiceId?.trim();
      if (!id) {
        setError("Identificador de fatura em falta.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const { data, error: rpcErr } = await supabase.rpc("get_public_invoice", {
          p_invoice_id: id,
        });
        if (rpcErr) throw new Error(rpcErr.message);
        if (!data) {
          setError("Fatura não encontrada.");
          setPayload(null);
          return;
        }
        const row = data as PublicInvoicePayload;
        if (!cancelled) setPayload(row);

        // No telemóvel a vista HTML formatada é mais legível do que o PDF em bruto.
        if (row.pdf_url?.trim() && !isMobileInvoiceView() && !backTo) {
          window.location.replace(row.pdf_url.trim());
          return;
        }

        const viewUrl = buildInvoicePublicViewUrl(row.id);
        const qr = await generateAgtQrDataUrl(viewUrl, {
          width: 350,
          margin: 2,
          withAgtLogo: true,
        });
        if (!cancelled) setQrDataUrl(qr);
      } catch (e: unknown) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Não foi possível carregar a fatura.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [invoiceId, backTo]);

  const templateData: AgtCertifiedInvoiceData | null = useMemo(() => {
    if (!payload) return null;
    const net = Number(payload.net_total ?? payload.gross_total) || 0;
    const tax = Number(payload.tax_payable ?? 0) || 0;
    const gross = Number(payload.gross_total) || 0;
    const parsedLines = parseInvoiceLineDescription(payload.line_description);
    const fallbackDesc =
      (payload.line_description || "Serviços escolares").split(/[;|]/)[0]?.trim() || "Serviços escolares";
    const cleanFallback = fallbackDesc.replace(/:\d[\d\s.,]*:[\d_M]+$/, "").trim() || fallbackDesc;

    const lines =
      parsedLines.length > 0
        ? parsedLines.map((line, index) => {
            const lineTax = Math.round(line.amount * line.taxPercentage) / 100;
            return {
              lineNumber: index + 1,
              description: line.description,
              quantity: 1,
              unitPrice: line.amount,
              taxPercentage: line.taxPercentage,
              taxExemptionCode: line.taxPercentage === 0 ? line.exemptionCode || "M11" : undefined,
              taxExemptionReason:
                line.taxPercentage === 0
                  ? line.exemptionReason || "Isenção no domínio da educação"
                  : undefined,
              totalNet: line.amount,
              totalGross: Math.round((line.amount + lineTax) * 100) / 100,
            };
          })
        : [
            {
              lineNumber: 1,
              description: cleanFallback,
              quantity: 1,
              unitPrice: net,
              taxPercentage: tax > 0 ? 14 : 0,
              taxExemptionCode: tax > 0 ? undefined : "M11",
              taxExemptionReason: tax > 0 ? undefined : "Isenção no domínio da educação",
              totalNet: net,
              totalGross: gross,
            },
          ];

    const taxGroups = new Map<string, { taxLabel: string; taxRate: number; taxBase: number; taxAmount: number; exemptionCode?: string }>();
    for (const line of lines) {
      const key = line.taxPercentage > 0 ? `iva-${line.taxPercentage}` : `ex-${line.taxExemptionCode || "M11"}`;
      const current = taxGroups.get(key) ?? {
        taxLabel: line.taxPercentage > 0 ? `IVA ${line.taxPercentage}%` : `Isento - ${line.taxExemptionCode || "M11"}`,
        taxRate: line.taxPercentage,
        taxBase: 0,
        taxAmount: 0,
        exemptionCode: line.taxPercentage > 0 ? undefined : line.taxExemptionCode || "M11",
      };
      current.taxBase += line.totalNet;
      current.taxAmount += Math.max(0, (line.totalGross ?? line.totalNet) - line.totalNet);
      taxGroups.set(key, current);
    }

    return {
      school: {
        name: payload.school?.name || "Escola",
        nif: payload.school?.nif || "000000000",
        address: payload.school?.address || "Angola",
        phone: payload.school?.phone,
        email: payload.school?.email,
        logoUrl: payload.school?.logo_url,
      },
      customer: {
        name: payload.cliente_nome,
        nif: payload.cliente_nif,
      },
      student: payload.student_name ? { name: payload.student_name } : undefined,
      docType: payload.doc_type || "FR",
      documentNumber: payload.document_number,
      invoiceDate: (payload.invoice_date || "").slice(0, 10),
      systemEntryDate: formatSystemEntry(payload.invoice_issued_at, payload.invoice_date),
      lines,
      taxSummary: Array.from(taxGroups.values()),
      totals: {
        totalNet: net,
        totalDiscount: 0,
        totalTax: tax,
        totalGross: gross,
      },
      hash: payload.digital_signature_sha1_b64 || "",
      hashControl: payload.hash_control || undefined,
      qrCodePayload: buildInvoicePublicViewUrl(payload.id),
      qrCodeDataUrl: qrDataUrl || undefined,
      isCancelled: payload.invoice_status === "A",
    };
  }, [payload, qrDataUrl]);

  const backBar = showBack ? (
    <div className="sticky top-0 z-20 border-b bg-[#f7f8fa]/95 px-3 py-2 pt-[max(0.5rem,var(--sat-r,0px))] backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center">
        <Button type="button" variant="ghost" size="sm" className="gap-2 px-2" onClick={goBack}>
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </Button>
      </div>
    </div>
  ) : null;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f7f8fa] text-[#1a3a5a]">
        {backBar}
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="text-sm">A carregar fatura…</p>
        </div>
      </div>
    );
  }

  if (error || !templateData) {
    return (
      <div className="min-h-screen bg-[#f7f8fa] text-[#1a3a5a]">
        {backBar}
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
          <AlertTriangle className="h-10 w-10 text-amber-600" />
          <h1 className="text-lg font-semibold text-[#1a3a5a]">Fatura indisponível</h1>
          <p className="text-sm text-muted-foreground max-w-md">{error || "Documento não encontrado."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      {backBar}
      <div className="px-3 py-4 sm:py-6">
        <div className="mx-auto mb-4 flex max-w-4xl items-center gap-2 text-[#1a3a5a]">
          <FileText className="h-5 w-5" />
          <span className="text-sm font-medium">{templateData.documentNumber}</span>
        </div>
        <AgtCertifiedInvoiceTemplate data={templateData} showActions={false} />
      </div>
    </div>
  );
}
