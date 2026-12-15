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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export type RouteRow = {
  id: string;
  name: string;
  description: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  vehicle_plate: string | null;
  vehicle_model: string | null;
  capacity: number;
  shift: string;
  monthly_fee: number;
  is_active: boolean;
  notes: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schoolId: string;
  initial?: RouteRow | null;
  onSaved: () => void;
};

export const RouteFormDialog = ({ open, onOpenChange, schoolId, initial, onSaved }: Props) => {
  const { t } = useTranslation("pages", { keyPrefix: "transportes.route_form" });
  const { t: tt } = useTranslation("pages", { keyPrefix: "transportes" });
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState({
    name: "",
    description: "",
    driver_name: "",
    driver_phone: "",
    vehicle_plate: "",
    vehicle_model: "",
    capacity: 20,
    shift: "BOTH",
    is_active: true,
    notes: "",
  });

  useEffect(() => {
    if (open) {
      setStep(1);
      setForm({
        name: initial?.name ?? "",
        description: initial?.description ?? "",
        driver_name: initial?.driver_name ?? "",
        driver_phone: initial?.driver_phone ?? "",
        vehicle_plate: initial?.vehicle_plate ?? "",
        vehicle_model: initial?.vehicle_model ?? "",
        capacity: initial?.capacity ?? 20,
        shift: initial?.shift ?? "BOTH",
        is_active: initial?.is_active ?? true,
        notes: initial?.notes ?? "",
      });
    }
  }, [open, initial]);

  const goNext = () => {
    if (!form.name.trim()) {
      toast.error(t("name_required"));
      return;
    }
    setStep(2);
  };

  const submit = async () => {
    if (!form.name.trim()) {
      toast.error(t("name_required"));
      return;
    }
    setSaving(true);
    const payload = {
      school_id: schoolId,
      name: form.name.trim(),
      description: form.description.trim() || null,
      driver_name: form.driver_name.trim() || null,
      driver_phone: form.driver_phone.trim() || null,
      vehicle_plate: form.vehicle_plate.trim() || null,
      vehicle_model: form.vehicle_model.trim() || null,
      capacity: Number(form.capacity) || 0,
      shift: form.shift,
      monthly_fee: 0,
      is_active: form.is_active,
      notes: form.notes.trim() || null,
    };
    const { error } = initial
      ? await supabase.from("transport_routes").update(payload).eq("id", initial.id)
      : await supabase.from("transport_routes").insert(payload);
    setSaving(false);
    if (error) {
      toast.error(t("save_error", { message: error.message }));
      return;
    }
    toast.success(initial ? t("updated") : t("created"));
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
          {([1, 2] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                if (s === 1) setStep(1);
                else goNext();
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
                <Label>{t("name")}</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={t("name_placeholder")}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>{t("shift")}</Label>
                  <Select value={form.shift} onValueChange={(v) => setForm({ ...form, shift: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MORNING">{tt("shifts.MORNING")}</SelectItem>
                      <SelectItem value="AFTERNOON">{tt("shifts.AFTERNOON")}</SelectItem>
                      <SelectItem value="BOTH">{tt("shifts.BOTH")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label>{t("capacity")}</Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.capacity}
                    onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2">
                <Switch checked={form.is_active} onCheckedChange={(v) => setForm({ ...form, is_active: v })} />
                <Label className="font-normal">{t("active_route")}</Label>
              </div>
              <p className="text-xs text-muted-foreground">{t("fee_via_rules_hint")}</p>
            </>
          ) : (
            <>
              <div className="grid gap-2">
                <Label>{t("description")}</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={2}
                  placeholder={t("description_placeholder")}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>{t("driver")}</Label>
                  <Input
                    value={form.driver_name}
                    onChange={(e) => setForm({ ...form, driver_name: e.target.value })}
                    placeholder={t("driver_placeholder")}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t("driver_phone")}</Label>
                  <Input
                    value={form.driver_phone}
                    onChange={(e) => setForm({ ...form, driver_phone: e.target.value })}
                    placeholder={t("driver_phone_placeholder")}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t("vehicle_plate")}</Label>
                  <Input
                    value={form.vehicle_plate}
                    onChange={(e) => setForm({ ...form, vehicle_plate: e.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t("vehicle_model")}</Label>
                  <Input
                    value={form.vehicle_model}
                    onChange={(e) => setForm({ ...form, vehicle_model: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label>{t("notes")}</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  rows={2}
                />
              </div>
            </>
          )}
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <div className="flex flex-wrap justify-end gap-2">
            {step === 2 ? (
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                {t("wizard_back")}
              </Button>
            ) : null}
            {step === 1 ? (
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
