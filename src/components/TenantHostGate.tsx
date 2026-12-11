import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import SchoolPublicSite from "@/pages/SchoolPublicSite";
import {
  isAppPrimaryHost,
  parseHost,
  slugFromPlatformHost,
} from "@/lib/websiteDomains";

type ResolveRow = {
  slug?: string;
  source?: string;
};

/**
 * edukamba.com, www.edukamba.com e edukamba.ao abrem a aplicação.
 * Um subdomínio *.edukamba.ao ou um domínio próprio verificado abre o site da escola.
 */
export function TenantHostGate({ children }: { children: ReactNode }) {
  const host = parseHost();
  const [slug, setSlug] = useState<string | null>(() => slugFromPlatformHost(host));
  const [loading, setLoading] = useState(() => !isAppPrimaryHost(host) && !slugFromPlatformHost(host));
  const [unknownCustom, setUnknownCustom] = useState(false);

  useEffect(() => {
    if (isAppPrimaryHost(host)) {
      setSlug(null);
      setLoading(false);
      setUnknownCustom(false);
      return;
    }

    const fromSub = slugFromPlatformHost(host);
    if (fromSub) {
      setSlug(fromSub);
      setLoading(false);
      setUnknownCustom(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc("resolve_school_website_by_host", {
        p_host: host,
      });
      if (cancelled) return;
      if (error || !data) {
        setSlug(null);
        setUnknownCustom(true);
        setLoading(false);
        return;
      }
      const row = data as ResolveRow;
      if (row.slug) {
        setSlug(row.slug);
        setUnknownCustom(false);
      } else {
        setSlug(null);
        setUnknownCustom(true);
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [host]);

  if (isAppPrimaryHost(host) && !slug) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (slug) {
    return <SchoolPublicSite forcedSlug={slug} />;
  }

  if (unknownCustom) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-2xl font-bold text-slate-900">Domínio não configurado</h1>
        <p className="max-w-md text-sm text-slate-500">
          Este domínio ainda não está ligado a um site escolar publicado no Edukamba, ou a
          verificação DNS/SSL ainda não foi concluída.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
