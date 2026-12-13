import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Loader2, ShieldAlert, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type VerifyResult = {
  valid: boolean;
  revoked: boolean;
  verify_code: string;
  doc_type: string;
  title: string;
  body_text: string | null;
  issued_at: string;
  student_name: string | null;
  school_name: string | null;
  school_logo: string | null;
};

const DOC_LABELS: Record<string, string> = {
  declaration_with_grades: "Declaração com notas",
  declaration_without_grades: "Declaração sem notas",
  certificate: "Certificado de habilitações",
  transfer_guide: "Guia de transferência",
  school_pass: "Passe escolar",
  student_card: "Cartão de estudante",
};

export default function VerificarDocumento() {
  const { code } = useParams<{ code: string }>();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<VerifyResult | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const { data } = await supabase.rpc("verify_academic_document" as never, {
        p_code: decodeURIComponent(code),
      } as never);
      if (cancelled) return;
      setResult((data as VerifyResult | null) ?? null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-slate-500" />
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <XCircle className="h-12 w-12 text-red-500" />
        <h1 className="text-2xl font-bold">Documento não encontrado</h1>
        <p className="max-w-md text-sm text-slate-500">
          O código QR não corresponde a um documento académico emitido no Edukamba.
        </p>
      </div>
    );
  }

  const ok = result.valid && !result.revoked;

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          {ok ? (
            <CheckCircle2 className="h-10 w-10 shrink-0 text-emerald-600" />
          ) : (
            <ShieldAlert className="h-10 w-10 shrink-0 text-amber-600" />
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Verificação antifraude</p>
            <h1 className="text-xl font-bold text-slate-900">
              {ok ? "Documento válido" : "Documento revogado ou inválido"}
            </h1>
          </div>
        </div>
        {result.school_logo ? (
          <img src={result.school_logo} alt="" className="mb-4 h-12 object-contain" />
        ) : null}
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-slate-500">Escola</dt>
            <dd className="font-semibold">{result.school_name}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Aluno</dt>
            <dd className="font-semibold">{result.student_name}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Tipo</dt>
            <dd className="font-semibold">{DOC_LABELS[result.doc_type] ?? result.doc_type}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Título</dt>
            <dd className="font-semibold">{result.title}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Emitido em</dt>
            <dd className="font-semibold">{new Date(result.issued_at).toLocaleString("pt-PT")}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Código</dt>
            <dd className="font-mono text-xs font-semibold">{result.verify_code}</dd>
          </div>
        </dl>
        {result.body_text ? (
          <p className="mt-5 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{result.body_text}</p>
        ) : null}
      </div>
    </div>
  );
}
