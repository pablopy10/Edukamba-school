import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Student = { id: string; full_name: string };
type Stop = { id: string; name: string };
type Route = { id: string; name: string; monthly_fee?: number };

export type TransportEnrollment = {
  id: string;
  route_id: string;
  student_id: string;
  pickup_stop_id: string | null;
  dropoff_stop_id: string | null;
  direction: string;
  start_date: string;
  end_date: string | null;
  monthly_fee_override: number | null;
  status: string;
  notes: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schoolId: string;
  routes: Route[];
  initial?: TransportEnrollment | null;
  /** Pré-selecção da rota ao criar nova inscrição (ex.: vista da rota). */
  defaultRouteId?: string | null;
  onSaved: () => void;
  isParent?: boolean;
  childIds?: string[];
};

export const TransportEnrollmentDialog = ({
  open,
  onOpenChange,
  schoolId,
  routes,
  initial,
  defaultRouteId,
  onSaved,
  isParent,
  childIds,
}: Props) => {
  const { t } = useTranslation("pages", { keyPrefix: "transportes.enrollment_form" });
  const { t: tt } = useTranslation("pages", { keyPrefix: "transportes" });
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [students, setStudents] = useState<Student[]>([]);
  const [stops, setStops] = useState<Stop[]>([]);

  const [form, setForm] = useState({
    route_id: defaultRouteId ?? "",
    student_id: "",
    pickup_stop_id: "",
    dropoff_stop_id: "",
    direction: "BOTH",
    start_date: new Date().toISOString().slice(0, 10),
    end_date: "",
    status: "ACTIVE",
    notes: "",
  });

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setForm({
      route_id: initial?.route_id ?? defaultRouteId ?? "",
      student_id: initial?.student_id ?? "",
      pickup_stop_id: initial?.pickup_stop_id ?? "",
      dropoff_stop_id: initial?.dropoff_stop_id ?? "",
      direction: initial?.direction ?? "BOTH",
      start_date: initial?.start_date ?? new Date().toISOString().slice(0, 10),
      end_date: initial?.end_date ?? "",
      status: initial?.status ?? "ACTIVE",
      notes: initial?.notes ?? "",
    });
  }, [open, initial, defaultRouteId, isParent]);

  useEffect(() => {
    if (!open) return;
    let query = supabase
      .from("students")
      .select("id, full_name")
      .eq("school_id", schoolId)
      .order("full_name");

    if (isParent) {
      if (!childIds || childIds.length === 0) {
        setStudents([]);
        return;
      }
      query = query.in("id", childIds);
    }

    void query.then(({ data }) => setStudents((data as Student[]) ?? []));
  }, [open, schoolId, isParent, childIds]);

  useEffect(() => {
    if (!form.route_id) {
      setStops([]);
      return;
    }
    void supabase
      .from("transport_stops")
      .select("id, name, position")
      .eq("route_id", form.route_id)
      .order("position")
      .then(({ data }) =>
        setStops(((data as { id: string; name: string }[] | null) ?? []).map((s) => ({ id: s.id, name: s.name }))),
      );
  }, [form.route_id]);

  const needsPickup = form.direction === "PICKUP" || form.direction === "BOTH";
  const needsDropoff = form.direction === "DROPOFF" || form.direction === "BOTH";

  const validateStep = (s: 1 | 2 | 3): boolean => {
    if (s === 1) {
      if (!form.route_id || !form.student_id) {
        toast.error(t("select_route_student"));
        return false;
      }
      return true;
    }
    if (s === 2) {
      if (needsPickup && !form.pickup_stop_id) {
        toast.error(t("toast_pick_pickup"));
        return false;
      }
      if (needsDropoff && !form.dropoff_stop_id) {
        toast.error(t("toast_pick_dropoff"));
        return false;
      }
      return true;
    }
    if (!form.start_date) {
      toast.error(t("toast_pick_start"));
      return false;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
  };

  const submit = async () => {
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) return;

    setSaving(true);
    const payload = {
      school_id: schoolId,
      route_id: form.route_id,
      student_id: form.student_id,
      pickup_stop_id: needsPickup ? form.pickup_stop_id || null : null,
      dropoff_stop_id: needsDropoff ? form.dropoff_stop_id || null : null,
      direction: form.direction,
      start_date: form.start_date,
      end_date: form.end_date || null,
      monthly_fee_override: null,
      status: form.status,
      notes: form.notes.trim() || null,
    };

    if (initial) {
      const { error } = await supabase.from("transport_enrollments").update(payload).eq("id", initial.id);
      if (error) {
        setSaving(false);
        toast.error(t("error_prefix", { message: error.message }));
        return;
      }
    } else {
      const { error } = await supabase.from("transport_enrollments").insert(payload);
      if (error) {
        setSaving(false);
        toast.error(t("error_prefix", { message: error.message }));
        return;
      }
    }

    toast.success(initial ? t("updated") : t("created"));
    setSaving(false);
    onSaved();
    onOpenChange(false);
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
          <DialogTitle>{initial ? t("edit_title") : t("new_title")}</DialogTitle>
          <DialogDescription>{t("dialog_desc")}</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          {([1, 2, 3] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                if (s < step) setStep(s);
                else if (s > step) {
                  for (let i = step; i < s; i++) {
                    if (!validateStep(i as 1 | 2 | 3)) return;
                  }
                  setStep(s);
                }
              }}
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
                {s}. {t(`wizard_step_${s}`)}
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t(`wizard_step_${step}_hint`)}</p>

        <div className="grid gap-3 py-1">
          {step === 1 ? (
            <>
              <div className="grid gap-2">
                <Label>{t("student")}</Label>
                <Select value={form.student_id} onValueChange={(v) => setForm((f) => ({ ...f, student_id: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("choose_student")} />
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
              <div className="grid gap-2">
                <Label>{t("route")}</Label>
                <Select
                  value={form.route_id}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, route_id: v, pickup_stop_id: "", dropoff_stop_id: "" }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("choose_route")} />
                  </SelectTrigger>
                  <SelectContent>
                    {routes.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground">{t("fee_via_rules_hint")}</p>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["BOTH", "direction_both", "direction_hint_both"],
                    ["PICKUP", "direction_pickup", "direction_hint_pickup"],
                    ["DROPOFF", "direction_dropoff", "direction_hint_dropoff"],
                  ] as const
                ).map(([value, titleKey, hintKey]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, direction: value }))}
                    className={cn(
                      "rounded-xl border px-3 py-3 text-left transition-colors",
                      form.direction === value
                        ? "border-primary bg-primary/10 shadow-sm"
                        : "border-border bg-background hover:bg-muted/50",
                    )}
                  >
                    <span className="block text-sm font-semibold">{t(titleKey)}</span>
                    <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{t(hintKey)}</span>
                  </button>
                ))}
              </div>

              {needsPickup ? (
                <div className="grid gap-2">
                  <Label>{t("pickup_stop")}</Label>
                  {stops.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                      {t("no_stops_for_route")}
                    </p>
                  ) : (
                    <Select
                      value={form.pickup_stop_id || "__"}
                      onValueChange={(v) => setForm((f) => ({ ...f, pickup_stop_id: v === "__" ? "" : v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("choose_stop")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__">—</SelectItem>
                        {stops.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ) : null}

              {needsDropoff ? (
                <div className="grid gap-2">
                  <Label>{t("dropoff_stop")}</Label>
                  {stops.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                      {t("no_stops_for_route")}
                    </p>
                  ) : (
                    <Select
                      value={form.dropoff_stop_id || "__"}
                      onValueChange={(v) => setForm((f) => ({ ...f, dropoff_stop_id: v === "__" ? "" : v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("choose_stop")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__">—</SelectItem>
                        {stops.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ) : null}
            </>
          ) : null}

          {step === 3 ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>{t("start")}</Label>
                  <Input
                    type="date"
                    value={form.start_date}
                    onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t("end_optional")}</Label>
                  <Input
                    type="date"
                    value={form.end_date}
                    onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))}
                  />
                </div>
              </div>

              {initial && !isParent ? (
                <div className="grid gap-2">
                  <Label>{t("status")}</Label>
                  <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ACTIVE">{tt("enrollment_status.ACTIVE")}</SelectItem>
                      <SelectItem value="INACTIVE">{tt("enrollment_status.INACTIVE")}</SelectItem>
                      <SelectItem value="CANCELLED">{tt("enrollment_status.CANCELLED")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <div className="grid gap-2">
                <Label>{t("notes")}</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  rows={2}
                  placeholder={t("notes_placeholder")}
                />
              </div>
              <p className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                {t("charges_via_rules_only")}
              </p>
            </>
          ) : null}
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <div className="flex flex-wrap justify-end gap-2">
            {step > 1 ? (
              <Button type="button" variant="outline" onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}>
                {t("wizard_back")}
              </Button>
            ) : null}
            {step < 3 ? (
              <Button type="button" onClick={goNext}>
                {t("wizard_next")}
              </Button>
            ) : (
              <Button type="button" onClick={() => void submit()} disabled={saving}>
                {saving ? t("saving") : initial ? t("wizard_save_edit") : t("wizard_save")}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
