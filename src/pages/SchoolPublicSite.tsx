import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { WebsiteRenderer } from "@/components/website-templates/WebsiteRenderer";
import type { SchoolWebsitePayload, SchoolWebsiteContent } from "@/components/website-templates/types";

type Props = {
  /** Quando o site é servido por subdomínio/domínio próprio (sem rota /s/:slug). */
  forcedSlug?: string;
};

export default function SchoolPublicSite({ forcedSlug }: Props) {
  const { slug: paramSlug } = useParams<{ slug: string }>();
  const slug = forcedSlug || paramSlug;
  const [payload, setPayload] = useState<SchoolWebsitePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc("get_public_school_site", { p_slug: slug });
      if (cancelled) return;
      if (error || !data) {
        setMissing(true);
        setPayload(null);
        setLoading(false);
        return;
      }
      const raw = data as unknown as SchoolWebsitePayload;
      const website = raw.website as SchoolWebsiteContent;
      setPayload({
        website: { ...website, slug: website.slug || slug },
        school: raw.school,
        offerings: Array.isArray(raw.offerings) ? raw.offerings : [],
        news: Array.isArray(raw.news) ? raw.news : [],
      });
      setMissing(false);
      setLoading(false);

      const seo = (website.seo_meta || {}) as { title?: string; description?: string };
      if (seo.title) document.title = seo.title;
      else if (raw.school?.name) document.title = raw.school.name;
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!slug || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (missing || !payload) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-2xl font-bold text-slate-900">Site não encontrado</h1>
        <p className="max-w-md text-sm text-slate-500">
          Este endereço não corresponde a um site escolar publicado no Edukamba.
        </p>
      </div>
    );
  }

  return <WebsiteRenderer payload={payload} />;
}
