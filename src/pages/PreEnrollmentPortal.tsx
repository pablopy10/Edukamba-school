import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, Upload, FileText, PenLine, Plus, Trash2, UserRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uploadFileToR2, R2UploadError } from "@/lib/r2/uploadFileToR2";
import { cn } from "@/lib/utils";

type Step = "encarregado" | "alunos" | "documentos" | "assinatura" | "concluido";

const GUARDIAN_TAB_KEY = "__guardian__";

const GUARDIAN_DOC_TYPES = [
  { id: "bi", label: "BI / Passaporte do encarregado" },
] as const;

const STUDENT_DOC_TYPES = [
  { id: "cedula", label: "Cédula / BI do aluno" },
  { id: "vaccine", label: "Cartão de vacinas" },
  { id: "certificate", label: "Certificado de habilitações" },
] as const;

const GENDER_OPTIONS = [
  { value: "Masculino", label: "Masculino" },
  { value: "Feminino", label: "Feminino" },
  { value: "Prefiro não dizer", label: "Prefiro não dizer" },
] as const;

type ClassroomOpt = {
  id: string;
  name: string;
  grade_level: string | null;
  period: string | null;
};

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
  parent_name?: string | null;
  student_name: string;
  fee_amount: number | null;
  fee_proof_url: string | null;
  contract_signed_at: string | null;
  status: string;
  documents: AppDoc[];
};

type StudentDraft = {
  key: string;
  name: string;
  birth: string;
  gender: string;
  classroomId: string;
  shift: string;
};

type SubmittedStudent = {
  key: string;
  name: string;
  token: string;
  app: AppState | null;
};

const newStudentDraft = (): StudentDraft => ({
  key: crypto.randomUUID(),
  name: "",
  birth: "",
  gender: "",
  classroomId: "",
  shift: "",
});

const shiftFromPeriod = (period: string | null | undefined): string => {
  if (period === "Manhã" || period === "Tarde" || period === "Integral") return period;
  return "";
};

