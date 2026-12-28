import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import {
  billingMonthKeysFromRule,
  chargeRuleDueDateForPeriodIndex,
  countBillingPeriodsFromMonthKeys,
  formatBillingPeriodRange,
  type FeeRecurrence,
} from "@/lib/finance/chargeRuleBillingPeriod";
import { domainChargeRpcName } from "@/lib/finance/chargeRulePeriods";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";

export type RecoverChargeOrigem =
  | "propinas"
  | "matriculas"
  | "extracurriculares"
  | "transporte"
  | "refeicoes"
  | "eventos";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialOrigem?: RecoverChargeOrigem | "all";
  onRecovered?: () => void;
};

type StudentOpt = { id: string; full_name: string };
type RuleOpt = {
  id: string;
  label: string;
  start_month: number;
  end_month: number | null;
  billing_start_date: string | null;
  billing_end_date: string | null;
  recurrence: string;
  due_day: number;
  months_count: number;
  academic_year_id: string | null;
  entity_id?: string | null;
};
type EventOpt = { id: string; title: string };
type YearOpt = { id: string; label: string; start_date: string | null; end_date: string | null };

const ORIGEM_OPTIONS: { value: RecoverChargeOrigem; label: string }[] = [
  { value: "propinas", label: "Propinas" },
  { value: "matriculas", label: "Matrículas" },
  { value: "extracurriculares", label: "Extracurriculares" },
  { value: "transporte", label: "Transporte" },
  { value: "refeicoes", label: "Refeições" },
  { value: "eventos", label: "Eventos" },
];

function normalizeOrigem(raw?: RecoverChargeOrigem | "all"): RecoverChargeOrigem {
  if (raw && raw !== "all") return raw;
  return "propinas";
}

