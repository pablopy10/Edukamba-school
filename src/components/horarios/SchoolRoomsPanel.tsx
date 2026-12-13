import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

type Room = {
  id: string;
  name: string;
  room_type: string;
  capacity: number | null;
  is_active: boolean;
};

const TYPES = [
  { id: "classroom", label: "Sala de aula" },
  { id: "lab", label: "Laboratório" },
  { id: "sports", label: "Desporto" },
  { id: "library", label: "Biblioteca" },
  { id: "other", label: "Outro" },
];

export function SchoolRoomsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [roomType, setRoomType] = useState("classroom");
  const [capacity, setCapacity] = useState("");

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("school_rooms" as never)
      .select("id, name, room_type, capacity, is_active")
      .eq("school_id", schoolId)
      .order("name");
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    setRows((data as unknown as Room[]) ?? []);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!schoolId || !name.trim()) return;
    const { error } = await supabase.from("school_rooms" as never).insert({
      school_id: schoolId,
      name: name.trim(),
      room_type: roomType,
      capacity: capacity ? Number(capacity) : null,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setName("");
    setCapacity("");
    void load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("school_rooms" as never).delete().eq("id", id);
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else void load();
  };

  if (!schoolId) return null;
  if (loading) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-4">
        <Input placeholder="Nome da sala" value={name} onChange={(e) => setName(e.target.value)} />
        <Select value={roomType} onValueChange={setRoomType}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPES.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input placeholder="Capacidade" type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        <Button onClick={() => void add()}>
          <Plus className="mr-2 h-4 w-4" /> Sala
        </Button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between px-3 py-2">
            <span>
              <span className="font-medium">{r.name}</span>
              <span className="text-muted-foreground">
                {" "}
                · {TYPES.find((t) => t.id === r.room_type)?.label ?? r.room_type}
                {r.capacity != null ? ` · ${r.capacity} lugares` : ""}
              </span>
            </span>
            <Button size="icon" variant="ghost" onClick={() => void remove(r.id)}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </li>
        ))}
        {rows.length === 0 && <li className="px-3 py-6 text-center text-muted-foreground">Sem salas registadas.</li>}
      </ul>
    </div>
  );
}
