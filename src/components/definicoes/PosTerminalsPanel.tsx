import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Plus, Trash2 } from "lucide-react";

type Terminal = {
  id: string;
  code: string;
  name: string;
  series_code: string;
  is_active: boolean;
};

export function PosTerminalsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<Terminal[]>([]);
  const [loading, setLoading] = useState(false);
  const yearNow = new Date().getFullYear();
  const [form, setForm] = useState({ code: "POS1", name: "Balcão 1", series_code: `FR${yearNow}` });

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data } = await supabase
      .from("pos_terminals")
      .select("id, code, name, series_code, is_active")
      .eq("school_id", schoolId)
      .order("code");
    setRows((data as Terminal[]) || []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!schoolId) return;
    const { error } = await supabase.from("pos_terminals").insert({
      school_id: schoolId,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      series_code: form.series_code.trim().toUpperCase() || `FR${yearNow}`,
      is_active: true,
    } as never);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else {
      toast({ title: "Terminal criado" });
      void load();
    }
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("pos_terminals").delete().eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else void load();
  };

  if (!schoolId) return null;

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <Label>Código</Label>
          <Input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} />
        </div>
        <div>
          <Label>Nome</Label>
          <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </div>
        <div>
          <Label>Série</Label>
          <Input value={form.series_code} onChange={(e) => setForm((f) => ({ ...f, series_code: e.target.value }))} />
        </div>
      </div>
      <Button onClick={() => void add()}><Plus className="mr-1 h-4 w-4" /> Adicionar terminal</Button>
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {rows.length === 0 && <li className="p-3 text-muted-foreground">Sem terminais.</li>}
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between px-3 py-2">
              <span>
                <span className="font-medium">{r.code}</span> — {r.name} · série {r.series_code}
              </span>
              <Button size="icon" variant="ghost" onClick={() => void remove(r.id)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
