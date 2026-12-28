import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  GraduationCap,
  LayoutGrid,
  List,
  Loader2,
  Merge,
  MessageCircle,
  Plus,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { whatsappLink } from "@/components/website-templates/types";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";

type LeadStatus = "novo" | "contactado" | "visita_agendada" | "pre_matricula" | "matriculado" | "perdido";

type LeadRow = {
  id: string;
  school_id: string;
  source: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string | null;
  student_name: string | null;
  desired_grade: string | null;
  desired_shift: string | null;
  preferred_visit_date: string | null;
  notes: string | null;
  status: LeadStatus;
  assigned_to: string | null;
  welcome_message: string | null;
  created_at: string;
};

const STAGES: { key: LeadStatus; label: string }[] = [
  { key: "novo", label: "Novo Lead" },
  { key: "contactado", label: "Contactado" },
  { key: "visita_agendada", label: "Visita Agendada" },
  { key: "pre_matricula", label: "Pré-Matrícula" },
  { key: "matriculado", label: "Matriculado" },
  { key: "perdido", label: "Perdido" },
];

const STATUS_RANK: Record<LeadStatus, number> = {
  perdido: 0,
  novo: 1,
  contactado: 2,
  visita_agendada: 3,
  pre_matricula: 4,
  matriculado: 5,
};

function normalizePhone(phone: string) {
  return phone.replace(/[^\d+]/g, "").replace(/^\+/, "");
}

