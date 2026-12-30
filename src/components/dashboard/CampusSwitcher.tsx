import { useCallback, useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUserRole } from "@/hooks/useUserRole";
import { broadcastTenantChanged, TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

type CampusRow = {
  school_id: string;
  school_name: string;
  address: string | null;
  is_hq: boolean;
  is_active_campus: boolean;
};

export function CampusSwitcher({ variant }: { variant: "native" | "desktop" }) {
  const { t } = useTranslation("common");
  const { user } = useAuth();
  const { role } = useUserRole();
  const [campuses, setCampuses] = useState<CampusRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id || role === "SUPER_ADMIN") {
      setCampuses([]);
      setActiveId(null);
      return;
    }
    const { data, error } = await supabase.rpc("list_my_campuses");
    if (error) {
      setCampuses([]);
      return;
    }
    const rows = (data ?? []) as CampusRow[];
    setCampuses(rows);
    setActiveId(rows.find((r) => r.is_active_campus)?.school_id ?? rows[0]?.school_id ?? null);
  }, [user?.id, role]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onTenant = () => {
      void load();
    };
    window.addEventListener(TENANT_CHANGED_EVENT, onTenant);
    return () => window.removeEventListener(TENANT_CHANGED_EVENT, onTenant);
  }, [load]);

  if (campuses.length < 2 || !activeId) return null;

  const onChange = async (schoolId: string) => {
    if (schoolId === activeId || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("set_active_campus", { _school_id: schoolId });
      if (error) throw error;
      setActiveId(schoolId);
      broadcastTenantChanged();
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("topbar.campus_switch_error");
      toast({ title: t("topbar.campus_switch_error"), description: msg, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const triggerCls =
    variant === "native"
      ? "h-12 w-full min-w-0 gap-2 rounded-xl border-border/80 bg-card px-4 text-left text-sm font-semibold text-foreground shadow-soft"
      : "h-11 w-auto max-w-[220px] gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-soft hover:bg-accent";

  return (
    <div className={variant === "native" ? "w-full min-w-0" : "hidden items-center md:flex"} title={t("topbar.campus_title")}>
      {variant === "native" ? (
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("topbar.campus_heading")}
        </p>
      ) : null}
      <Select value={activeId} onValueChange={(v) => void onChange(v)} disabled={busy}>
        <SelectTrigger aria-label={t("topbar.campus_aria")} className={triggerCls}>
          <Building2 className="h-4 w-4 text-pastel-blue-foreground" strokeWidth={1.75} />
          <SelectValue placeholder={t("topbar.campus_placeholder")} />
        </SelectTrigger>
        <SelectContent>
          {campuses.map((c) => (
            <SelectItem key={c.school_id} value={c.school_id}>
              {c.school_name}
              {c.is_hq ? ` · ${t("topbar.campus_hq_suffix")}` : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
