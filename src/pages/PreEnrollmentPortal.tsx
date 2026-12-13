import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, Upload, FileText, PenLine, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { uploadFileToR2, R2UploadError } from "@/lib/r2/uploadFileToR2";
import { cn } from "@/lib/utils";

type Step = "dados" | "documentos" | "contrato" | "pagamento" | "concluido";

const DOC_TYPES = [
  { id: "bi", label: "BI / Passaporte do encarregado" },
  { id: "cedula", label: "Cédula / BI do aluno" },
  { id: "vaccine", label: "Cartão de vacinas" },
  { id: "certificate", label: "Certificado de habilitações" },
] as const;

type AppDoc = {
  id: string;
  doc_type: string;
  file_url: string;
  file_name: string | null;
  validation_status: string;
};

type AppState = {
  id: string;
  public_token: string;
  school_name: string | null;
  student_name: string;
  fee_amount: number | null;
  fee_proof_url: string | null;
  contract_signed_at: string | null;
  status: string;
  documents: AppDoc[];
};

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

export default function PreEnrollmentPortal() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get("token");

  const [step, setStep] = useState<Step>("dados");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string | null>(null);
  const [app, setApp] = useState<AppState | null>(null);

  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [parentTaxId, setParentTaxId] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentBirth, setStudentBirth] = useState("");
  const [studentGender, setStudentGender] = useState("");
  const [desiredGrade, setDesiredGrade] = useState("");
  const [desiredShift, setDesiredShift] = useState("");
  const [notes, setNotes] = useState("");

  const [signerName, setSignerName] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const loadApp = useCallback(async (token: string) => {
    const { data, error: err } = await supabase.rpc("get_application_by_token" as never, {
      p_token: token,
    } as never);
    if (err || !data) throw new Error(err?.message || "Candidatura não encontrada");
    const row = data as unknown as AppState;
    setApp(row);
    setSchoolName(row.school_name);
    if (row.contract_signed_at && row.fee_proof_url) setStep("concluido");
    else if (row.contract_signed_at) setStep("pagamento");
    else if ((row.documents?.length ?? 0) >= 1) setStep("contrato");
    else setStep("documentos");
  }, []);

  useEffect(() => {
    if (!slug) return;
    void (async () => {
      const { data } = await supabase.rpc("get_public_school_site", { p_slug: slug });
      const payload = data as { school?: { name?: string } } | null;
      if (payload?.school?.name) setSchoolName(payload.school.name);
    })();
  }, [slug]);

  useEffect(() => {
    if (!tokenFromUrl) return;
    setBusy(true);
    void loadApp(tokenFromUrl)
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"))
      .finally(() => setBusy(false));
  }, [tokenFromUrl, loadApp]);

  const submitDados = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("submit_school_application" as never, {
        p_slug: slug,
        p_parent_name: parentName,
        p_parent_phone: parentPhone,
        p_student_name: studentName,
        p_parent_email: parentEmail || null,
        p_parent_tax_id: parentTaxId || null,
        p_student_birth_date: studentBirth || null,
        p_student_gender: studentGender || null,
        p_desired_grade: desiredGrade || null,
        p_desired_shift: desiredShift || null,
        p_notes: notes || null,
        p_academic_year_id: null,
      } as never);
      if (err || !data) throw new Error(err?.message || "Falha ao submeter");
      const created = data as { id: string; public_token: string; fee_amount: number | null };
      setSearchParams({ token: created.public_token });
      await loadApp(created.public_token);
      setStep("documentos");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro");
    } finally {
      setBusy(false);
    }
  };

  const uploadDoc = async (docType: string, file: File) => {
    if (!app?.public_token) return;
    setBusy(true);
    setError(null);
    try {
      const url = await uploadFileToR2(file, {
        prefix: "application-documents",
        applicationToken: app.public_token,
      });
      const { error: err } = await supabase.rpc("attach_application_document" as never, {
        p_token: app.public_token,
        p_doc_type: docType,
        p_file_url: url,
        p_file_name: file.name,
        p_mime_type: file.type || null,
      } as never);
      if (err) throw new Error(err.message);
      await loadApp(app.public_token);
    } catch (e) {
      const msg =
        e instanceof R2UploadError || e instanceof Error ? e.message : "Falha no upload";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const initCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
  };

  useEffect(() => {
    if (step === "contrato") initCanvas();
  }, [step]);

  const pointer = (ev: React.PointerEvent<HTMLCanvasElement>, type: "down" | "move" | "up") => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * c.width;
    const y = ((ev.clientY - rect.top) / rect.height) * c.height;
    if (type === "down") {
      drawing.current = true;
      ctx.beginPath();
      ctx.moveTo(x, y);
      c.setPointerCapture(ev.pointerId);
    } else if (type === "move" && drawing.current) {
      ctx.lineTo(x, y);
      ctx.stroke();
    } else if (type === "up") {
      drawing.current = false;
    }
  };

  const signContract = async () => {
    if (!app?.public_token || !canvasRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const dataUrl = canvasRef.current.toDataURL("image/png");
      const { error: err } = await supabase.rpc("sign_application_contract" as never, {
        p_token: app.public_token,
        p_signer_name: signerName || parentName || app.student_name,
        p_signature_data: dataUrl,
      } as never);
      if (err) throw new Error(err.message);
      await loadApp(app.public_token);
      setStep("pagamento");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao assinar");
    } finally {
      setBusy(false);
    }
  };

  const uploadFeeProof = async (file: File) => {
    if (!app?.public_token) return;
    await uploadDoc("fee_proof", file);
    setStep("concluido");
  };

  const uploadedTypes = new Set(app?.documents?.map((d) => d.doc_type) ?? []);
  const steps: { id: Step; label: string; icon: typeof FileText }[] = [
    { id: "dados", label: "Dados", icon: FileText },
    { id: "documentos", label: "Documentos", icon: Upload },
    { id: "contrato", label: "Contrato", icon: PenLine },
    { id: "pagamento", label: "Taxa", icon: Wallet },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white text-slate-900">
      <header className="border-b border-slate-200 bg-white/90 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Pré-inscrição</p>
            <h1 className="text-lg font-bold">{schoolName || "Escola"}</h1>
          </div>
          {slug && (
            <Link to={`/s/${slug}`} className="text-sm font-medium text-sky-700 hover:underline">
              Voltar ao site
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-6">
        <nav className="mb-6 flex gap-1 overflow-x-auto">
          {steps.map((s, i) => (
            <div
              key={s.id}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold",
                step === s.id || (step === "concluido" && i === steps.length - 1)
                  ? "bg-sky-600 text-white"
                  : "bg-slate-100 text-slate-600",
              )}
            >
              <s.icon className="h-3.5 w-3.5" />
              {s.label}
            </div>
          ))}
        </nav>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {busy && !app && step === "dados" && tokenFromUrl ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
          </div>
        ) : null}

        {step === "dados" && !tokenFromUrl && (
          <form onSubmit={submitDados} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-600">
              Complete a candidatura no telemóvel: dados, documentos, assinatura do termo e comprovativo da taxa.
            </p>
            <div className="space-y-2">
              <Label>Nome do encarregado *</Label>
              <Input value={parentName} onChange={(e) => setParentName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Telefone *</Label>
              <Input value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>NIF do encarregado</Label>
              <Input value={parentTaxId} onChange={(e) => setParentTaxId(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Nome do aluno *</Label>
              <Input value={studentName} onChange={(e) => setStudentName(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Data de nascimento</Label>
                <Input type="date" value={studentBirth} onChange={(e) => setStudentBirth(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Género</Label>
                <Input value={studentGender} onChange={(e) => setStudentGender(e.target.value)} placeholder="M/F" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Classe pretendida</Label>
                <Input value={desiredGrade} onChange={(e) => setDesiredGrade(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Turno</Label>
                <select
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={desiredShift}
                  onChange={(e) => setDesiredShift(e.target.value)}
                >
                  <option value="">—</option>
                  <option value="Manhã">Manhã</option>
                  <option value="Tarde">Tarde</option>
                  <option value="Integral">Integral</option>
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Notas</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continuar"}
            </Button>
          </form>
        )}

        {step === "documentos" && app && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-600">
              Envie os documentos do aluno <strong>{app.student_name}</strong>. Pode continuar e completar depois com o
              mesmo link.
            </p>
            <ul className="space-y-3">
              {DOC_TYPES.map((d) => (
                <li key={d.id} className="rounded-xl border border-slate-100 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{d.label}</span>
                    {uploadedTypes.has(d.id) ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Enviado
                      </span>
                    ) : null}
                  </div>
                  <Input
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadDoc(d.id, f);
                    }}
                  />
                </li>
              ))}
            </ul>
            <Button className="w-full" onClick={() => setStep("contrato")} disabled={busy}>
              Continuar para o contrato
            </Button>
          </div>
        )}

        {step === "contrato" && app && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
              <p className="mb-2 font-semibold text-slate-900">Termo de compromisso</p>
              <p>
                Declaro que as informações e documentos apresentados na pré-inscrição de{" "}
                <strong>{app.student_name}</strong> são verdadeiros. Comprometo-me a cumprir o regulamento interno da
                escola e a liquidar a taxa de inscrição no prazo indicado.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Nome completo do signatário</Label>
              <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} placeholder={parentName} />
            </div>
            <div className="space-y-2">
              <Label>Assinatura (desenhe com o dedo)</Label>
              <canvas
                ref={canvasRef}
                width={640}
                height={220}
                className="w-full touch-none rounded-xl border border-slate-200 bg-white"
                onPointerDown={(e) => pointer(e, "down")}
                onPointerMove={(e) => pointer(e, "move")}
                onPointerUp={(e) => pointer(e, "up")}
              />
              <Button type="button" variant="outline" size="sm" onClick={initCanvas}>
                Limpar
              </Button>
            </div>
            <Button className="w-full" onClick={() => void signContract()} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Assinar e continuar"}
            </Button>
          </div>
        )}

        {step === "pagamento" && app && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-600">
              Taxa de inscrição:{" "}
              <strong className="text-slate-900">
                {app.fee_amount && Number(app.fee_amount) > 0 ? fmtAOA(Number(app.fee_amount)) : "A definir pela escola"}
              </strong>
            </p>
            <p className="text-sm text-slate-600">
              Efectue o pagamento (transferência / Multicaixa Express) e anexe o comprovativo. A secretaria valida e
              conclui a matrícula.
            </p>
            <Input
              type="file"
              accept="image/*,application/pdf"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadFeeProof(f);
              }}
            />
            {app.fee_proof_url ? (
              <Button className="w-full" onClick={() => setStep("concluido")}>
                Já enviei — concluir
              </Button>
            ) : null}
          </div>
        )}

        {step === "concluido" && app && (
          <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="text-xl font-bold text-emerald-950">Candidatura submetida</h2>
            <p className="text-sm text-emerald-900">
              A escola vai validar os documentos e o pagamento. Guarde este link para acompanhar o processo.
            </p>
            {slug && (
              <Link to={`/s/${slug}`} className="inline-block text-sm font-semibold text-sky-800 underline">
                Voltar ao site da escola
              </Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
