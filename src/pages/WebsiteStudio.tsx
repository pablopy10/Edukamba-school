import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  Monitor,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { WebsiteRenderer } from "@/components/website-templates/WebsiteRenderer";
import { buildDemoPayload, buildDemoWebsite } from "@/components/website-templates/demoContent";
import {
  TEMPLATE_OPTIONS,
  asArray,
  asObject,
  type SchoolWebsiteContent,
  type SchoolWebsitePayload,
  type WebsiteContactInfo,
  type WebsiteGalleryItem,
  type WebsiteTemplateId,
} from "@/components/website-templates/types";
import { cn } from "@/lib/utils";
import { uploadFileToR2 } from "@/lib/r2/uploadFileToR2";
import {
  ROOT_DOMAIN,
  buildDnsInstructions,
  freeSubdomainUrl,
  sanitizeDomain,
} from "@/lib/websiteDomains";

const GALLERY_CATEGORIES = ["Salas", "Laboratórios", "Desporto", "Biblioteca", "Exterior", "Outros"] as const;

type TabId = "identidade" | "hero" | "prova" | "galeria" | "contactos" | "dominio";

const TABS: { id: TabId; label: string }[] = [
  { id: "identidade", label: "Identidade & Template" },
  { id: "hero", label: "Hero & Sobre" },
  { id: "prova", label: "Números & Depoimentos" },
  { id: "galeria", label: "Galeria" },
  { id: "contactos", label: "Contactos & WhatsApp" },
  { id: "dominio", label: "Domínio & Publicação" },
];