export default function LeadsCrm() {
  const { user } = useAuth();
  const { canWrite } = useModuleAccess("leads");
  const navigate = useNavigate();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"kanban" | "list">("kanban");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const { step, goTo, goNext, goBack } = useDialogSteps(newOpen);
  const stepCount = 2;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
  const [keepId, setKeepId] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const [draft, setDraft] = useState({
    parent_name: "",
    parent_phone: "",
    parent_email: "",
    student_name: "",
    desired_grade: "",
    desired_shift: "Manhã",
    notes: "",
  });

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", user.id)
      .maybeSingle();
    const sid = effectiveSchoolIdFromProfile(profile);
    if (!sid) {
      setLoading(false);
      return;
    }
    setSchoolId(sid);
    const { data, error } = await supabase
      .from("school_leads")
      .select("*")
      .eq("school_id", sid)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setLeads(((data ?? []) as unknown) as LeadRow[]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const byStatus = useMemo(() => {
    const map: Record<LeadStatus, LeadRow[]> = {
      novo: [],
      contactado: [],
      visita_agendada: [],
      pre_matricula: [],
      matriculado: [],
      perdido: [],
    };
    leads.forEach((l) => {
      const s = (STAGES.some((x) => x.key === l.status) ? l.status : "novo") as LeadStatus;
      map[s].push(l);
    });
    return map;
  }, [leads]);

  const duplicatePhoneKeys = useMemo(() => {
    const counts = new Map<string, number>();
    leads.forEach((l) => {
      const key = normalizePhone(l.parent_phone);
      if (key.length < 8) return;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k));
  }, [leads]);

  const selectedLeads = useMemo(
    () => leads.filter((l) => selectedIds.has(l.id)),
    [leads, selectedIds],
  );

  const toggleSelected = (id: string, checked?: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const on = checked ?? !next.has(id);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const openMergeDialog = () => {
    if (selectedLeads.length < 2) {
      toast.error("Seleccione pelo menos 2 leads para mesclar.");
      return;
    }
    const preferred = [...selectedLeads].sort(
      (a, b) => (STATUS_RANK[b.status] ?? 0) - (STATUS_RANK[a.status] ?? 0) || a.created_at.localeCompare(b.created_at),
    )[0];
    setKeepId(preferred?.id ?? selectedLeads[0].id);
    setMergeOpen(true);
  };

  const confirmMerge = async () => {
    if (!keepId || selectedLeads.length < 2) return;
    const mergeIds = selectedLeads.map((l) => l.id).filter((id) => id !== keepId);
    if (mergeIds.length === 0) {
      toast.error("Escolha um lead principal e pelo menos um a fundir.");
      return;
    }
    setMerging(true);
    const { error } = await supabase.rpc("merge_school_leads", {
      p_keep_id: keepId,
      p_merge_ids: mergeIds,
    });
    setMerging(false);
    if (error) return toast.error(error.message);
    setMergeOpen(false);
    setSelectedIds(new Set());
    setKeepId(null);
    toast.success("Leads mesclados.");
    void load();
  };

  const setStatus = async (id: string, status: LeadStatus) => {
    setBusyId(id);
    const { error } = await supabase.from("school_leads").update({ status }).eq("id", id);
    setBusyId(null);
    if (error) return toast.error(error.message);
    setLeads((rows) => rows.map((r) => (r.id === id ? { ...r, status } : r)));
  };

  const openWhatsApp = (lead: LeadRow) => {
    const text =
      lead.welcome_message ||
      `Olá ${lead.parent_name}! Somos da escola. Sobre ${lead.desired_grade || "a matrícula"}, quando podemos falar?`;
    const url = whatsappLink(lead.parent_phone, text);
    if (!url) return toast.error("Telefone inválido");
    window.open(url, "_blank", "noopener,noreferrer");
    if (lead.status === "novo") void setStatus(lead.id, "contactado");
  };

  const convertToEnrollment = (lead: LeadRow) => {
    navigate("/matriculas", {
      state: {
        fromLead: {
          leadId: lead.id,
          parent_name: lead.parent_name,
          parent_phone: lead.parent_phone,
          parent_email: lead.parent_email,
          student_name: lead.student_name,
          desired_grade: lead.desired_grade,
          desired_shift: lead.desired_shift,
          notes: lead.notes,
        },
      },
    });
    void setStatus(lead.id, "pre_matricula");
    toast.message("Abrindo Matrículas com dados do lead.");
  };

  const validateLeadStep = (from: number) => {
    if (from === 1 && (!draft.parent_name.trim() || !draft.parent_phone.trim())) {
      toast.error("Nome e telefone são obrigatórios.");
      return false;
    }
    return true;
  };

  const createManual = async () => {
    if (!schoolId) return;
    if (!validateLeadStep(1)) return;
    const { error } = await supabase.from("school_leads").insert({
      school_id: schoolId,
      source: "manual",
      parent_name: draft.parent_name.trim(),
      parent_phone: draft.parent_phone.trim(),
      parent_email: draft.parent_email.trim() || null,
      student_name: draft.student_name.trim() || null,
      desired_grade: draft.desired_grade.trim() || null,
      desired_shift: draft.desired_shift || null,
      notes: draft.notes.trim() || null,
      status: "novo",
    });
    if (error) return toast.error(error.message);
    setNewOpen(false);
    setDraft({
      parent_name: "",
      parent_phone: "",
      parent_email: "",
      student_name: "",
      desired_grade: "",
      desired_shift: "Manhã",
      notes: "",
    });
    toast.success("Lead criado.");
    void load();
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Leads & Funil de Matrículas</h1>
          <p className="text-sm text-muted-foreground">
            Captação do website e acompanhamento até à matrícula. Seleccione leads duplicados para mesclar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-full border border-border p-1">
            <button
              type="button"
              className={cn("rounded-full p-2", view === "kanban" && "bg-muted")}
              onClick={() => setView("kanban")}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={cn("rounded-full p-2", view === "list" && "bg-muted")}
              onClick={() => setView("list")}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
          {canWrite && selectedIds.size > 0 && (
            <Button
              variant="outline"
              className="rounded-full"
              disabled={selectedIds.size < 2}
              onClick={openMergeDialog}
            >
              <Merge className="mr-2 h-4 w-4" />
              Mesclar ({selectedIds.size})
            </Button>
          )}
          {selectedIds.size > 0 && (
            <Button variant="ghost" className="rounded-full" onClick={() => setSelectedIds(new Set())}>
              Limpar selecção
            </Button>
          )}
          {canWrite && (
          <Button onClick={() => setNewOpen(true)} className="rounded-full">
            <Plus className="mr-2 h-4 w-4" /> Lead manual
          </Button>
          )}
        </div>
      </div>

      {view === "kanban" ? (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {STAGES.map((stage) => (
            <div
              key={stage.key}
              className="flex w-[280px] shrink-0 flex-col rounded-2xl border border-border bg-muted/30"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData("text/lead-id");
                if (id && canWrite) void setStatus(id, stage.key);
              }}
            >
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <p className="text-sm font-semibold">{stage.label}</p>
                <span className="rounded-full bg-background px-2 text-xs">{byStatus[stage.key].length}</span>
              </div>
              <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto p-2">
                {byStatus[stage.key].map((lead) => (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    busy={busyId === lead.id}
                    selected={selectedIds.has(lead.id)}
                    duplicate={duplicatePhoneKeys.has(normalizePhone(lead.parent_phone))}
                    onToggleSelect={(on) => toggleSelected(lead.id, on)}
                    onWhatsApp={() => openWhatsApp(lead)}
                    onConvert={() => convertToEnrollment(lead)}
                    onStatus={(s) => {
                      if (canWrite) void setStatus(lead.id, s);
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="min-w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="w-10 px-3 py-2" />
                <th className="px-3 py-2">Encarregado</th>
                <th className="px-3 py-2">Telefone</th>
                <th className="px-3 py-2">Classe</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Fonte</th>
                <th className="px-3 py-2">Acções</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const isDup = duplicatePhoneKeys.has(normalizePhone(lead.parent_phone));
                return (
                  <tr
                    key={lead.id}
                    className={cn(
                      "border-t border-border",
                      selectedIds.has(lead.id) && "bg-primary/5",
                      isDup && "bg-amber-500/5",
                    )}
                  >
                    <td className="px-3 py-2">
                      <Checkbox
                        checked={selectedIds.has(lead.id)}
                        onCheckedChange={(v) => toggleSelected(lead.id, v === true)}
                        aria-label={`Seleccionar ${lead.parent_name}`}
                      />
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {lead.parent_name}
                      {isDup && (
                        <span className="ml-2 text-[10px] font-normal uppercase tracking-wide text-amber-700">
                          duplicado?
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{lead.parent_phone}</td>
                    <td className="px-3 py-2">{lead.desired_grade || "—"}</td>
                    <td className="px-3 py-2">
                      <select
                        className="rounded-lg border border-border bg-background px-2 py-1"
                        value={lead.status}
                        disabled={!canWrite}
                        onChange={(e) => void setStatus(lead.id, e.target.value as LeadStatus)}
                      >
                        {STAGES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{lead.source}</td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <button type="button" className="rounded-full border px-2 py-1" onClick={() => openWhatsApp(lead)}>
                          <MessageCircle className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="rounded-full border px-2 py-1"
                          onClick={() => convertToEnrollment(lead)}
                        >
                          <GraduationCap className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {leads.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    Sem leads ainda. Publique o website ou adicione um lead manual.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="flex max-h-[min(90dvh,44rem)] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Novo lead manual</DialogTitle>
          </DialogHeader>
          <DialogStepNav
            current={step}
            onSelect={(target) => goTo(target, validateLeadStep)}
            steps={[
              { label: "Contacto", hint: "Encarregado, telefone e email." },
              { label: "Aluno", hint: "Dados pretendidos e notas." },
            ]}
          />
          <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto sm:grid-cols-2">
            {step === 1 && (
              <>
                <input
                  className={inputCls}
                  placeholder="Nome do encarregado *"
                  value={draft.parent_name}
                  onChange={(e) => setDraft((d) => ({ ...d, parent_name: e.target.value }))}
                />
                <input
                  className={inputCls}
                  placeholder="Telefone *"
                  value={draft.parent_phone}
                  onChange={(e) => setDraft((d) => ({ ...d, parent_phone: e.target.value }))}
                />
                <input
                  className={cn(inputCls, "sm:col-span-2")}
                  placeholder="Email"
                  value={draft.parent_email}
                  onChange={(e) => setDraft((d) => ({ ...d, parent_email: e.target.value }))}
                />
              </>
            )}
            {step === 2 && (
              <>
                <input
                  className={inputCls}
                  placeholder="Nome do aluno"
                  value={draft.student_name}
                  onChange={(e) => setDraft((d) => ({ ...d, student_name: e.target.value }))}
                />
                <input
                  className={inputCls}
                  placeholder="Classe pretendida"
                  value={draft.desired_grade}
                  onChange={(e) => setDraft((d) => ({ ...d, desired_grade: e.target.value }))}
                />
                <select
                  className={cn(inputCls, "sm:col-span-2")}
                  value={draft.desired_shift}
                  onChange={(e) => setDraft((d) => ({ ...d, desired_shift: e.target.value }))}
                >
                  <option>Manhã</option>
                  <option>Tarde</option>
                  <option>Integral</option>
                </select>
                <textarea
                  className={cn(inputCls, "sm:col-span-2")}
                  rows={3}
                  placeholder="Notas"
                  value={draft.notes}
                  onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                />
              </>
            )}
          </div>
          <DialogStepFooter
            step={step}
            stepCount={stepCount}
            onCancel={() => setNewOpen(false)}
            onBack={goBack}
            onContinue={() => (step === stepCount ? void createManual() : goNext(stepCount, validateLeadStep))}
            cancelLabel="Cancelar"
            backLabel="Voltar"
            continueLabel="Continuar"
            submitLabel="Criar"
          />
        </DialogContent>
      </Dialog>

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Mesclar leads</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Escolha o lead que fica. Os outros são fundidos nele (dados em falta, notas e candidaturas) e depois
            removidos.
          </p>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {selectedLeads.map((lead) => (
              <label
                key={lead.id}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-xl border border-border p-3",
                  keepId === lead.id && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="keep-lead"
                  className="mt-1"
                  checked={keepId === lead.id}
                  onChange={() => setKeepId(lead.id)}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{lead.parent_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {lead.parent_phone}
                    {lead.student_name ? ` · ${lead.student_name}` : ""}
                    {lead.desired_grade ? ` · ${lead.desired_grade}` : ""}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {STAGES.find((s) => s.key === lead.status)?.label ?? lead.status} · {lead.source} ·{" "}
                    {new Date(lead.created_at).toLocaleDateString("pt-PT")}
                  </p>
                </div>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMergeOpen(false)} disabled={merging}>
              Cancelar
            </Button>
            <Button onClick={() => void confirmMerge()} disabled={merging || !keepId}>
              {merging ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Merge className="mr-2 h-4 w-4" />}
              Confirmar mesclagem
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LeadCard({
  lead,
  busy,
  selected,
  duplicate,
  onToggleSelect,
  onWhatsApp,
  onConvert,
  onStatus,
}: {
  lead: LeadRow;
  busy: boolean;
  selected: boolean;
  duplicate: boolean;
  onToggleSelect: (on: boolean) => void;
  onWhatsApp: () => void;
  onConvert: () => void;
  onStatus: (s: LeadStatus) => void;
}) {
  return (
    <article
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/lead-id", lead.id)}
      className={cn(
        "cursor-grab rounded-xl border border-border bg-card p-3 shadow-sm active:cursor-grabbing",
        selected && "border-primary ring-1 ring-primary/30",
        duplicate && !selected && "border-amber-500/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Checkbox
            checked={selected}
            onCheckedChange={(v) => onToggleSelect(v === true)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={`Seleccionar ${lead.parent_name}`}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{lead.parent_name}</p>
            <p className="text-xs text-muted-foreground">{lead.parent_phone}</p>
          </div>
        </div>
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      </div>
      {duplicate && (
        <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-amber-700">Possível duplicado</p>
      )}
      {(lead.student_name || lead.desired_grade) && (
        <p className="mt-2 text-xs">
          {lead.student_name}
          {lead.desired_grade ? ` · ${lead.desired_grade}` : ""}
          {lead.desired_shift ? ` · ${lead.desired_shift}` : ""}
        </p>
      )}
      <p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{lead.source}</p>
      <div className="mt-3 flex flex-wrap gap-1">
        <button
          type="button"
          onClick={onWhatsApp}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[11px] font-medium"
        >
          <MessageCircle className="h-3 w-3" /> WhatsApp
        </button>
        <button
          type="button"
          onClick={onConvert}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[11px] font-medium"
        >
          <GraduationCap className="h-3 w-3" /> Pré-matrícula
        </button>
      </div>
      <select
        className="mt-2 w-full rounded-lg border border-border bg-background px-2 py-1 text-[11px]"
        value={lead.status}
        onChange={(e) => onStatus(e.target.value as LeadStatus)}
      >
        {STAGES.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
    </article>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-pastel-blue";
