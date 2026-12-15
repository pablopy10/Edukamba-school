import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import {
  Music2,
  Trophy,
  Palette,
  Code2,
  BookOpen,
  Theater,
  CalendarDays,
  Repeat,
} from "lucide-react";

export type ActivityRow = {
  id: string;
  school_id: string | null;
  academic_year_id: string | null;
  name: string;
  category: string;
  responsible: string | null;
  location: string | null;
  start_time: string | null;
  end_time: string | null;
  capacity: number;
  description: string | null;
  is_recurring: boolean;
  weekdays: number[] | null;
  start_date: string | null;
  end_date: string | null;
  single_date: string | null;
  enrollment_fee: number;
  billing_frequency: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schoolId: string | null;
  academicYear: { id: string; start_date: string; end_date: string } | null;
  activity: ActivityRow | null;
  onSaved: () => void;
};

type Step = 1 | 2;

const CATEGORY_ICONS: Record<string, typeof Music2> = {
  musica: Music2,
  desporto: Trophy,
  arte: Palette,
  tecnologia: Code2,
  academico: BookOpen,
  teatro: Theater,
};

const emptyForm = (academicYear: Props["academicYear"]) => {
  const today = new Date().toISOString().slice(0, 10);
  return {
    name: "",
    category: "academico",
    responsible: "",
    location: "",
    start_time: "",
    end_time: "",
    capacity: 20,
    description: "",
    is_recurring: true,
    weekdays: [] as number[],
    single_date: today,
    start_date: academicYear?.start_date ?? today,
    end_date: academicYear?.end_date ?? today,
  };
};

