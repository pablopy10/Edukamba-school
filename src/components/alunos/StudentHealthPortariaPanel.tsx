import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { uploadFileToR2, R2UploadError } from "@/lib/r2/uploadFileToR2";

type HealthFields = {
  blood_type: string | null;
  allergies: string | null;
  dietary_restrictions: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  residence_address: string | null;
  residence_lat: number | null;
  residence_lng: number | null;
};

type Pickup = {
  id: string;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  document_id: string | null;
  photo_url: string | null;
  is_active: boolean;
  notes: string | null;
};

type Props = {
  studentId: string;
  schoolId: string | null;
  canEdit: boolean;
};

export function StudentHealthPortariaPanel({ studentId, schoolId, canEdit }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [health, setHealth] = useState<HealthFields>({
    blood_type: "",
    allergies: "",
    dietary_restrictions: "",
    emergency_contact_name: "",
    emergency_contact_phone: "",
    residence_address: "",
    residence_lat: null,
    residence_lng: null,
  });
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [newName, setNewName] = useState("");
  const [newRel, setNewRel] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [uploadingPickupId, setUploadingPickupId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: st }, { data: pu }] = await Promise.all([
      supabase
        .from("students")
        .select(
          "blood_type, allergies, dietary_restrictions, emergency_contact_name, emergency_contact_phone, residence_address, residence_lat, residence_lng",
        )
        .eq("id", studentId)
        .maybeSingle(),
      supabase
        .from("student_authorized_pickups" as never)
        .select("id, full_name, relationship, phone, document_id, photo_url, is_active, notes")
        .eq("student_id", studentId)
        .order("created_at", { ascending: true }),
    ]);
    if (st) {
      setHealth({
        blood_type: (st as HealthFields).blood_type ?? "",
        allergies: (st as HealthFields).allergies ?? "",
        dietary_restrictions: (st as HealthFields).dietary_restrictions ?? "",
        emergency_contact_name: (st as HealthFields).emergency_contact_name ?? "",
        emergency_contact_phone: (st as HealthFields).emergency_contact_phone ?? "",
        residence_address: (st as HealthFields).residence_address ?? "",
        residence_lat: (st as HealthFields).residence_lat ?? null,
        residence_lng: (st as HealthFields).residence_lng ?? null,
      });
    }
    setPickups((pu as unknown as Pickup[]) ?? []);
    setLoading(false);
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveHealth = async () => {
    setSaving(true);
    const { error } = await supabase
      .from("students")
      .update({
        blood_type: health.blood_type?.trim() || null,
        allergies: health.allergies?.trim() || null,
        dietary_restrictions: health.dietary_restrictions?.trim() || null,
        emergency_contact_name: health.emergency_contact_name?.trim() || null,
        emergency_contact_phone: health.emergency_contact_phone?.trim() || null,
        residence_address: health.residence_address?.trim() || null,
        residence_lat: health.residence_lat,
        residence_lng: health.residence_lng,
      } as never)
      .eq("id", studentId);
    setSaving(false);
    if (error) {
      toast({ title: "Erro ao guardar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Ficha de saúde actualizada" });
  };

  const addPickup = async () => {
    if (!schoolId || !newName.trim()) {
      toast({ title: "Nome obrigatório", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("student_authorized_pickups" as never).insert({
      student_id: studentId,
      school_id: schoolId,
      full_name: newName.trim(),
      relationship: newRel.trim() || null,
      phone: newPhone.trim() || null,
    } as never);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    setNewName("");
    setNewRel("");
    setNewPhone("");
    toast({ title: "Autorizado adicionado" });
    void load();
  };

  const removePickup = async (id: string) => {
    const { error } = await supabase.from("student_authorized_pickups" as never).delete().eq("id", id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    void load();
  };

  const uploadPhoto = async (pickupId: string, file: File) => {
    setUploadingPickupId(pickupId);
    try {
      const url = await uploadFileToR2(file, { prefix: "pickup-photos" });
      const { error } = await supabase
        .from("student_authorized_pickups" as never)
        .update({ photo_url: url } as never)
        .eq("id", pickupId);
      if (error) throw error;
      toast({ title: "Foto actualizada" });
      void load();
    } catch (e) {
      const msg = e instanceof R2UploadError ? e.message : e instanceof Error ? e.message : "Falha no upload";
      toast({ title: "Erro no upload", description: msg, variant: "destructive" });
    } finally {
      setUploadingPickupId(null);
    }
  };

  const captureGeo = () => {
    if (!navigator.geolocation) {
      toast({ title: "Geolocalização não disponível", variant: "destructive" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHealth((h) => ({
          ...h,
          residence_lat: pos.coords.latitude,
          residence_lng: pos.coords.longitude,
        }));
        toast({ title: "Coordenadas capturadas" });
      },
      () => toast({ title: "Não foi possível obter a localização", variant: "destructive" }),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-8 p-5">
      <div>
        <h3 className="mb-3 text-base font-semibold text-foreground">Saúde</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Grupo sanguíneo</Label>
            <Input
              disabled={!canEdit}
              value={health.blood_type ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, blood_type: e.target.value }))}
              placeholder="ex. O+"
            />
          </div>
          <div className="space-y-2">
            <Label>Contacto de emergência</Label>
            <Input
              disabled={!canEdit}
              value={health.emergency_contact_name ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, emergency_contact_name: e.target.value }))}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Alergias</Label>
            <Textarea
              disabled={!canEdit}
              rows={2}
              value={health.allergies ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, allergies: e.target.value }))}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Restrições alimentares</Label>
            <Textarea
              disabled={!canEdit}
              rows={2}
              value={health.dietary_restrictions ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, dietary_restrictions: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Telefone de emergência</Label>
            <Input
              disabled={!canEdit}
              value={health.emergency_contact_phone ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, emergency_contact_phone: e.target.value }))}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Morada / residência</Label>
            <Input
              disabled={!canEdit}
              value={health.residence_address ?? ""}
              onChange={(e) => setHealth((h) => ({ ...h, residence_address: e.target.value }))}
            />
          </div>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
            <div className="space-y-2">
              <Label>Latitude</Label>
              <Input
                disabled={!canEdit}
                type="number"
                step="any"
                value={health.residence_lat ?? ""}
                onChange={(e) =>
                  setHealth((h) => ({
                    ...h,
                    residence_lat: e.target.value === "" ? null : Number(e.target.value),
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Longitude</Label>
              <Input
                disabled={!canEdit}
                type="number"
                step="any"
                value={health.residence_lng ?? ""}
                onChange={(e) =>
                  setHealth((h) => ({
                    ...h,
                    residence_lng: e.target.value === "" ? null : Number(e.target.value),
                  }))
                }
              />
            </div>
            {canEdit && (
              <Button type="button" variant="outline" onClick={captureGeo}>
                Capturar GPS
              </Button>
            )}
          </div>
        </div>
        {canEdit && (
          <Button className="mt-4" onClick={() => void saveHealth()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Guardar saúde / residência
          </Button>
        )}
      </div>

      <div>
        <h3 className="mb-3 text-base font-semibold text-foreground">Portaria — pessoas autorizadas a levantar</h3>
        {pickups.length === 0 ? (
          <p className="mb-3 text-sm text-muted-foreground">Nenhuma pessoa autorizada registada.</p>
        ) : (
          <ul className="mb-4 space-y-3">
            {pickups.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
                {p.photo_url ? (
                  <img src={p.photo_url} alt="" className="h-14 w-14 rounded-full object-cover" />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">
                    Sem foto
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.full_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[p.relationship, p.phone].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingPickupId === p.id ? "A enviar…" : "Foto"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingPickupId === p.id}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void uploadPhoto(p.id, f);
                        }}
                      />
                    </label>
                    <Button size="icon" variant="ghost" onClick={() => void removePickup(p.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <div className="grid gap-2 sm:grid-cols-4">
            <Input placeholder="Nome completo" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Input placeholder="Parentesco" value={newRel} onChange={(e) => setNewRel(e.target.value)} />
            <Input placeholder="Telefone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            <Button onClick={() => void addPickup()}>
              <Plus className="mr-2 h-4 w-4" /> Adicionar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
