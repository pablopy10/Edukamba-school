import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

type Settings = {
  mac_weight: number;
  npp_weight: number;
  npt_weight: number;
  pass_threshold: number;
  round_mode: string;
  round_decimals: number;
  max_unjustified_absences: number;
};

const DEFAULTS: Settings = {
  mac_weight: 40,
  npp_weight: 30,
  npt_weight: 30,
  pass_threshold: 10,
  round_mode: "half_up",
  round_decimals: 1,
  max_unjustified_absences: 20,
};

export function MedGradingSettingsPanel({ schoolId }: { schoolId: string | null }) {
  const [form, setForm] = useState<Settings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data } = await supabase
      .from("med_grading_settings" as never)
      .select(
        "mac_weight, npp_weight, npt_weight, pass_threshold, round_mode, round_decimals, max_unjustified_absences",
      )
      .eq("school_id", schoolId)
      .maybeSingle();
    if (data) setForm({ ...DEFAULTS, ...(data as Settings) });
    else setForm(DEFAULTS);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!schoolId) return;
    setSaving(true);
    const { error } = await supabase.from("med_grading_settings" as never).upsert({
      school_id: schoolId,
      ...form,
      updated_at: new Date().toISOString(),
    } as never);
    setSaving(false);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else toast({ title: "Definições MED guardadas" });
  };

  if (!schoolId) return null;
  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border border-border p-4">
      <div>
        <h3 className="font-semibold">Motor de avaliação MED (MAC · NPP · NPT)</h3>
        <p className="text-sm text-muted-foreground">
          Pesos das componentes, arredondamento e limiar de faltas injustificadas para risco de reprovação.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Peso MAC %</Label>
          <Input
            type="number"
            value={form.mac_weight}
            onChange={(e) => setForm((f) => ({ ...f, mac_weight: Number(e.target.value) }))}
          />
        </div>
        <div className="space-y-1">
          <Label>Peso NPP %</Label>
          <Input
            type="number"
            value={form.npp_weight}
            onChange={(e) => setForm((f) => ({ ...f, npp_weight: Number(e.target.value) }))}
          />
        </div>
        <div className="space-y-1">
          <Label>Peso NPT %</Label>
          <Input
            type="number"
            value={form.npt_weight}
            onChange={(e) => setForm((f) => ({ ...f, npt_weight: Number(e.target.value) }))}
          />
        </div>
        <div className="space-y-1">
          <Label>Nota mínima</Label>
          <Input
            type="number"
            step="0.1"
            value={form.pass_threshold}
            onChange={(e) => setForm((f) => ({ ...f, pass_threshold: Number(e.target.value) }))}
          />
        </div>
        <div className="space-y-1">
          <Label>Arredondamento</Label>
          <Select value={form.round_mode} onValueChange={(v) => setForm((f) => ({ ...f, round_mode: v }))}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="half_up">Meio para cima</SelectItem>
              <SelectItem value="half_even">Bancário</SelectItem>
              <SelectItem value="floor">Para baixo</SelectItem>
              <SelectItem value="ceil">Para cima</SelectItem>
              <SelectItem value="none">Sem arredondar</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Casas decimais</Label>
          <Input
            type="number"
            min={0}
            max={2}
            value={form.round_decimals}
            onChange={(e) => setForm((f) => ({ ...f, round_decimals: Number(e.target.value) }))}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label>Máx. faltas injustificadas (alerta reprovação)</Label>
          <Input
            type="number"
            value={form.max_unjustified_absences}
            onChange={(e) => setForm((f) => ({ ...f, max_unjustified_absences: Number(e.target.value) }))}
          />
        </div>
      </div>
      <Button onClick={() => void save()} disabled={saving}>
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Guardar
      </Button>
    </div>
  );
}
