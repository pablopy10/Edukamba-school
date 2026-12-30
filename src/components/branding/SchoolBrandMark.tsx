import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchMySchoolId } from "@/lib/effectiveTenant";
import { resolveFileUrl } from "@/lib/r2/resolveFileUrl";
import { TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";
import { cn } from "@/lib/utils";
import { EdukambaWordmark } from "@/components/branding/EdukambaWordmark";

type SchoolBrandMarkProps = {
  className?: string;
  imgClassName?: string;
  wordmarkClassName?: string;
};

export function SchoolBrandMark({ className, imgClassName, wordmarkClassName }: SchoolBrandMarkProps) {
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const load = useCallback(async () => {
    setImgFailed(false);
    try {
      const schoolId = await fetchMySchoolId();
      if (!schoolId) {
        setLogoSrc(null);
        setSchoolName(null);
        return;
      }
      const { data: school } = await supabase
        .from("schools")
        .select("name, logo_url")
        .eq("id", schoolId)
        .maybeSingle();
      const rawLogo = school?.logo_url?.trim() || "";
      setSchoolName(school?.name ?? null);
      if (!rawLogo) {
        setLogoSrc(null);
        return;
      }
      try {
        setLogoSrc(await resolveFileUrl(rawLogo, "school-logos"));
      } catch {
        setLogoSrc(null);
      }
    } catch {
      setLogoSrc(null);
      setSchoolName(null);
    }
  }, []);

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

  if (logoSrc && !imgFailed) {
    return (
      <img
        src={logoSrc}
        alt={schoolName || ""}
        className={cn("h-12 w-auto max-w-[11rem] object-contain", imgClassName, className)}
        onError={() => setImgFailed(true)}
      />
    );
  }

  return <EdukambaWordmark className={cn(wordmarkClassName, className)} />;
}
