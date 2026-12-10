import { useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

type Props = {
  slug: string;
  mode: "info" | "visit";
  className?: string;
};

export function LeadCaptureForm({ slug, mode, className }: Props) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    parent_name: "",
    parent_phone: "",
    parent_email: "",
    student_name: "",
    desired_grade: "",
    desired_shift: "Manhã",
    preferred_visit_date: "",
    notes: "",
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("submit_school_lead", {
      p_slug: slug,
      p_source: mode === "visit" ? "website_visit_schedule" : "website_form",
      p_parent_name: form.parent_name,
      p_parent_phone: form.parent_phone,
      p_parent_email: form.parent_email || undefined,
      p_student_name: form.student_name || undefined,
      p_desired_grade: form.desired_grade || undefined,
      p_desired_shift: form.desired_shift || undefined,
      p_preferred_visit_date: form.preferred_visit_date
        ? new Date(form.preferred_visit_date).toISOString()
        : undefined,
      p_notes: form.notes || undefined,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setDone(true);
  };

  if (done) {
    return (
      <div className={cn("rounded-2xl border border-white/20 bg-white/10 p-6 text-sm", className)}>
        Pedido enviado. A escola entrará em contacto em breve.
      </div>
    );
  }

  const field =
    "w-full rounded-xl border border-black/10 bg-white/90 px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[var(--site-primary)]";

  return (
    <form onSubmit={(e) => void submit(e)} className={cn("space-y-3", className)}>
      <div className="grid gap-3 @sm:grid-cols-2">
        <input
          required
          className={field}
          placeholder="Nome do encarregado *"
          value={form.parent_name}
          onChange={(e) => setForm((f) => ({ ...f, parent_name: e.target.value }))}
        />
        <input
          required
          className={field}
          placeholder="Telefone / WhatsApp *"
          value={form.parent_phone}
          onChange={(e) => setForm((f) => ({ ...f, parent_phone: e.target.value }))}
        />
        <input
          type="email"
          className={field}
          placeholder="Email"
          value={form.parent_email}
          onChange={(e) => setForm((f) => ({ ...f, parent_email: e.target.value }))}
        />
        <input
          className={field}
          placeholder="Nome do aluno"
          value={form.student_name}
          onChange={(e) => setForm((f) => ({ ...f, student_name: e.target.value }))}
        />
        <input
          className={field}
          placeholder="Classe pretendida"
          value={form.desired_grade}
          onChange={(e) => setForm((f) => ({ ...f, desired_grade: e.target.value }))}
        />
        <select
          className={field}
          value={form.desired_shift}
          onChange={(e) => setForm((f) => ({ ...f, desired_shift: e.target.value }))}
        >
          <option>Manhã</option>
          <option>Tarde</option>
          <option>Integral</option>
        </select>
        {mode === "visit" && (
          <input
            type="datetime-local"
            className={cn(field, "@sm:col-span-2")}
            value={form.preferred_visit_date}
            onChange={(e) => setForm((f) => ({ ...f, preferred_visit_date: e.target.value }))}
          />
        )}
        <textarea
          className={cn(field, "@sm:col-span-2 min-h-[80px]")}
          placeholder={mode === "visit" ? "Notas para a visita" : "Mensagem / pedido de propinas"}
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
        />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--site-primary)] px-5 text-sm font-semibold text-white disabled:opacity-60 @sm:w-auto"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {mode === "visit" ? "Agendar visita" : "Pedir informações"}
      </button>
    </form>
  );
}