const parseTokensFromSearch = (params: URLSearchParams): string[] => {
  const multi = (params.get("tokens") || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  if (multi.length > 0) return multi;
  const single = params.get("token")?.trim();
  return single ? [single] : [];
};

export default function PreEnrollmentPortal() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tokensFromUrl = parseTokensFromSearch(searchParams);
  const tokensFromUrlKey = tokensFromUrl.join(",");

  const [step, setStep] = useState<Step>("encarregado");
  const [maxReachedStep, setMaxReachedStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string | null>(null);
  const [yearLabel, setYearLabel] = useState<string | null>(null);
  const [academicYearId, setAcademicYearId] = useState<string | null>(null);
  const [classrooms, setClassrooms] = useState<ClassroomOpt[]>([]);

  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [parentTaxId, setParentTaxId] = useState("");
  const [students, setStudents] = useState<StudentDraft[]>([newStudentDraft()]);

  const [submitted, setSubmitted] = useState<SubmittedStudent[]>([]);
  const [docsTabKey, setDocsTabKey] = useState<string>(GUARDIAN_TAB_KEY);

  const [signerName, setSignerName] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const loadAppByToken = useCallback(async (token: string): Promise<AppState> => {
    const { data, error: err } = await supabase.rpc("get_application_by_token" as never, {
      p_token: token,
    } as never);
    if (err || !data) throw new Error(err?.message || "Candidatura não encontrada");
    return data as unknown as AppState;
  }, []);

  const refreshSubmittedApps = useCallback(
    async (list: SubmittedStudent[]) => {
      const next: SubmittedStudent[] = [];
      for (const item of list) {
        try {
          const app = await loadAppByToken(item.token);
          next.push({ ...item, name: app.student_name || item.name, app });
        } catch {
          next.push(item);
        }
      }
      setSubmitted(next);
      if (next[0]?.app?.school_name) setSchoolName(next[0].app.school_name);
      if (next[0]?.app?.parent_name) setParentName(next[0].app.parent_name);
      return next;
    },
    [loadAppByToken],
  );

  const writeTokensToUrl = useCallback(
    (tokens: string[]) => {
      const unique = [...new Set(tokens.filter(Boolean))];
      if (unique.length === 0) {
        setSearchParams({});
        return;
      }
      setSearchParams({
        tokens: unique.join(","),
        token: unique[0],
      });
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (!slug) return;
    void (async () => {
      const { data, error: err } = await supabase.rpc("get_public_pre_enrollment_options" as never, {
        p_slug: slug,
      } as never);
      if (err || !data) {
        const { data: site } = await supabase.rpc("get_public_school_site", { p_slug: slug });
        const payload = site as { school?: { name?: string } } | null;
        if (payload?.school?.name) setSchoolName(payload.school.name);
        return;
      }
      const payload = data as {
        school_name?: string;
        academic_year_id?: string | null;
        academic_year_label?: string | null;
        classrooms?: ClassroomOpt[];
      };
      if (payload.school_name) setSchoolName(payload.school_name);
      setAcademicYearId(payload.academic_year_id ?? null);
      setYearLabel(payload.academic_year_label ?? null);
      setClassrooms(Array.isArray(payload.classrooms) ? payload.classrooms : []);
    })();
  }, [slug]);

  useEffect(() => {
    if (tokensFromUrl.length === 0) return;
    let cancelled = false;
    setBusy(true);
    void (async () => {
      try {
        const entries: SubmittedStudent[] = [];
        for (const token of tokensFromUrl) {
          const app = await loadAppByToken(token);
          entries.push({
            key: app.id,
            name: app.student_name,
            token: app.public_token,
            app,
          });
        }
        if (cancelled) return;
        setSubmitted(entries);
        setSchoolName(entries[0]?.app?.school_name ?? null);
        if (entries[0]?.app?.parent_name) setParentName(entries[0].app.parent_name);
        setDocsTabKey(GUARDIAN_TAB_KEY);
        const allSigned = entries.every((e) => !!e.app?.contract_signed_at);
        setMaxReachedStep((m) => Math.max(m, allSigned ? 3 : 2));
        setStep(allSigned ? "concluido" : "documentos");
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Erro ao carregar");
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tokensFromUrlKey, loadAppByToken]);

  const updateStudent = (key: string, patch: Partial<StudentDraft>) => {
    setStudents((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };

  const addStudent = () => {
    if (students.length >= 6) return;
    setStudents((prev) => [...prev, newStudentDraft()]);
  };

  const removeStudent = (key: string) => {
    setStudents((prev) => (prev.length <= 1 ? prev : prev.filter((s) => s.key !== key)));
  };

  const goToAlunos = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (parentName.trim().length < 2 || parentPhone.trim().length < 6) {
      setError("Indique o nome e telefone do encarregado.");
      return;
    }
    setMaxReachedStep((m) => Math.max(m, 1));
    setStep("alunos");
  };

  const submitAlunos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;

    // Já submeteu: só avança (evita duplicar candidaturas ao voltar).
    if (submitted.length > 0) {
      setError(null);
      setMaxReachedStep((m) => Math.max(m, 2));
      setStep("documentos");
      return;
    }

    const cleaned = students
      .map((s) => ({ ...s, name: s.name.trim() }))
      .filter((s) => s.name.length >= 2);

    if (cleaned.length === 0) {
      setError("Indique pelo menos um aluno.");
      return;
    }
    if (cleaned.some((s) => !s.classroomId)) {
      setError("Seleccione a turma pretendida para cada aluno.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const created: SubmittedStudent[] = [];
      for (const student of cleaned) {
        const classroom = classrooms.find((c) => c.id === student.classroomId);
        const { data, error: err } = await supabase.rpc("submit_school_application" as never, {
          p_slug: slug,
          p_parent_name: parentName,
          p_parent_phone: parentPhone,
          p_student_name: student.name,
          p_parent_email: parentEmail || null,
          p_parent_tax_id: parentTaxId || null,
          p_student_birth_date: student.birth || null,
          p_student_gender: student.gender || null,
          p_desired_grade: classroom?.name ?? null,
          p_desired_shift: student.shift || shiftFromPeriod(classroom?.period) || null,
          p_notes: null,
          p_academic_year_id: academicYearId,
          p_desired_classroom_id: student.classroomId,
        } as never);
        if (err || !data) throw new Error(err?.message || `Falha ao submeter ${student.name}`);
        const row = data as { id: string; public_token: string; student_name?: string };
        created.push({
          key: student.key || row.id,
          name: row.student_name || student.name,
          token: row.public_token,
          app: null,
        });
      }

      const refreshed = await refreshSubmittedApps(created);
      setDocsTabKey(GUARDIAN_TAB_KEY);
      writeTokensToUrl(refreshed.map((r) => r.token));
      setMaxReachedStep((m) => Math.max(m, 2));
      setStep("documentos");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro");
    } finally {
      setBusy(false);
    }
  };

  const attachDocToToken = async (token: string, docType: string, fileUrl: string, fileName: string, mimeType: string | null) => {
    const { error: err } = await supabase.rpc("attach_application_document" as never, {
      p_token: token,
      p_doc_type: docType,
      p_file_url: fileUrl,
      p_file_name: fileName,
      p_mime_type: mimeType,
    } as never);
    if (err) throw new Error(err.message);
  };

  /** Documento do encarregado: grava em todas as candidaturas dos alunos. */
  const uploadGuardianDoc = async (docType: string, file: File) => {
    if (submitted.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const url = await uploadFileToR2(file, {
        prefix: "application-documents",
        applicationToken: submitted[0].token,
      });
      for (const item of submitted) {
        const already = item.app?.documents?.some((d) => d.doc_type === docType);
        if (already) continue;
        await attachDocToToken(item.token, docType, url, file.name, file.type || null);
      }
      await refreshSubmittedApps(submitted);
    } catch (e) {
      const msg =
        e instanceof R2UploadError || e instanceof Error ? e.message : "Falha no upload";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const uploadStudentDoc = async (token: string, docType: string, file: File) => {
    setBusy(true);
    setError(null);
    try {
      const url = await uploadFileToR2(file, {
        prefix: "application-documents",
        applicationToken: token,
      });
      await attachDocToToken(token, docType, url, file.name, file.type || null);
      await refreshSubmittedApps(submitted);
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
    if (step === "assinatura") initCanvas();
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
    if (!canvasRef.current || submitted.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const dataUrl = canvasRef.current.toDataURL("image/png");
      const name = signerName || parentName || submitted[0]?.name || "Encarregado";
      for (const item of submitted) {
        if (item.app?.contract_signed_at) continue;
        const { error: err } = await supabase.rpc("sign_application_contract" as never, {
          p_token: item.token,
          p_signer_name: name,
          p_signature_data: dataUrl,
        } as never);
        if (err) throw new Error(err.message);
      }
      await refreshSubmittedApps(submitted);
      setStep("concluido");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao assinar");
    } finally {
      setBusy(false);
    }
  };

  const isGuardianDocsTab = docsTabKey === GUARDIAN_TAB_KEY || !docsTabKey;
  const activeDocsStudent = isGuardianDocsTab
    ? null
    : (submitted.find((s) => s.key === docsTabKey) ?? null);

  const guardianUploadedTypes = new Set(
    (submitted[0]?.app?.documents ?? [])
      .filter((d) => GUARDIAN_DOC_TYPES.some((t) => t.id === d.doc_type))
      .map((d) => d.doc_type),
  );
  const studentUploadedTypes = new Set(activeDocsStudent?.app?.documents?.map((d) => d.doc_type) ?? []);

  const docsTabs = [
    {
      key: GUARDIAN_TAB_KEY,
      label: parentName.trim() || "Encarregado",
    },
    ...submitted.map((s) => ({
      key: s.key,
      label: s.name,
    })),
  ];

  const wizardSteps: { id: Step; label: string; icon: typeof FileText }[] = [
    { id: "encarregado", label: "Encarregado", icon: UserRound },
    { id: "alunos", label: "Aluno", icon: FileText },
    { id: "documentos", label: "Documentos", icon: Upload },
    { id: "assinatura", label: "Assinatura", icon: PenLine },
  ];

  const stepIndex = (id: Step) => wizardSteps.findIndex((s) => s.id === id);
  const currentStepIndex = step === "concluido" ? wizardSteps.length - 1 : stepIndex(step);

  const canGoToStep = (target: Step): boolean => {
    if (step === "concluido") return false;
    const idx = stepIndex(target);
    if (idx < 0) return false;
    if (idx <= maxReachedStep) {
      if ((target === "documentos" || target === "assinatura") && submitted.length === 0) return false;
      return true;
    }
    return false;
  };

  const goToStep = (target: Step) => {
    if (!canGoToStep(target) || target === step) return;
    setError(null);
    if (target === "assinatura") setSignerName((n) => n || parentName);
    setStep(target);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white text-slate-900">
      <header className="border-b border-slate-200 bg-white/90 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Pré-inscrição</p>
            <h1 className="text-lg font-bold">{schoolName || "Escola"}</h1>
            {yearLabel ? <p className="text-xs text-slate-500">Ano lectivo {yearLabel}</p> : null}
          </div>
          {slug && (
            <Link to={`/s/${slug}`} className="text-sm font-medium text-sky-700 hover:underline">
              Voltar ao site
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-6">
        {step !== "concluido" ? (
          <nav className="mb-6 flex gap-1 overflow-x-auto" aria-label="Passos da pré-inscrição">
            {wizardSteps.map((s, i) => {
              const active = s.id === step;
              const reachable = canGoToStep(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goToStep(s.id)}
                  disabled={!reachable && !active}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-sky-600 text-white"
                      : reachable
                        ? "bg-sky-100 text-sky-800 hover:bg-sky-200"
                        : "cursor-not-allowed bg-slate-100 text-slate-400",
                    i <= currentStepIndex && !active && reachable ? "ring-1 ring-sky-200" : null,
                  )}
                >
                  <s.icon className="h-3.5 w-3.5" />
                  {s.label}
                </button>
              );
            })}
          </nav>
        ) : null}

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {busy && tokensFromUrl.length > 0 && submitted.length === 0 ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
          </div>
        ) : null}

        {step === "encarregado" && (
          <form onSubmit={goToAlunos} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-base font-semibold">Dados do encarregado</h2>
              <p className="mt-1 text-sm text-slate-600">Comece pelos seus contactos. Depois indica o(s) aluno(s).</p>
            </div>
            <div className="space-y-2">
              <Label>Nome do encarregado *</Label>
              <Input value={parentName} onChange={(e) => setParentName(e.target.value)} required autoComplete="name" />
            </div>
            <div className="space-y-2">
              <Label>Telefone *</Label>
              <Input value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} required autoComplete="tel" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} autoComplete="email" />
              </div>
              <div className="space-y-2">
                <Label>NIF</Label>
                <Input value={parentTaxId} onChange={(e) => setParentTaxId(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button type="submit" className="w-full sm:flex-1">
                Continuar
              </Button>
              {slug ? (
                <Button type="button" variant="outline" className="w-full sm:w-auto" asChild>
                  <Link to={`/s/${slug}`}>Voltar</Link>
                </Button>
              ) : null}
            </div>
          </form>
        )}

        {step === "alunos" && (
          <form onSubmit={(e) => void submitAlunos(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">Dados do aluno</h2>
                <p className="mt-1 text-sm text-slate-600">Pode pré-inscrever um ou mais alunos.</p>
              </div>
              <Button type="button" variant="outline" size="sm" className="gap-1 shrink-0" onClick={addStudent} disabled={students.length >= 6}>
                <Plus className="h-4 w-4" />
                Aluno
              </Button>
            </div>

            {classrooms.length === 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Ainda não há turmas no ano lectivo activo. Contacte a escola ou tente mais tarde.
              </p>
            ) : null}

            {students.map((student, index) => (
              <div key={student.key} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-800">Aluno {index + 1}</p>
                  {students.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-slate-500 hover:text-red-600"
                      onClick={() => removeStudent(student.key)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label>Nome do aluno *</Label>
                  <Input
                    value={student.name}
                    onChange={(e) => updateStudent(student.key, { name: e.target.value })}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Data de nascimento</Label>
                    <Input
                      type="date"
                      value={student.birth}
                      onChange={(e) => updateStudent(student.key, { birth: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Género</Label>
                    <select
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={student.gender}
                      onChange={(e) => updateStudent(student.key, { gender: e.target.value })}
                    >
                      <option value="">—</option>
                      {GENDER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Turma pretendida *</Label>
                  <select
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={student.classroomId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const room = classrooms.find((c) => c.id === id);
                      updateStudent(student.key, {
                        classroomId: id,
                        shift: student.shift || shiftFromPeriod(room?.period),
                      });
                    }}
                    required
                    disabled={classrooms.length === 0}
                  >
                    <option value="">Seleccionar turma…</option>
                    {classrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.period ? ` · ${c.period}` : ""}
                        {c.grade_level ? ` (${c.grade_level})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label>Turno</Label>
                  <select
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={student.shift}
                    onChange={(e) => updateStudent(student.key, { shift: e.target.value })}
                  >
                    <option value="">—</option>
                    <option value="Manhã">Manhã</option>
                    <option value="Tarde">Tarde</option>
                    <option value="Integral">Integral</option>
                  </select>
                </div>
              </div>
            ))}

            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button type="submit" className="w-full sm:flex-1" disabled={busy || (submitted.length === 0 && classrooms.length === 0)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continuar para documentos"}
              </Button>
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => goToStep("encarregado")}>
                Voltar
              </Button>
            </div>
          </form>
        )}

        {step === "documentos" && submitted.length > 0 && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-base font-semibold">Documentos</h2>
              <p className="mt-1 text-sm text-slate-600">
                Separe os ficheiros do encarregado e de cada aluno. Use as abas com os nomes.
              </p>
            </div>

            <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
              {docsTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setDocsTabKey(tab.key)}
                  className={cn(
                    "max-w-[10rem] shrink-0 truncate rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
                    docsTabKey === tab.key
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                  title={tab.label}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isGuardianDocsTab ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  Documentos de {parentName.trim() || "Encarregado"}
                </p>
                <ul className="space-y-3">
                  {GUARDIAN_DOC_TYPES.map((d) => (
                    <li key={`guardian-${d.id}`} className="rounded-xl border border-slate-100 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{d.label}</span>
                        {guardianUploadedTypes.has(d.id) ? (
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
                          if (f) void uploadGuardianDoc(d.id, f);
                          e.target.value = "";
                        }}
                      />
                      {(submitted[0]?.app?.documents ?? [])
                        .filter((doc) => doc.doc_type === d.id)
                        .map((doc) => (
                          <a
                            key={doc.id}
                            href={doc.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 block truncate text-xs font-medium text-sky-700 hover:underline"
                          >
                            {doc.file_name || "Ver ficheiro"}
                          </a>
                        ))}
                    </li>
                  ))}
                </ul>
              </div>
            ) : activeDocsStudent ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  Documentos de {activeDocsStudent.name}
                </p>
                <ul className="space-y-3">
                  {STUDENT_DOC_TYPES.map((d) => (
                    <li key={`${activeDocsStudent.key}-${d.id}`} className="rounded-xl border border-slate-100 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{d.label}</span>
                        {studentUploadedTypes.has(d.id) ? (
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
                          if (f) void uploadStudentDoc(activeDocsStudent.token, d.id, f);
                          e.target.value = "";
                        }}
                      />
                      {(activeDocsStudent.app?.documents ?? [])
                        .filter((doc) => doc.doc_type === d.id)
                        .map((doc) => (
                          <a
                            key={doc.id}
                            href={doc.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 block truncate text-xs font-medium text-sky-700 hover:underline"
                          >
                            {doc.file_name || "Ver ficheiro"}
                          </a>
                        ))}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-slate-600">Seleccione uma aba para enviar documentos.</p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button
                className="w-full sm:flex-1"
                onClick={() => {
                  setSignerName(parentName);
                  setMaxReachedStep((m) => Math.max(m, 3));
                  setStep("assinatura");
                }}
                disabled={busy}
              >
                Continuar para assinatura
              </Button>
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => goToStep("alunos")}>
                Voltar
              </Button>
            </div>
          </div>
        )}

        {step === "assinatura" && submitted.length > 0 && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
              <p className="mb-2 font-semibold text-slate-900">Termo de compromisso</p>
              <p>
                Declaro que as informações e documentos apresentados na pré-inscrição
                {submitted.length > 1 ? (
                  <>
                    {" "}
                    de <strong>{submitted.map((s) => s.name).join(", ")}</strong>
                  </>
                ) : (
                  <>
                    {" "}
                    de <strong>{submitted[0]?.name}</strong>
                  </>
                )}{" "}
                são verdadeiros. Comprometo-me a cumprir o regulamento interno da escola. Ao assinar, a candidatura é
                enviada à escola para análise.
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
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button className="w-full sm:flex-1" onClick={() => void signContract()} disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Assinar e enviar candidatura"}
              </Button>
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => goToStep("documentos")}>
                Voltar
              </Button>
            </div>
          </div>
        )}

        {step === "concluido" && (
          <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="text-xl font-bold text-emerald-950">Candidatura submetida</h2>
            <p className="text-sm text-emerald-900">
              {submitted.length > 1
                ? `${submitted.length} pré-inscrições foram enviadas. A escola vai analisar os dados e documentos e entrará em contacto.`
                : "A pré-inscrição foi enviada. A escola vai analisar os dados e documentos e entrará em contacto."}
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