export function ActivityFormDialog({ open, onOpenChange, schoolId, academicYear, activity, onSaved }: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "extracurriculares" });
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState(() => emptyForm(academicYear));

  const categoryOptions = useMemo(
    () =>
      (["musica", "desporto", "arte", "tecnologia", "academico", "teatro"] as const).map((value) => ({
        value,
        label: t(
          value === "musica"
            ? "cat_music"
            : value === "desporto"
              ? "cat_sports"
              : value === "arte"
                ? "cat_art"
                : value === "tecnologia"
                  ? "cat_technology"
                  : value === "teatro"
                    ? "cat_theater"
                    : "cat_academic",
        ),
        Icon: CATEGORY_ICONS[value] ?? BookOpen,
      })),
    [t],
  );

  const weekdayOptions = useMemo(
    () =>
      ([1, 2, 3, 4, 5, 6, 0] as const).map((value) => ({
        value,
        label: t(`activity_form.weekday_short_${value}` as const),
      })),
    [t],
  );

  useEffect(() => {
    if (!open) return;
    setStep(1);
    if (activity) {
      setForm({
        name: activity.name ?? "",
        category: activity.category ?? "academico",
        responsible: activity.responsible ?? "",
        location: activity.location ?? "",
        start_time: activity.start_time?.slice(0, 5) ?? "",
        end_time: activity.end_time?.slice(0, 5) ?? "",
        capacity: activity.capacity ?? 20,
        description: activity.description ?? "",
        is_recurring: activity.is_recurring,
        weekdays: activity.weekdays ?? [],
        single_date: activity.single_date ?? "",
        start_date: activity.start_date ?? "",
        end_date: activity.end_date ?? "",
      });
    } else {
      setForm(emptyForm(academicYear));
    }
  }, [open, activity, academicYear]);

  const toggleWeekday = (d: number) => {
    setForm((f) => ({
      ...f,
      weekdays: f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d].sort((a, b) => a - b),
    }));
  };

  const validateStep = (s: Step): boolean => {
    if (s === 1) {
      if (!form.name.trim()) {
        toast.error(t("activity_form.toast_name_required"));
        return false;
      }
      return true;
    }
    if (s === 2) {
      if (form.is_recurring) {
        if (form.weekdays.length === 0) {
          toast.error(t("activity_form.toast_weekdays_required"));
          return false;
        }
        if (!form.start_date || !form.end_date) {
          toast.error(t("activity_form.toast_period_required"));
          return false;
        }
      } else if (!form.single_date) {
        toast.error(t("activity_form.toast_single_date_required"));
        return false;
      }
      return true;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    setStep(2);
  };

  const goPrev = () => setStep(1);

  const goToStep = (target: Step) => {
    if (target === step) return;
    if (target < step) {
      setStep(target);
      return;
    }
    if (!validateStep(1)) return;
    setStep(2);
  };

  const handleSave = async () => {
    if (!validateStep(1) || !validateStep(2)) return;
    if (!schoolId) {
      toast.error(t("activity_form.toast_school_unknown"));
      return;
    }

    setSaving(true);
    const payload = {
      school_id: schoolId,
      academic_year_id: academicYear?.id ?? null,
      name: form.name.trim(),
      category: form.category,
      responsible: form.responsible.trim() || null,
      location: form.location.trim() || null,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      capacity: form.capacity,
      description: form.description.trim() || null,
      is_recurring: form.is_recurring,
      weekdays: form.is_recurring ? form.weekdays : [],
      start_date: form.is_recurring ? form.start_date : null,
      end_date: form.is_recurring ? form.end_date : null,
      single_date: form.is_recurring ? null : form.single_date,
      // Cobrança apenas via regras de cobrança (aba Regras).
      enrollment_fee: 0,
      billing_frequency: "unica",
    };

    const { error } = activity
      ? await supabase.from("extracurricular_activities").update(payload).eq("id", activity.id)
      : await supabase.from("extracurricular_activities").insert(payload);

    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(activity ? t("activity_form.toast_saved_updated") : t("activity_form.toast_saved_created"));
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setStep(1);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{activity ? t("activity_form.title_edit") : t("activity_form.title_new")}</DialogTitle>
          <DialogDescription>{t("activity_form.dialog_desc")}</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          {([1, 2] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => goToStep(s)}
              className={cn(
                "flex-1 rounded-xl border px-2 py-2 text-center transition-colors",
                step === s
                  ? "border-primary bg-primary/10 text-foreground"
                  : s < step
                    ? "border-border bg-muted/40 text-foreground"
                    : "border-border text-muted-foreground",
              )}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wide">
                {s}. {t(`activity_form.wizard_step_${s}`)}
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t(`activity_form.wizard_step_${step}_hint`)}</p>
        <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          {t("activity_form.billing_via_rules_hint")}
        </p>

        {step === 1 && (
          <div className="grid gap-4 py-1">
            <div className="grid gap-2">
              <Label htmlFor="name">{t("activity_form.label_name")}</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={t("activity_form.placeholder_name")}
                autoFocus
              />
            </div>

            <div className="grid gap-2">
              <Label>{t("activity_form.label_category")}</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {categoryOptions.map((c) => {
                  const active = form.category === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setForm({ ...form, category: c.value })}
                      className={cn(
                        "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                        active
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-accent",
                      )}
                    >
                      <c.Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="capacity">{t("activity_form.label_capacity")}</Label>
                <Input
                  id="capacity"
                  type="number"
                  min={1}
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: parseInt(e.target.value, 10) || 0 })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="responsible">{t("activity_form.label_responsible")}</Label>
                <Input
                  id="responsible"
                  value={form.responsible}
                  onChange={(e) => setForm({ ...form, responsible: e.target.value })}
                  placeholder={t("activity_form.placeholder_responsible")}
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="location">{t("activity_form.label_location")}</Label>
              <Input
                id="location"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder={t("activity_form.placeholder_location")}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="description">{t("activity_form.label_description")}</Label>
              <Textarea
                id="description"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={t("activity_form.placeholder_description")}
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4 py-1">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, is_recurring: true })}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                  form.is_recurring
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:bg-accent/50",
                )}
              >
                <Repeat className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-semibold text-foreground">{t("activity_form.recurring_title")}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("activity_form.recurring_hint_on")}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, is_recurring: false })}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                  !form.is_recurring
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:bg-accent/50",
                )}
              >
                <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-semibold text-foreground">{t("activity_form.one_off_title")}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("activity_form.recurring_hint_off")}</p>
                </div>
              </button>
            </div>

            {form.is_recurring ? (
              <>
                <div className="grid gap-2">
                  <Label>{t("activity_form.label_weekdays")}</Label>
                  <div className="flex flex-wrap gap-2">
                    {weekdayOptions.map((d) => {
                      const active = form.weekdays.includes(d.value);
                      return (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() => toggleWeekday(d.value)}
                          className={cn(
                            "h-9 min-w-12 rounded-full border px-3 text-xs font-semibold transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-muted-foreground hover:bg-accent",
                          )}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="start_date">{t("activity_form.label_start_date")}</Label>
                    <Input
                      id="start_date"
                      type="date"
                      value={form.start_date}
                      onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="end_date">{t("activity_form.label_end_date")}</Label>
                    <Input
                      id="end_date"
                      type="date"
                      value={form.end_date}
                      onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="grid gap-2">
                <Label htmlFor="single_date">{t("activity_form.label_single_date")}</Label>
                <Input
                  id="single_date"
                  type="date"
                  value={form.single_date}
                  onChange={(e) => setForm({ ...form, single_date: e.target.value })}
                />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="start">{t("activity_form.label_start_time")}</Label>
                <Input
                  id="start"
                  type="time"
                  value={form.start_time}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="end">{t("activity_form.label_end_time")}</Label>
                <Input
                  id="end"
                  type="time"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                />
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => (step === 1 ? onOpenChange(false) : goPrev())}
            disabled={saving}
          >
            {step === 1 ? t("activity_form.cancel") : t("activity_form.back")}
          </Button>
          {step === 1 ? (
            <Button type="button" onClick={goNext}>
              {t("activity_form.continue")}
            </Button>
          ) : (
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? t("activity_form.saving") : t("activity_form.save")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
