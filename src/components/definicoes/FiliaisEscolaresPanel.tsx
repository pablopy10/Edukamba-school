import { useCallback, useEffect, useState } from "react";
import { Building2, Loader2, MapPin, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { fetchMySchoolId } from "@/lib/effectiveTenant";
import { broadcastTenantChanged } from "@/lib/tenantBroadcast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";

type FilialRow = {
  school_id: string;
  school_name: string;
  address: string | null;
  is_hq: boolean;
  is_active_campus: boolean;
  group_name: string | null;
};

export function FiliaisEscolaresPanel() {
  const { t } = useTranslation("pages", { keyPrefix: "definicoes.filiais" });
  const [rows, setRows] = useState<FilialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<FilialRow | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const currentYear = new Date().getFullYear();
  const [yearLabel, setYearLabel] = useState(`${currentYear}/${currentYear + 1}`);
  const [yearStart, setYearStart] = useState(`${currentYear}-09-01`);
  const [yearEnd, setYearEnd] = useState(`${currentYear + 1}-07-31`);
  const [canCreate, setCanCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, groupAdmin] = await Promise.all([
      supabase.rpc("list_my_campuses"),
      supabase.rpc("auth_is_group_admin"),
    ]);
    if (groupAdmin.error) {
      setCanCreate(true);
    } else {
      setCanCreate(groupAdmin.data === true);
    }
    if (error) {
      const sid = await fetchMySchoolId();
      if (sid) {
        const { data: school } = await supabase.from("schools").select("id, name, address").eq("id", sid).maybeSingle();
        if (school?.id) {
          setRows([
            {
              school_id: school.id,
              school_name: school.name,
              address: school.address,
              is_hq: true,
              is_active_campus: true,
              group_name: null,
            },
          ]);
          setLoading(false);
          return;
        }
      }
      toast({ title: t("load_error"), description: error.message, variant: "destructive" });
      setRows([]);
    } else {
      setRows((data ?? []) as FilialRow[]);
    }
    setLoading(false);
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const enterFilial = async (schoolId: string) => {
    const { error } = await supabase.rpc("set_active_campus", { _school_id: schoolId });
    if (error) {
      toast({ title: t("switch_error"), description: error.message, variant: "destructive" });
      return;
    }
    broadcastTenantChanged();
    toast({ title: t("switch_ok") });
    void load();
  };

  const createFilial = async () => {
    if (!name.trim()) {
      toast({ title: t("name_required"), variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("create_campus_school", {
      _name: name.trim(),
      _address: address.trim(),
      _year_label: yearLabel.trim(),
      _year_start: yearStart,
      _year_end: yearEnd,
    });
    setSaving(false);
    if (error) {
      const detail = /schools_nif_key|school_groups_nif_key/i.test(error.message)
        ? t("create_nif_conflict")
        : error.message;
      toast({ title: t("create_error"), description: detail, variant: "destructive" });
      return;
    }
    setName("");
    setAddress("");
    toast({ title: t("create_ok") });
    if (typeof data === "string") {
      await enterFilial(data);
    } else {
      void load();
    }
  };

  const removeFilial = async () => {
    if (!removeTarget || removeTarget.is_hq) return;
    setRemoving(true);
    const { error } = await supabase.rpc("close_filial_school", { _school_id: removeTarget.school_id });
    setRemoving(false);
    if (error) {
      toast({ title: t("remove_error"), description: error.message, variant: "destructive" });
      return;
    }
    setRemoveTarget(null);
    toast({ title: t("remove_ok") });
    broadcastTenantChanged();
    void load();
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl bg-card p-6 shadow-card">
        <h2 className="text-lg font-bold text-foreground">{t("list_title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("list_desc")}</p>
        <ul className="mt-5 flex flex-col gap-3">
          {rows.map((row) => (
            <li
              key={row.school_id}
              className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-semibold text-foreground">
                  <Building2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {row.school_name}
                  {row.is_hq ? (
                    <span className="rounded-full bg-pastel-blue/40 px-2 py-0.5 text-[11px] font-semibold text-pastel-blue-foreground">
                      {t("hq_badge")}
                    </span>
                  ) : null}
                  {row.is_active_campus ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                      {t("active_badge")}
                    </span>
                  ) : null}
                </p>
                {row.address ? (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {row.address}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {!row.is_active_campus ? (
                  <Button type="button" variant="outline" className="rounded-full" onClick={() => void enterFilial(row.school_id)}>
                    {t("enter")}
                  </Button>
                ) : null}
                {canCreate && !row.is_hq ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full text-destructive hover:text-destructive"
                    onClick={() => setRemoveTarget(row)}
                  >
                    {t("remove_btn")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>

      {canCreate ? (
        <div className="rounded-2xl bg-card p-6 shadow-card">
          <h2 className="text-lg font-bold text-foreground">{t("create_title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("create_desc")}</p>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>{t("field_name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>{t("field_address")}</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>{t("field_year")}</Label>
              <Input value={yearLabel} onChange={(e) => setYearLabel(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label>{t("field_year_start")}</Label>
                <Input type="date" value={yearStart} onChange={(e) => setYearStart(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>{t("field_year_end")}</Label>
                <Input type="date" value={yearEnd} onChange={(e) => setYearEnd(e.target.value)} />
              </div>
            </div>
          </div>
          <div className="mt-6 flex justify-end">
            <Button type="button" className="rounded-full" disabled={saving} onClick={() => void createFilial()}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              {t("create_btn")}
            </Button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={!!removeTarget} onOpenChange={(open) => !open && !removing && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("remove_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("remove_desc", { name: removeTarget?.school_name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>{t("remove_cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void removeFilial();
              }}
            >
              {removing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t("remove_confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