function slugify(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export default function WebsiteStudio() {
  const { user } = useAuth();
  const { canWrite } = useModuleAccess("website");
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState("Escola");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<TabId>("identidade");
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [rowId, setRowId] = useState<string | null>(null);
  const [content, setContent] = useState<SchoolWebsiteContent>(() => buildDemoWebsite());
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [domainDraft, setDomainDraft] = useState("");
  const [domainBusy, setDomainBusy] = useState(false);
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", user.id)
      .maybeSingle();
    const sid = effectiveSchoolIdFromProfile(profile);
    if (!sid) {
      setLoading(false);
      return;
    }
    setSchoolId(sid);
    const [schoolRes, webRes] = await Promise.all([
      supabase.from("schools").select("name, logo_url, primary_color, secondary_color").eq("id", sid).maybeSingle(),
      supabase.from("school_websites").select("*").eq("school_id", sid).maybeSingle(),
    ]);
    if (schoolRes.data) {
      setSchoolName(schoolRes.data.name);
      setLogoUrl(schoolRes.data.logo_url);
    }
    if (webRes.data) {
      setRowId(webRes.data.id);
      const loaded = {
        ...(webRes.data as unknown as SchoolWebsiteContent),
        template_id: (webRes.data.template_id as WebsiteTemplateId) || "modern-academy",
      };
      setContent(loaded);
      setSavedSlug(slugify(loaded.slug || ""));
      setDomainDraft(loaded.custom_domain || "");
    } else {
      const demo = buildDemoWebsite(schoolRes.data?.name || "Escola");
      demo.slug = slugify(schoolRes.data?.name || "escola");
      demo.primary_color = schoolRes.data?.primary_color || demo.primary_color;
      demo.secondary_color = schoolRes.data?.secondary_color || demo.secondary_color;
      demo.is_published = false;
      setContent(demo);
      setRowId(null);
      setSavedSlug(null);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const payload: SchoolWebsitePayload = useMemo(
    () => ({
      website: content,
      school: {
        id: schoolId || "local",
        name: schoolName,
        logo_url: logoUrl,
        primary_color: content.primary_color,
        secondary_color: content.secondary_color,
        address: asObject<WebsiteContactInfo>(content.contact_info).address || null,
        nif: null,
      },
      offerings: buildDemoPayload(schoolName).offerings,
      news: buildDemoPayload(schoolName).news,
    }),
    [content, schoolId, schoolName, logoUrl],
  );

  const patch = <K extends keyof SchoolWebsiteContent>(key: K, value: SchoolWebsiteContent[K]) => {
    setContent((c) => ({ ...c, [key]: value }));
  };

  const galleryItems = asArray<WebsiteGalleryItem>(content.gallery);

  const updateGalleryItem = (index: number, patchItem: Partial<WebsiteGalleryItem>) => {
    const next = galleryItems.map((item, i) => (i === index ? { ...item, ...patchItem } : item));
    patch("gallery", next);
  };

  const removeGalleryItem = (index: number) => {
    patch(
      "gallery",
      galleryItems.filter((_, i) => i !== index),
    );
  };

  useEffect(() => {
    const slug = slugify(content.slug || "");
    if (!slug || slug.length < 2) {
      setSlugAvailable(null);
      return;
    }
    // Slug já guardado nesta linha = disponível para esta escola
    if (rowId && savedSlug && slug === savedSlug) {
      setSlugAvailable(true);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        const args: { p_slug: string; p_exclude_id?: string } = { p_slug: slug };
        if (rowId) args.p_exclude_id = rowId;
        const { data, error } = await supabase.rpc("is_school_website_slug_available", args);
        if (cancelled) return;
        if (error) {
          console.warn("is_school_website_slug_available", error.message);
          setSlugAvailable(null);
          return;
        }
        setSlugAvailable(data === true);
      })();
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [content.slug, rowId, savedSlug]);

  const invokeDomain = async (action: "add" | "verify" | "remove", domain?: string) => {
    setDomainBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("school-website-domain", {
        body: { action, domain },
      });
      if (error) throw new Error(error.message);
      const res = data as {
        error?: string;
        custom_domain?: string | null;
        domain_verified?: boolean;
        domain_verification_data?: unknown;
      };
      if (res?.error) throw new Error(res.error);
      setContent((c) => ({
        ...c,
        custom_domain: action === "remove" ? null : (res.custom_domain ?? c.custom_domain),
        domain_verified: action === "remove" ? false : Boolean(res.domain_verified),
        domain_verification_data:
          action === "remove" ? null : (res.domain_verification_data ?? c.domain_verification_data),
        domain_last_checked_at: new Date().toISOString(),
      }));
      if (action === "remove") setDomainDraft("");
      else if (res.custom_domain) setDomainDraft(res.custom_domain);
      toast.success(
        action === "add"
          ? "Domínio ligado. Configure o DNS e verifique."
          : action === "verify"
            ? res.domain_verified
              ? "Domínio activo e SSL OK."
              : "Ainda a aguardar apontamento DNS."
            : "Domínio removido.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro no domínio");
    } finally {
      setDomainBusy(false);
    }
  };

  const uploadGalleryImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setGalleryUploading(true);
    try {
      const added: WebsiteGalleryItem[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) continue;
        const url = await uploadFileToR2(file, { prefix: "school-website" });
        added.push({ url, caption: "", category: "Salas" });
      }
      if (added.length === 0) {
        toast.error("Seleccione imagens válidas.");
        return;
      }
      patch("gallery", [...galleryItems, ...added]);
      toast.success(added.length === 1 ? "Foto adicionada." : `${added.length} fotos adicionadas.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha no upload");
    } finally {
      setGalleryUploading(false);
    }
  };

  const save = async (publish?: boolean) => {
    if (!schoolId) return;
    const slug = slugify(content.slug || schoolName);
    if (!slug) {
      toast.error("Indique um slug válido (ex.: colegio-horizonte).");
      return;
    }
    setSaving(true);
    const body = {
      school_id: schoolId,
      slug,
      is_published: publish ?? content.is_published,
      template_id: content.template_id,
      primary_color: content.primary_color,
      secondary_color: content.secondary_color,
      font_pair: content.font_pair,
      hero_title: content.hero_title,
      hero_subtitle: content.hero_subtitle,
      hero_badge: content.hero_badge,
      hero_media_url: content.hero_media_url,
      hero_cta_text: content.hero_cta_text,
      about_title: content.about_title,
      about_description: content.about_description,
      mission: content.mission,
      vision: content.vision,
      values: content.values as object,
      director_quote: content.director_quote as object,
      stats: content.stats as object,
      gallery: content.gallery as object,
      testimonials: content.testimonials as object,
      faq: content.faq as object,
      contact_info: content.contact_info as object,
      social_links: content.social_links as object,
      seo_meta: content.seo_meta as object,
      auto_whatsapp_reply: content.auto_whatsapp_reply,
      whatsapp_welcome_template: content.whatsapp_welcome_template,
      updated_at: new Date().toISOString(),
    };
    if (rowId) {
      const { error } = await supabase.from("school_websites").update(body).eq("id", rowId);
      setSaving(false);
      if (error) return toast.error(error.message);
    } else {
      const { data, error } = await supabase.from("school_websites").insert(body).select("id").maybeSingle();
      setSaving(false);
      if (error) return toast.error(error.message);
      if (data) setRowId(data.id);
    }
    setContent((c) => ({ ...c, slug, is_published: body.is_published }));
    setSavedSlug(slug);
    setSlugAvailable(true);
    toast.success(body.is_published ? "Site publicado." : "Alterações guardadas.");
  };

  const copyLink = async () => {
    const url = `${window.location.origin}/s/${content.slug}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copiado.");
  };

  const fillDemo = () => {
    const demo = buildDemoWebsite(schoolName);
    demo.slug = content.slug || slugify(schoolName);
    demo.template_id = content.template_id;
    setContent(demo);
    toast.message("Conteúdo de exemplo aplicado. Guarde para persistir.");
  };

  const uploadHero = async (file: File) => {
    try {
      const url = await uploadFileToR2(file, { prefix: "school-website" });
      patch("hero_media_url", url);
      toast.success("Imagem carregada.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha no upload");
    }
  };

  const contact = asObject<WebsiteContactInfo>(content.contact_info);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Estúdio do Website</h1>
          <p className="text-sm text-muted-foreground">
            Configure o site público da escola e publique em{" "}
            <code className="rounded bg-muted px-1">/s/{content.slug || "…"}</code>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={fillDemo}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium"
          >
            <Sparkles className="h-4 w-4" /> Preencher com exemplo
          </button>
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium"
          >
            <Copy className="h-4 w-4" /> Copiar link
          </button>
          <button
            type="button"
            disabled={saving || !canWrite}
            onClick={() => void save(false)}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Guardar
          </button>
          <button
            type="button"
            disabled={saving || !canWrite}
            onClick={() => void save(!content.is_published)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-pastel-blue px-4 text-sm font-semibold text-pastel-blue-foreground"
          >
            <Globe className="h-4 w-4" />
            {content.is_published ? "Despublicar" : "Publicar"}
          </button>
        </div>
      </div>

      {content.is_published && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <Check className="h-4 w-4" /> Site publicado ·{" "}
          <a className="underline" href={`/s/${content.slug}`} target="_blank" rel="noreferrer">
            Abrir
          </a>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
          <div className="mb-4 flex flex-wrap gap-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-medium",
                  tab === t.id ? "bg-pastel-blue text-pastel-blue-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "identidade" && (
            <div className="space-y-4">
              <Field label="Slug (URL)">
                <input
                  className={inputCls}
                  value={content.slug}
                  onChange={(e) => patch("slug", slugify(e.target.value))}
                  placeholder="colegio-horizonte"
                />
              </Field>
              <Field label="Cor primária">
                <input
                  type="color"
                  className="h-10 w-full"
                  value={content.primary_color || "#0F4C81"}
                  onChange={(e) => patch("primary_color", e.target.value)}
                />
              </Field>
              <Field label="Cor secundária">
                <input
                  type="color"
                  className="h-10 w-full"
                  value={content.secondary_color || "#E8B86D"}
                  onChange={(e) => patch("secondary_color", e.target.value)}
                />
              </Field>
              <div>
                <p className="mb-2 text-sm font-medium">Template</p>
                <div className="grid gap-2">
                  {TEMPLATE_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => patch("template_id", t.id)}
                      className={cn(
                        "rounded-xl border p-3 text-left",
                        content.template_id === t.id ? "border-pastel-blue bg-pastel-blue/15" : "border-border",
                      )}
                    >
                      <p className="text-sm font-semibold">{t.label}</p>
                      <p className="text-xs text-muted-foreground">{t.blurb}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "hero" && (
            <div className="space-y-3">
              <Field label="Badge">
                <input className={inputCls} value={content.hero_badge || ""} onChange={(e) => patch("hero_badge", e.target.value)} />
              </Field>
              <Field label="Título">
                <input className={inputCls} value={content.hero_title || ""} onChange={(e) => patch("hero_title", e.target.value)} />
              </Field>
              <Field label="Subtítulo">
                <textarea className={inputCls} rows={3} value={content.hero_subtitle || ""} onChange={(e) => patch("hero_subtitle", e.target.value)} />
              </Field>
              <Field label="Texto CTA">
                <input className={inputCls} value={content.hero_cta_text || ""} onChange={(e) => patch("hero_cta_text", e.target.value)} />
              </Field>
              <Field label="Imagem do hero (URL)">
                <input className={inputCls} value={content.hero_media_url || ""} onChange={(e) => patch("hero_media_url", e.target.value)} />
              </Field>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadHero(f);
                }}
              />
              <Field label="Sobre — título">
                <input className={inputCls} value={content.about_title || ""} onChange={(e) => patch("about_title", e.target.value)} />
              </Field>
              <Field label="Sobre — descrição">
                <textarea className={inputCls} rows={4} value={content.about_description || ""} onChange={(e) => patch("about_description", e.target.value)} />
              </Field>
              <Field label="Missão">
                <textarea className={inputCls} rows={2} value={content.mission || ""} onChange={(e) => patch("mission", e.target.value)} />
              </Field>
              <Field label="Visão">
                <textarea className={inputCls} rows={2} value={content.vision || ""} onChange={(e) => patch("vision", e.target.value)} />
              </Field>
            </div>
          )}

          {tab === "prova" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">Edite JSON de números e depoimentos (array).</p>
              <Field label="Stats (JSON)">
                <textarea
                  className={cn(inputCls, "font-mono text-xs")}
                  rows={8}
                  value={JSON.stringify(content.stats ?? [], null, 2)}
                  onChange={(e) => {
                    try {
                      patch("stats", JSON.parse(e.target.value));
                    } catch {
                      /* ignore while typing */
                    }
                  }}
                />
              </Field>
              <Field label="Depoimentos (JSON)">
                <textarea
                  className={cn(inputCls, "font-mono text-xs")}
                  rows={10}
                  value={JSON.stringify(content.testimonials ?? [], null, 2)}
                  onChange={(e) => {
                    try {
                      patch("testimonials", JSON.parse(e.target.value));
                    } catch {
                      /* ignore */
                    }
                  }}
                />
              </Field>
              <Field label="FAQ (JSON)">
                <textarea
                  className={cn(inputCls, "font-mono text-xs")}
                  rows={8}
                  value={JSON.stringify(content.faq ?? [], null, 2)}
                  onChange={(e) => {
                    try {
                      patch("faq", JSON.parse(e.target.value));
                    } catch {
                      /* ignore */
                    }
                  }}
                />
              </Field>
            </div>
          )}

          {tab === "galeria" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Carregue fotos e indique legenda e categoria. Sem código.
                </p>
                <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-pastel-blue px-4 text-sm font-semibold text-pastel-blue-foreground">
                  {galleryUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ImagePlus className="h-4 w-4" />
                  )}
                  Adicionar fotos
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={galleryUploading || !canWrite}
                    onChange={(e) => {
                      void uploadGalleryImages(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              {galleryItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  Ainda sem fotos. Use “Adicionar fotos” para começar.
                </div>
              ) : (
                <ul className="space-y-3">
                  {galleryItems.map((item, index) => (
                    <li
                      key={`${item.url}-${index}`}
                      className="rounded-xl border border-border bg-background p-3"
                    >
                      <div className="flex gap-3">
                        <img
                          src={item.url}
                          alt={item.caption || ""}
                          className="h-20 w-20 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1 space-y-2">
                          <Field label="Legenda">
                            <input
                              className={inputCls}
                              value={item.caption || ""}
                              placeholder="Ex.: Sala de ciências"
                              onChange={(e) => updateGalleryItem(index, { caption: e.target.value })}
                            />
                          </Field>
                          <Field label="Categoria">
                            <select
                              className={inputCls}
                              value={item.category || "Outros"}
                              onChange={(e) => updateGalleryItem(index, { category: e.target.value })}
                            >
                              {!GALLERY_CATEGORIES.includes(
                                (item.category || "") as (typeof GALLERY_CATEGORIES)[number],
                              ) &&
                                item.category && <option value={item.category}>{item.category}</option>}
                              {GALLERY_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeGalleryItem(index)}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          aria-label="Remover foto"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "contactos" && (
            <div className="space-y-3">
              {(
                [
                  ["phone", "Telefone"],
                  ["whatsapp", "WhatsApp"],
                  ["email", "Email"],
                  ["address", "Morada"],
                  ["working_hours", "Horário"],
                  ["google_maps_embed_url", "Google Maps embed URL"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label}>
                  <input
                    className={inputCls}
                    value={contact[key] || ""}
                    onChange={(e) =>
                      patch("contact_info", {
                        ...contact,
                        [key]: e.target.value,
                      })
                    }
                  />
                </Field>
              ))}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={content.auto_whatsapp_reply}
                  onChange={(e) => patch("auto_whatsapp_reply", e.target.checked)}
                />
                Preparar mensagem de boas-vindas ao receber lead
              </label>
              <Field label="Template WhatsApp">
                <textarea
                  className={inputCls}
                  rows={3}
                  value={content.whatsapp_welcome_template || ""}
                  onChange={(e) => patch("whatsapp_welcome_template", e.target.value)}
                  placeholder="Olá {{parent_name}}! … {{desired_grade}}"
                />
              </Field>
            </div>
          )}

          {tab === "dominio" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-border p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-pastel-blue-foreground" />
                  <p className="text-sm font-semibold">Endereço gratuito Edukamba</p>
                </div>
                <p className="text-xs text-muted-foreground">Sempre activo com o slug do site.</p>
                <Field label="Slug">
                  <input
                    className={inputCls}
                    value={content.slug}
                    onChange={(e) => patch("slug", slugify(e.target.value))}
                    placeholder="colegio-horizonte"
                  />
                </Field>
                {slugAvailable === false && (
                  <p className="text-xs text-destructive">Este slug já está em uso.</p>
                )}
                {slugAvailable === true && (
                  <p className="text-xs text-emerald-700">Slug disponível.</p>
                )}
                <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm font-medium break-all">
                  {freeSubdomainUrl(content.slug || "…")}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-2 rounded-full border border-border px-3 text-xs font-medium"
                    onClick={() => {
                      void navigator.clipboard.writeText(freeSubdomainUrl(content.slug));
                      toast.success("Link copiado.");
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar link
                  </button>
                  <a
                    href={freeSubdomainUrl(content.slug)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 items-center gap-2 rounded-full border border-border px-3 text-xs font-medium"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Abrir site
                  </a>
                  <button
                    type="button"
                    disabled={saving || slugAvailable === false}
                    onClick={() => void save(false)}
                    className="inline-flex h-9 items-center gap-2 rounded-full bg-pastel-blue px-3 text-xs font-semibold text-pastel-blue-foreground disabled:opacity-50"
                  >
                    Guardar slug
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {`Requer DNS wildcard *.${ROOT_DOMAIN} no projecto Vercel.`}
                </p>
              </div>

              <div className="rounded-xl border border-border p-4 space-y-3">
                <p className="text-sm font-semibold">Domínio próprio da escola</p>
                <p className="text-xs text-muted-foreground">
                  Ligue um domínio `.ao`, `.co.ao`, `.com`, etc. SSL gratuito via Vercel.
                </p>
                {content.domain_verified ? (
                  <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                    Domínio activo & certificado SSL activo
                  </span>
                ) : content.custom_domain ? (
                  <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                    Aguardando apontamento DNS
                  </span>
                ) : null}

                <Field label="Domínio">
                  <input
                    className={inputCls}
                    value={domainDraft}
                    onChange={(e) => setDomainDraft(e.target.value)}
                    placeholder="colegiohorizonte.co.ao"
                    disabled={Boolean(content.custom_domain)}
                  />
                </Field>

                <div className="flex flex-wrap gap-2">
                  {!content.custom_domain ? (
                    <button
                      type="button"
                      disabled={domainBusy || !sanitizeDomain(domainDraft || "")}
                      onClick={() => void invokeDomain("add", domainDraft)}
                      className="inline-flex h-9 items-center gap-2 rounded-full bg-pastel-blue px-4 text-xs font-semibold text-pastel-blue-foreground disabled:opacity-50"
                    >
                      {domainBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Ligar domínio
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void invokeDomain("verify")}
                        className="inline-flex h-9 items-center gap-2 rounded-full border border-border px-4 text-xs font-medium disabled:opacity-50"
                      >
                        {domainBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        Verificar ligação DNS
                      </button>
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void invokeDomain("remove")}
                        className="inline-flex h-9 items-center gap-2 rounded-full border border-destructive/30 px-4 text-xs font-medium text-destructive disabled:opacity-50"
                      >
                        Remover domínio
                      </button>
                    </>
                  )}
                </div>

                {content.custom_domain && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">Instruções DNS</p>
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-muted/50">
                          <tr>
                            <th className="px-2 py-1.5">Tipo</th>
                            <th className="px-2 py-1.5">Nome</th>
                            <th className="px-2 py-1.5">Valor</th>
                            <th className="px-2 py-1.5" />
                          </tr>
                        </thead>
                        <tbody>
                          {buildDnsInstructions(
                            content.custom_domain,
                            asObject<{ txt?: { name?: string; value?: string } }>(
                              content.domain_verification_data,
                            ),
                          ).map((row, i) => (
                            <tr key={`${row.type}-${row.name}-${i}`} className="border-t border-border">
                              <td className="px-2 py-1.5 font-semibold">{row.type}</td>
                              <td className="px-2 py-1.5 font-mono">{row.name}</td>
                              <td className="px-2 py-1.5 font-mono break-all">{row.value}</td>
                              <td className="px-2 py-1.5">
                                <button
                                  type="button"
                                  className="rounded-full border px-2 py-0.5"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(row.value);
                                    toast.success("Valor copiado.");
                                  }}
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {content.domain_last_checked_at && (
                      <p className="text-[11px] text-muted-foreground">
                        Última verificação: {new Date(content.domain_last_checked_at).toLocaleString("pt-PT")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-muted/30 p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Eye className="h-4 w-4" /> Pré-visualização
            </div>
            <div className="flex gap-1 rounded-full border border-border bg-card p-1">
              <button
                type="button"
                className={cn("rounded-full p-2", previewMode === "desktop" && "bg-muted")}
                onClick={() => setPreviewMode("desktop")}
              >
                <Monitor className="h-4 w-4" />
              </button>
              <button
                type="button"
                className={cn("rounded-full p-2", previewMode === "mobile" && "bg-muted")}
                onClick={() => setPreviewMode("mobile")}
              >
                <Smartphone className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div
            className={cn(
              "mx-auto overflow-hidden rounded-xl border border-border bg-background shadow-lg",
              previewMode === "mobile" ? "w-full max-w-[390px]" : "w-full",
            )}
          >
            <div className="max-h-[78vh] overflow-y-auto">
              <WebsiteRenderer
                payload={payload}
                preview
                previewDevice={previewMode}
                forceTemplate={content.template_id}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-pastel-blue";