export function RecoverChargeDialog({ open, onOpenChange, initialOrigem, onRecovered }: Props) {
  const { user } = useAuth();
  const { selectedYearId } = useAcademicYear();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const { step, goTo, goNext, goBack } = useDialogSteps(open);
  const stepCount = 2;

  const [origem, setOrigem] = useState<RecoverChargeOrigem>(normalizeOrigem(initialOrigem));
  const [studentId, setStudentId] = useState("");
  const [yearId, setYearId] = useState("");
  const [ruleId, setRuleId] = useState("");
  const [periodIndex, setPeriodIndex] = useState<string>("");
  const [eventId, setEventId] = useState("");
  const [reason, setReason] = useState("");

  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [years, setYears] = useState<YearOpt[]>([]);
  const [rules, setRules] = useState<RuleOpt[]>([]);
  const [events, setEvents] = useState<EventOpt[]>([]);

  useEffect(() => {
    if (!open) return;
    setOrigem(normalizeOrigem(initialOrigem));
    setStudentId("");
    setRuleId("");
    setPeriodIndex("");
    setEventId("");
    setReason("");
    setYearId(selectedYearId ?? "");
  }, [open, initialOrigem, selectedYearId]);

  useEffect(() => {
    if (!open || !user?.id) return;
    let cancelled = false;
    void (async () => {
      const { data: profile } = await supabase
        .from("profiles")
        .select("school_id, support_context_school_id")
        .eq("id", user.id)
        .maybeSingle();
      if (!cancelled) setSchoolId(effectiveSchoolIdFromProfile(profile));
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user?.id]);

  useEffect(() => {
    if (!open || !schoolId) return;
    let cancelled = false;
    void (async () => {
      setLoadingMeta(true);
      const [{ data: st }, { data: yrs }] = await Promise.all([
        supabase
          .from("students")
          .select("id, full_name")
          .eq("school_id", schoolId)
          .order("full_name"),
        supabase
          .from("academic_years")
          .select("id, label, start_date, end_date, is_active")
          .eq("school_id", schoolId)
          .order("start_date", { ascending: false }),
      ]);
      if (cancelled) return;
      setStudents((st ?? []).map((s) => ({ id: s.id, full_name: s.full_name ?? "—" })));
      const yearOpts: YearOpt[] = (yrs ?? []).map((y) => ({
        id: y.id,
        label: y.label || y.id.slice(0, 8),
        start_date: y.start_date,
        end_date: y.end_date,
      }));
      setYears(yearOpts);
      setYearId((prev) => prev || selectedYearId || yearOpts[0]?.id || "");
      setLoadingMeta(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, schoolId, selectedYearId]);

  useEffect(() => {
    if (!open || !schoolId || !yearId) return;
    if (origem === "matriculas") {
      setRules([]);
      setEvents([]);
      return;
    }
    if (origem === "eventos") {
      let cancelled = false;
      void (async () => {
        const { data } = await supabase
          .from("events")
          .select("id, title")
          .eq("school_id", schoolId)
          .order("event_date", { ascending: false })
          .limit(200);
        if (cancelled) return;
        setEvents((data ?? []).map((e) => ({ id: e.id, title: e.title || "Evento" })));
        setRules([]);
        setRuleId("");
        setPeriodIndex("");
      })();
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    void (async () => {
      if (origem === "propinas") {
        const { data } = await supabase
          .from("fee_rules")
          .select("*")
          .eq("school_id", schoolId)
          .or(`academic_year_id.eq.${yearId},academic_year_id.is.null`)
          .order("created_at", { ascending: false });
        if (cancelled) return;
        setRules(
          (data ?? []).map((r) => {
            const row = r as typeof r & {
              billing_start_date?: string | null;
              billing_end_date?: string | null;
            };
            return {
              id: row.id,
              label: row.notes || `Propina ${Number(row.monthly_amount || 0).toLocaleString("pt-AO")} Kz`,
              start_month: row.start_month,
              end_month: row.end_month,
              billing_start_date: row.billing_start_date ?? null,
              billing_end_date: row.billing_end_date ?? null,
              recurrence: row.recurrence,
              due_day: row.due_day,
              months_count: row.months_count,
              academic_year_id: row.academic_year_id,
            };
          }),
        );
      } else {
        const table =
          origem === "extracurriculares"
            ? "activity_charge_rules"
            : origem === "transporte"
              ? "transport_charge_rules"
              : "meal_charge_rules";
        const entityCol =
          origem === "extracurriculares"
            ? "activity_id"
            : origem === "transporte"
              ? "route_id"
              : "meal_program_id";
        const { data } = await supabase
          .from(table as "activity_charge_rules" | "transport_charge_rules" | "meal_charge_rules")
          .select("*")
          .eq("school_id", schoolId)
          .or(`academic_year_id.eq.${yearId},academic_year_id.is.null`)
          .order("created_at", { ascending: false });
        if (cancelled) return;
        setRules(
          (data ?? []).map((r) => {
            const row = r as Record<string, unknown>;
            const amount = Number(row.monthly_amount || 0);
            return {
              id: String(row.id),
              label: (row.notes as string) || `Regra ${amount.toLocaleString("pt-AO")} Kz`,
              start_month: Number(row.start_month) || 1,
              end_month: (row.end_month as number | null) ?? null,
              billing_start_date: (row.billing_start_date as string | null) ?? null,
              billing_end_date: (row.billing_end_date as string | null) ?? null,
              recurrence: String(row.recurrence || "monthly"),
              due_day: Number(row.due_day) || 10,
              months_count: Number(row.months_count) || 1,
              academic_year_id: (row.academic_year_id as string | null) ?? null,
              entity_id: (row[entityCol] as string | null) ?? null,
            };
          }),
        );
      }
      setEvents([]);
      setEventId("");
      setRuleId("");
      setPeriodIndex("");
    })();
    return () => {
      cancelled = true;
    };
  }, [open, schoolId, yearId, origem]);

  const selectedYear = useMemo(() => years.find((y) => y.id === yearId) ?? null, [years, yearId]);
  const selectedRule = useMemo(() => rules.find((r) => r.id === ruleId) ?? null, [rules, ruleId]);

  const periodOptions = useMemo(() => {
    if (!selectedRule) return [] as { value: string; label: string }[];
    const keys = billingMonthKeysFromRule(selectedRule, selectedYear);
    const count = Math.max(
      1,
      Math.min(
        selectedRule.months_count ||
          countBillingPeriodsFromMonthKeys(keys.start, keys.end, (selectedRule.recurrence as FeeRecurrence) || "monthly"),
        36,
      ),
    );
    const monthLabels = [
      "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
      "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
    ];
    const opts: { value: string; label: string }[] = [];
    for (let i = 0; i < count; i++) {
      const due = chargeRuleDueDateForPeriodIndex(selectedRule, selectedYear?.start_date, i);
      const rangeLabel = formatBillingPeriodRange(keys.start, keys.end, monthLabels, "pt-PT");
      opts.push({
        value: String(i),
        label: due
          ? `Período ${i + 1} · venc. ${due.dueIso}${count > 1 ? "" : ` (${rangeLabel})`}`
          : `Período ${i + 1}`,
      });
    }
    return opts;
  }, [selectedRule, selectedYear]);

  const needsRule = origem !== "matriculas" && origem !== "eventos";
  const needsPeriod = needsRule;
  const needsEvent = origem === "eventos";

  const canAdvance =
    Boolean(schoolId && studentId && yearId) &&
    (!needsRule || Boolean(ruleId && periodIndex !== "")) &&
    (!needsEvent || Boolean(eventId));

  const canSubmit = canAdvance && reason.trim().length >= 5;

  const validateStep = (from: number) => {
    if (from === 1 && !canAdvance) {
      toast({ title: "Complete a origem, o aluno e o período", variant: "destructive" });
      return false;
    }
    if (from === 2 && reason.trim().length < 5) {
      toast({ title: "Indique o motivo da recuperação", variant: "destructive" });
      return false;
    }
    return true;
  };

  const submit = async () => {
    if (!schoolId || !canSubmit) return;
    setBusy(true);
    try {
      if (origem === "matriculas") {
        const { data, error } = await supabase.rpc("recover_enrollment_fee", {
          _student_id: studentId,
          _academic_year_id: yearId,
          _reason: reason.trim(),
        });
        if (error) throw error;
        toast({
          title: "Cobrança recuperada",
          description: data ? "Taxa de matrícula criada." : "Operação concluída.",
        });
      } else if (origem === "eventos") {
        const { data, error } = await supabase.rpc("recover_event_fee_for_student", {
          _event_id: eventId,
          _student_id: studentId,
          _reason: reason.trim(),
        });
        if (error) throw error;
        toast({
          title: "Cobrança recuperada",
          description: `${data ?? 0} cobrança(s) de evento criada(s).`,
        });
      } else if (origem === "propinas") {
        const { data, error } = await supabase.rpc("generate_student_fee_for_rule_period", {
          _student_id: studentId,
          _academic_year_id: yearId,
          _fee_rule_id: ruleId,
          _period_index: Number(periodIndex),
        });
        if (error) throw error;
        const created = Number(data ?? 0);
        if (created <= 0) {
          throw new Error("Nenhuma cobrança criada (já existe ou regra não aplicável a este aluno/período).");
        }
        await supabase.rpc("log_charge_recovery", {
          _school_id: schoolId,
          _origin: "propinas",
          _student_id: studentId,
          _academic_year_id: yearId,
          _rule_id: ruleId,
          _period_index: Number(periodIndex),
          _entity_id: null,
          _fee_table: "student_fees",
          _fee_id: null,
          _created_count: created,
          _reason: reason.trim(),
        });
        toast({ title: "Cobrança recuperada", description: "Propina gerada para o período seleccionado." });
      } else {
        const variant =
          origem === "extracurriculares" ? "activity" : origem === "transporte" ? "transport" : "meal";
        const rpc = domainChargeRpcName(variant);
        const { data, error } = await supabase.rpc(rpc, {
          _student_id: studentId,
          _academic_year_id: yearId,
          _charge_rule_id: ruleId,
          _period_index: Number(periodIndex),
        });
        if (error) throw error;
        const created = Number(data ?? 0);
        if (created <= 0) {
          throw new Error(
            "Nenhuma cobrança criada (já existe, sem inscrição activa, ou regra não aplicável).",
          );
        }
        const feeTable =
          variant === "activity" ? "activity_fees" : variant === "transport" ? "transport_fees" : "meal_fees";
        await supabase.rpc("log_charge_recovery", {
          _school_id: schoolId,
          _origin: origem,
          _student_id: studentId,
          _academic_year_id: yearId,
          _rule_id: ruleId,
          _period_index: Number(periodIndex),
          _entity_id: selectedRule?.entity_id ?? null,
          _fee_table: feeTable,
          _fee_id: null,
          _created_count: created,
          _reason: reason.trim(),
        });
        toast({ title: "Cobrança recuperada", description: "Cobrança gerada para o período seleccionado." });
      }
      onOpenChange(false);
      onRecovered?.();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      toast({ title: "Não foi possível recuperar", description: message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90dvh,44rem)] flex-col overflow-hidden sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Recuperar cobrança</DialogTitle>
          <DialogDescription>
            Cria uma cobrança em falta quando a geração automática falhou. Requer motivo para auditoria.
          </DialogDescription>
        </DialogHeader>
        <DialogStepNav
          current={step}
          onSelect={(target) => goTo(target, validateStep)}
          steps={[
            { label: "Cobrança", hint: "Origem, ano letivo, aluno e período." },
            { label: "Motivo", hint: "Justificação para a auditoria." },
          ]}
        />

        <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto py-2 pr-1">
          {step === 1 && (
          <>
          <div className="space-y-1.5">
            <Label>Origem</Label>
            <Select value={origem} onValueChange={(v) => setOrigem(v as RecoverChargeOrigem)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ORIGEM_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Ano letivo</Label>
            <Select value={yearId} onValueChange={setYearId}>
              <SelectTrigger>
                <SelectValue placeholder={loadingMeta ? "A carregar…" : "Seleccionar ano"} />
              </SelectTrigger>
              <SelectContent>
                {years.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {y.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Aluno</Label>
            <Select value={studentId} onValueChange={setStudentId}>
              <SelectTrigger>
                <SelectValue placeholder="Seleccionar aluno" />
              </SelectTrigger>
              <SelectContent>
                {students.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {needsEvent && (
            <div className="space-y-1.5">
              <Label>Evento</Label>
              <Select value={eventId} onValueChange={setEventId}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar evento" />
                </SelectTrigger>
                <SelectContent>
                  {events.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {needsRule && (
            <>
              <div className="space-y-1.5">
                <Label>Regra de cobrança</Label>
                <Select value={ruleId} onValueChange={(v) => { setRuleId(v); setPeriodIndex(""); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar regra" />
                  </SelectTrigger>
                  <SelectContent>
                    {rules.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {needsPeriod && (
                <div className="space-y-1.5">
                  <Label>Período</Label>
                  <Select value={periodIndex} onValueChange={setPeriodIndex} disabled={!ruleId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar período" />
                    </SelectTrigger>
                    <SelectContent>
                      {periodOptions.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </>
          )}

          {origem === "matriculas" && (
            <p className="text-xs text-muted-foreground">
              Usa a matrícula ACTIVE do aluno neste ano e o valor da regra (ou definições da escola).
            </p>
          )}
          </>
          )}

          {step === 2 && (
          <div className="space-y-1.5">
            <Label>Motivo da recuperação *</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Geração automática falhou após activar a matrícula"
              rows={3}
            />
            <p className="text-[11px] text-muted-foreground">Mínimo 5 caracteres. Fica registado na auditoria.</p>
          </div>
          )}
        </div>

        <DialogStepFooter
          step={step}
          stepCount={stepCount}
          loading={busy}
          onCancel={() => onOpenChange(false)}
          onBack={goBack}
          onContinue={() => (step === stepCount ? void submit() : goNext(stepCount, validateStep))}
          cancelLabel="Cancelar"
          backLabel="Voltar"
          continueLabel="Continuar"
          submitLabel="Recuperar"
          savingLabel="A recuperar..."
        />
      </DialogContent>
    </Dialog>
  );
}
