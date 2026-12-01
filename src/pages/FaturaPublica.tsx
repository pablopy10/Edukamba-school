import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, AlertTriangle, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  AgtCertifiedInvoiceTemplate,
  type AgtCertifiedInvoiceData,
} from "@/components/fiscal/AgtCertifiedInvoiceTemplate";
import { buildInvoicePublicViewUrl } from "@/lib/fiscal/qr/invoicePublicUrl";
import { generateAgtQrDataUrl } from "@/lib/fiscal/qr/agtQrCode";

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

export default function FaturaPublica() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicInvoicePayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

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

        // Se existe PDF público, abrir directamente no browser
        if (row.pdf_url?.trim()) {
          window.location.replace(row.pdf_url.trim());
          return;
        }

        const viewUrl = buildInvoicePublicViewUrl(row.id);
        const qr = await generateAgtQrDataUrl(viewUrl, {
          width: 350,
          margin: 2,
          version: 4,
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
  }, [invoiceId]);

  const templateData: AgtCertifiedInvoiceData | null = useMemo(() => {
    if (!payload) return null;
    const net = Number(payload.net_total ?? payload.gross_total) || 0;
    const tax = Number(payload.tax_payable ?? 0) || 0;
    const gross = Number(payload.gross_total) || 0;
    const desc = (payload.line_description || "Serviços escolares").split(";")[0]?.trim() || "Serviços escolares";
    const cleanDesc = desc.replace(/:\d[\d\s.,]*:[\d_M]+$/, "").trim() || desc;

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
      lines: [
        {
          lineNumber: 1,
          description: cleanDesc,
          quantity: 1,
          unitPrice: net,
          taxPercentage: tax > 0 ? 14 : 0,
          taxExemptionCode: tax > 0 ? undefined : "M11",
          taxExemptionReason: tax > 0 ? undefined : "Isenção no domínio da educação",
          totalNet: net,
          totalGross: gross,
        },
      ],
      taxSummary: [
        {
          taxLabel: tax > 0 ? "IVA 14%" : "Isento - M11",
          taxRate: tax > 0 ? 14 : 0,
          taxBase: net,
          taxAmount: tax,
          exemptionCode: tax > 0 ? undefined : "M11",
        },
      ],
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

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#f7f8fa] text-[#1a3a5a]">
        <Loader2 className="h-8 w-8 animate-spin" />
        <p className="text-sm">A carregar fatura…</p>
      </div>
    );
  }

  if (error || !templateData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#f7f8fa] px-6 text-center">
        <AlertTriangle className="h-10 w-10 text-amber-600" />
        <h1 className="text-lg font-semibold text-[#1a3a5a]">Fatura indisponível</h1>
        <p className="text-sm text-muted-foreground max-w-md">{error || "Documento não encontrado."}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7f8fa] py-6 px-3">
      <div className="mx-auto max-w-4xl mb-4 flex items-center gap-2 text-[#1a3a5a]">
        <FileText className="h-5 w-5" />
        <span className="text-sm font-medium">{templateData.documentNumber}</span>
      </div>
      <AgtCertifiedInvoiceTemplate data={templateData} showActions={false} />
    </div>
  );
}
