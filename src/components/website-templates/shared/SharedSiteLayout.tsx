import { useMemo, useState } from "react";
import { Check, ChevronDown, MapPin, Menu, MessageCircle, Phone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isAppPrimaryHost, parseHost, portalLoginUrl } from "@/lib/websiteDomains";
import {
  asArray,
  asObject,
  whatsappLink,
  type SchoolWebsitePayload,
  type WebsiteFaq,
  type WebsiteGalleryItem,
  type WebsiteStat,
  type WebsiteTemplateId,
  type WebsiteTestimonial,
  type WebsiteContactInfo,
  type WebsiteDirectorQuote,
  type WebsiteSocialLinks,
} from "../types";
import { LeadCaptureForm } from "./LeadCaptureForm";

type Props = {
  payload: SchoolWebsitePayload;
  preview?: boolean;
  /** When "mobile", show sticky CTA bar inside the studio frame. */
  previewDevice?: "desktop" | "mobile";
};

const themeClass: Record<WebsiteTemplateId, string> = {
  "modern-academy": "site-theme-modern",
  "classic-prestige": "site-theme-classic",
  "kids-vibrant": "site-theme-kids",
  "tech-future": "site-theme-tech",
  "editorial-minimal": "site-theme-editorial",
};

const NAV_LINKS = [
  { href: "#sobre", label: "Sobre" },
  { href: "#oferta", label: "Oferta" },
  { href: "#galeria", label: "Galeria" },
  { href: "#contacto", label: "Contacto" },
] as const;

export function SharedSiteLayout({ payload, preview, previewDevice }: Props) {
  const { website, school, offerings, news } = payload;
  const contact = asObject<WebsiteContactInfo>(website.contact_info);
  const social = asObject<WebsiteSocialLinks>(website.social_links);
  const director = asObject<WebsiteDirectorQuote>(website.director_quote);
  const stats = asArray<WebsiteStat>(website.stats);
  const gallery = asArray<WebsiteGalleryItem>(website.gallery);
  const testimonials = asArray<WebsiteTestimonial>(website.testimonials);
  const faq = asArray<WebsiteFaq>(website.faq);
  const values = asArray<{ label?: string; description?: string }>(website.values);

  const primary = website.primary_color || school.primary_color || "#0F4C81";
  const secondary = website.secondary_color || school.secondary_color || "#E8B86D";
  const templateId = website.template_id || "modern-academy";

  const [leadTab, setLeadTab] = useState<"pre" | "info" | "visit">("pre");
  const [galleryFilter, setGalleryFilter] = useState<string>("Todas");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>();
    gallery.forEach((g) => g.category && set.add(g.category));
    return ["Todas", ...Array.from(set)];
  }, [gallery]);

  const filteredGallery =
    galleryFilter === "Todas" ? gallery : gallery.filter((g) => g.category === galleryFilter);

  const wa = whatsappLink(
    contact.whatsapp || contact.phone,
    `Olá! Gostaria de informações sobre matrículas na ${school.name}.`,
  );

  const isClassic = templateId === "classic-prestige";
  const isKids = templateId === "kids-vibrant";
  const isTech = templateId === "tech-future";
  const isEditorial = templateId === "editorial-minimal";
  const showFixedBar = !preview;
  const ctaLabel = website.hero_cta_text || "Pedir Informações";
  const ctaShort = ctaLabel.length > 14 ? "Informações" : ctaLabel;

  const closeMenu = () => setMenuOpen(false);

  return (
    <div
      className={cn(
        "@container school-public-site min-h-screen w-full text-slate-900 antialiased",
        themeClass[templateId],
        isClassic && "font-serif",
        isTech && "bg-slate-950 text-slate-50",
        isKids && "bg-[#FFF8F1]",
        isEditorial && "bg-white",
        showFixedBar && "pb-[calc(5.5rem+env(safe-area-inset-bottom))] @md:pb-0",
      )}
      data-preview-device={previewDevice}
      style={
        {
          "--site-primary": primary,
          "--site-secondary": secondary,
        } as React.CSSProperties
      }
    >
      <header
        className={cn(
          "sticky top-0 z-40 border-b backdrop-blur-md",
          isTech ? "border-white/10 bg-slate-950/80" : "border-black/5 bg-white/85",
        )}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2.5 @md:gap-4 @md:py-3">
          <a href="#topo" className="flex min-w-0 flex-1 items-center gap-2.5 @md:gap-3" onClick={closeMenu}>
            {school.logo_url ? (
              <img src={school.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover @md:h-10 @md:w-10" />
            ) : (
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white @md:h-10 @md:w-10"
                style={{ background: primary }}
              >
                {school.name.slice(0, 1)}
              </span>
            )}
            <span className={cn("truncate text-sm font-semibold", isClassic && "tracking-wide")}>{school.name}</span>
          </a>

          <nav className="hidden items-center gap-5 text-sm @md:flex">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} className="opacity-80 hover:opacity-100">
                {l.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 @sm:gap-2">
            {!preview && (
              <a
                href={isAppPrimaryHost(parseHost()) ? "/auth?tab=login" : portalLoginUrl()}
                className={cn(
                  "hidden min-h-11 items-center rounded-full border px-3 text-xs font-medium @sm:inline-flex",
                  isTech ? "border-white/20" : "border-black/10",
                )}
              >
                Portal
              </a>
            )}
            <a
              href="#captacao"
              className="inline-flex min-h-11 max-w-[7.5rem] items-center truncate rounded-full px-3 text-xs font-semibold text-white @sm:max-w-none @sm:px-4"
              style={{ background: primary }}
            >
              <span className="@sm:hidden">{ctaShort}</span>
              <span className="hidden @sm:inline">{ctaLabel}</span>
            </a>
            <button
              type="button"
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border @md:hidden",
                isTech ? "border-white/20" : "border-black/10",
              )}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            className={cn(
              "border-t px-4 py-3 @md:hidden",
              isTech ? "border-white/10 bg-slate-950" : "border-black/5 bg-white",
            )}
          >
            <ul className="flex flex-col gap-1">
              {NAV_LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className="flex min-h-11 items-center rounded-xl px-3 text-sm font-medium"
                    onClick={closeMenu}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
              {!preview && (
                <li>
                  <a
                    href={isAppPrimaryHost(parseHost()) ? "/auth?tab=login" : portalLoginUrl()}
                    className="flex min-h-11 items-center rounded-xl px-3 text-sm font-medium"
                    onClick={closeMenu}
                  >
                    Portal do Encarregado
                  </a>
                </li>
              )}
            </ul>
          </nav>
        )}
      </header>

      <section
        id="topo"
        className={cn(
          "relative overflow-hidden",
          "min-h-0 @md:min-h-[70vh]",
          isEditorial && "@md:min-h-[70vh]",
          !isEditorial && "@md:min-h-[78vh]",
          isModernHero(templateId) && "@md:grid @md:grid-cols-[1.2fr_0.8fr] @md:items-center",
        )}
      >
        <div className={cn("absolute inset-0", isEditorial ? "opacity-40" : "opacity-100")}>
          {website.hero_media_url ? (
            <img src={website.hero_media_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full" style={{ background: `linear-gradient(135deg, ${primary}, ${secondary})` }} />
          )}
          <div
            className={cn(
              "absolute inset-0",
              isTech ? "bg-slate-950/70" : "bg-gradient-to-b from-black/75 via-black/55 to-black/40 @md:bg-gradient-to-r @md:from-black/70 @md:via-black/45 @md:to-black/20",
            )}
          />
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-12 text-white @sm:gap-6 @sm:py-16 @md:py-28">
          {website.hero_badge && (
            <span className="inline-flex w-fit rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur @sm:text-xs">
              {website.hero_badge}
            </span>
          )}
          <h1
            className={cn(
              "max-w-3xl font-bold leading-tight",
              isEditorial ? "text-3xl @sm:text-5xl @md:text-7xl" : "text-3xl @sm:text-4xl @md:text-5xl",
              isClassic && "font-serif",
            )}
          >
            {website.hero_title || school.name}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-white/85 @sm:text-base @md:text-lg">
            {website.hero_subtitle || "Educação de excelência para o futuro dos seus filhos."}
          </p>
          <div className="flex w-full flex-col gap-2.5 @sm:w-auto @sm:flex-row @sm:flex-wrap @sm:gap-3">
            <a
              href="#captacao"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold text-slate-900 @sm:w-auto"
              style={{ background: secondary }}
            >
              Agendar Visita
            </a>
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-5 text-sm font-semibold backdrop-blur @sm:w-auto"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
          </div>

          {templateId === "modern-academy" && stats.length > 0 && (
            <div className="mt-2 @md:hidden">
              <div className="rounded-2xl border border-white/20 bg-white/15 p-4 backdrop-blur-xl">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/70">Números</p>
                <div className="grid grid-cols-2 gap-2">
                  {stats.slice(0, 4).map((s) => (
                    <div key={s.label} className="rounded-xl bg-white/10 p-2.5 text-white">
                      <p className="text-lg font-bold">{s.value}</p>
                      <p className="text-[10px] leading-snug text-white/70">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {templateId === "modern-academy" && stats.length > 0 && (
          <div className="relative z-10 mx-auto hidden max-w-6xl px-4 @md:absolute @md:bottom-10 @md:right-8 @md:mx-0 @md:block @md:w-[320px]">
            <div className="rounded-3xl border border-white/20 bg-white/15 p-5 shadow-2xl backdrop-blur-xl">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-white/70">Números</p>
              <div className="grid grid-cols-2 gap-3">
                {stats.slice(0, 4).map((s) => (
                  <div key={s.label} className="rounded-2xl bg-white/10 p-3 text-white">
                    <p className="text-xl font-bold">{s.value}</p>
                    <p className="text-[11px] text-white/70">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {stats.length > 0 && templateId !== "modern-academy" && (
        <section className={cn("border-y", isTech ? "border-white/10 bg-slate-900" : "border-black/5 bg-white")}>
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-3 px-4 py-6 @md:grid-cols-4 @md:gap-4 @md:py-8">
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <p className="text-xl font-bold @md:text-2xl" style={{ color: primary }}>
                  {s.value}
                </p>
                <p className={cn("text-[11px] @md:text-xs", isTech ? "text-white/60" : "text-slate-500")}>{s.label}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section id="sobre" className="mx-auto max-w-6xl px-4 py-10 @md:py-16">
        <div className={cn("grid gap-8 @md:gap-10", isEditorial ? "@md:grid-cols-2" : "@md:grid-cols-[1.1fr_0.9fr]")}>
          <div>
            <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>
              {website.about_title || "Sobre nós"}
            </h2>
            <p className={cn("mt-3 text-sm leading-relaxed @md:mt-4 @md:text-base", isTech ? "text-white/70" : "text-slate-600")}>
              {website.about_description}
            </p>
            <div className="mt-5 grid gap-3 @sm:grid-cols-2 @sm:gap-4 @md:mt-6">
              {website.mission && (
                <div className={cn("rounded-2xl p-4", isKids ? "bg-orange-50" : isTech ? "bg-white/5" : "bg-slate-50")}>
                  <p className="text-xs font-semibold uppercase tracking-wide opacity-60">Missão</p>
                  <p className="mt-2 text-sm">{website.mission}</p>
                </div>
              )}
              {website.vision && (
                <div className={cn("rounded-2xl p-4", isKids ? "bg-sky-50" : isTech ? "bg-white/5" : "bg-slate-50")}>
                  <p className="text-xs font-semibold uppercase tracking-wide opacity-60">Visão</p>
                  <p className="mt-2 text-sm">{website.vision}</p>
                </div>
              )}
            </div>
            {values.length > 0 && (
              <ul className="mt-5 space-y-2 @md:mt-6">
                {values.map((v, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: primary }} />
                    <span>
                      <strong>{v.label}</strong>
                      {v.description ? ` — ${v.description}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {director.quote && (
            <blockquote
              className={cn(
                "rounded-3xl p-5 @md:p-6",
                isClassic && "border border-[var(--site-secondary)]/40 bg-[#0b1c33] text-white",
                isKids && "rounded-[2rem] bg-white shadow-lg",
                isTech && "border border-white/10 bg-gradient-to-br from-slate-900 to-slate-800",
                !isClassic && !isKids && !isTech && "bg-slate-50",
              )}
            >
              <p className={cn("text-base leading-relaxed @md:text-lg", isClassic && "font-serif italic")}>
                “{director.quote}”
              </p>
              <div className="mt-5 flex items-center gap-3 @md:mt-6">
                {director.photo_url && (
                  <img src={director.photo_url} alt="" className="h-12 w-12 rounded-full object-cover" />
                )}
                <div>
                  <p className="text-sm font-semibold">{director.name}</p>
                  <p className="text-xs opacity-70">{director.role}</p>
                </div>
              </div>
            </blockquote>
          )}
        </div>
      </section>

      <section id="oferta" className={cn("py-10 @md:py-16", isTech ? "bg-slate-900" : "bg-slate-50/80")}>
        <div className="mx-auto max-w-6xl px-4">
          <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>Oferta educativa</h2>
          <p className={cn("mt-2 text-sm", isTech ? "text-white/60" : "text-slate-500")}>
            Níveis e cursos da escola
          </p>
          <div
            className={cn(
              "mt-6 grid grid-cols-1 gap-3 @sm:gap-4 @md:mt-8",
              templateId === "modern-academy" ? "@md:grid-cols-3" : "@sm:grid-cols-2 @lg:grid-cols-3",
            )}
          >
            {(offerings.length
              ? offerings
              : [{ id: "x", name: "Em breve", type: null, description: "A oferta será publicada em breve." }]
            ).map((o) => (
              <article
                key={o.id}
                className={cn(
                  "rounded-3xl border p-4 @md:p-5",
                  isTech ? "border-white/10 bg-slate-950" : "border-black/5 bg-white shadow-sm",
                  isKids && "rounded-[1.75rem]",
                )}
              >
                {o.type && (
                  <span className="text-[11px] font-semibold uppercase tracking-wide opacity-50">{o.type}</span>
                )}
                <h3 className="mt-1 text-base font-semibold @md:text-lg">{o.name}</h3>
                {o.description && (
                  <p className={cn("mt-2 text-sm", isTech ? "text-white/60" : "text-slate-500")}>{o.description}</p>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="galeria" className="mx-auto max-w-6xl px-4 py-10 @md:py-16">
        <div className="flex flex-col gap-4 @md:flex-row @md:flex-wrap @md:items-end @md:justify-between">
          <div>
            <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>
              Infraestruturas & Galeria
            </h2>
            <p className={cn("mt-2 text-sm", isTech ? "text-white/60" : "text-slate-500")}>
              Conheça os espaços da escola
            </p>
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 @md:mx-0 @md:flex-wrap @md:overflow-visible @md:px-0 @md:pb-0">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setGalleryFilter(c)}
                className={cn(
                  "shrink-0 rounded-full px-3 py-2 text-xs font-medium",
                  galleryFilter === c ? "text-white" : isTech ? "bg-white/10" : "bg-slate-100",
                )}
                style={galleryFilter === c ? { background: primary } : undefined}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div
          className={cn(
            "mt-6 grid grid-cols-1 gap-3 @md:mt-8",
            isEditorial ? "@md:grid-cols-2" : "@sm:grid-cols-2 @lg:grid-cols-3",
          )}
        >
          {filteredGallery.map((g, i) => (
            <button
              key={`${g.url}-${i}`}
              type="button"
              onClick={() => setLightbox(g.url)}
              className="group relative overflow-hidden rounded-2xl"
            >
              <img
                src={g.url}
                alt={g.caption || ""}
                className={cn(
                  "h-48 w-full object-cover transition duration-500 group-hover:scale-105 @sm:h-56",
                  isEditorial && "@md:h-72",
                )}
              />
              {(g.caption || g.category) && (
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 text-left text-xs text-white">
                  {g.caption || g.category}
                </span>
              )}
            </button>
          ))}
          {filteredGallery.length === 0 && <p className="text-sm opacity-60">Sem fotos nesta categoria.</p>}
        </div>
      </section>

      {news.length > 0 && (
        <section className={cn("py-10 @md:py-16", isTech ? "bg-slate-900" : "bg-white")}>
          <div className="mx-auto max-w-6xl px-4">
            <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>Eventos & Notícias</h2>
            <div className="mt-6 grid grid-cols-1 gap-3 @sm:grid-cols-2 @md:mt-8 @md:grid-cols-3 @md:gap-4">
              {news.map((n) => (
                <article
                  key={n.id}
                  className={cn("rounded-2xl border p-4 @md:p-5", isTech ? "border-white/10" : "border-black/5 bg-slate-50")}
                >
                  <p className="text-xs opacity-50">{n.event_date}</p>
                  <h3 className="mt-2 font-semibold">{n.title}</h3>
                  {n.description && <p className="mt-2 text-sm opacity-70">{n.description}</p>}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {testimonials.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-10 @md:py-16">
          <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>
            O que dizem os encarregados
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-3 @md:mt-8 @md:grid-cols-2 @md:gap-4">
            {testimonials.map((t, i) => (
              <figure
                key={i}
                className={cn("rounded-3xl p-5 @md:p-6", isKids ? "bg-amber-50" : isTech ? "bg-white/5" : "bg-slate-50")}
              >
                <blockquote className="text-sm leading-relaxed">“{t.quote}”</blockquote>
                <figcaption className="mt-4 text-sm font-semibold">
                  {t.parent_name}
                  {t.student_grade ? <span className="font-normal opacity-60"> · {t.student_grade}</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section id="captacao" className={cn("py-10 @md:py-16", isTech ? "bg-slate-900" : "bg-slate-100")}>
        <div className="mx-auto grid max-w-6xl gap-6 px-4 @lg:grid-cols-2 @lg:gap-8">
          <div>
            <h2 className={cn("text-2xl font-bold @md:text-3xl", isClassic && "font-serif")}>Admissões</h2>
            <p className={cn("mt-2 text-sm", isTech ? "text-white/60" : "text-slate-500")}>
              Faça a pré-inscrição online, peça informações ou agende uma visita.
            </p>
            <div className="mt-5 grid w-full grid-cols-3 gap-1 rounded-2xl border border-black/10 bg-white p-1 text-slate-800">
              {(
                [
                  { id: "pre" as const, label: "Pré-inscrição online" },
                  { id: "info" as const, label: "Pedir informações" },
                  { id: "visit" as const, label: "Agendar visita" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={cn(
                    "min-h-11 rounded-xl px-1.5 text-center text-[10px] font-semibold leading-tight @sm:px-3 @sm:text-xs",
                    leadTab === tab.id && "text-white",
                  )}
                  style={leadTab === tab.id ? { background: primary } : undefined}
                  onClick={() => setLeadTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="mt-5 rounded-3xl border border-black/5 bg-white p-4 text-slate-900 shadow-sm @sm:p-5">
              {leadTab === "pre" ? (
                <div className="space-y-4 text-sm">
                  <p className="font-semibold text-slate-900">Pré-inscrição online</p>
                  <p className={cn(isTech ? "text-slate-600" : "text-slate-600")}>
                    Complete a candidatura com dados do aluno e encarregado, documentos e assinatura do termo. Sem
                    pagamento nesta etapa. A escola acompanha o processo em Matrículas → Pré-inscrições.
                  </p>
                  <a
                    href={`/s/${website.slug}/pre-matricula`}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold text-white @sm:w-auto"
                    style={{ background: primary }}
                  >
                    Iniciar pré-inscrição
                  </a>
                </div>
              ) : (
                <LeadCaptureForm
                  slug={website.slug}
                  mode={leadTab}
                  preEnrollmentHref={`/s/${website.slug}/pre-matricula`}
                />
              )}
            </div>
          </div>
          <div className="space-y-4">
            {faq.length > 0 && (
              <div className={cn("rounded-3xl border p-4 @sm:p-5", isTech ? "border-white/10" : "border-black/5 bg-white")}>
                <h3 className="font-semibold">Perguntas frequentes</h3>
                <div className="mt-3 divide-y divide-black/5">
                  {faq.map((item, i) => (
                    <div key={i} className="py-3">
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 text-left text-sm font-medium"
                        onClick={() => setOpenFaq(openFaq === i ? null : i)}
                      >
                        {item.question}
                        <ChevronDown className={cn("h-4 w-4 shrink-0 transition", openFaq === i && "rotate-180")} />
                      </button>
                      {openFaq === i && <p className="mt-2 text-sm opacity-70">{item.answer}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className={cn("rounded-3xl border p-4 @sm:p-5", isTech ? "border-white/10" : "border-black/5 bg-white")}>
              <h3 className="font-semibold">Contactos</h3>
              <ul className="mt-4 space-y-3 text-sm">
                {contact.phone && (
                  <li className="flex items-center gap-2">
                    <Phone className="h-4 w-4 shrink-0 opacity-50" /> {contact.phone}
                  </li>
                )}
                {contact.address && (
                  <li className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 opacity-50" /> {contact.address}
                  </li>
                )}
                {contact.working_hours && <li className="opacity-70">{contact.working_hours}</li>}
                {contact.email && <li className="opacity-70 break-all">{contact.email}</li>}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <footer
        id="contacto"
        className={cn(
          "border-t py-8 @md:py-10",
          isTech ? "border-white/10 bg-slate-950" : "border-black/5 bg-slate-900 text-white",
        )}
      >
        <div className="mx-auto grid max-w-6xl gap-6 px-4 @md:grid-cols-3 @md:gap-8">
          <div>
            <p className="text-lg font-semibold">{school.name}</p>
            <p className="mt-2 text-sm text-white/60">{contact.address || school.address}</p>
            <a href="#captacao" className="mt-4 inline-flex text-sm font-semibold underline underline-offset-4">
              Pré-Matrícula Online
            </a>
          </div>
          <div className="text-sm text-white/70">
            <p>{contact.phone}</p>
            <p className="break-all">{contact.email}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {social.facebook && (
                <a href={social.facebook} target="_blank" rel="noreferrer" className="underline">
                  Facebook
                </a>
              )}
              {social.instagram && (
                <a href={social.instagram} target="_blank" rel="noreferrer" className="underline">
                  Instagram
                </a>
              )}
              {social.youtube && (
                <a href={social.youtube} target="_blank" rel="noreferrer" className="underline">
                  YouTube
                </a>
              )}
              {social.linkedin && (
                <a href={social.linkedin} target="_blank" rel="noreferrer" className="underline">
                  LinkedIn
                </a>
              )}
            </div>
          </div>
          <div>
            {contact.google_maps_embed_url ? (
              <iframe
                title="Mapa"
                src={contact.google_maps_embed_url}
                className="h-40 w-full rounded-2xl border-0"
                loading="lazy"
              />
            ) : (
              <div className="flex h-32 items-center justify-center rounded-2xl bg-white/5 text-xs text-white/40 @md:h-40">
                Mapa disponível quando configurar o embed
              </div>
            )}
          </div>
        </div>
        <p className="mx-auto mt-6 max-w-6xl px-4 text-center text-[11px] text-white/40 @md:mt-8">
          Desenvolvido com Edukamba — Gestão Escolar & Faturação Electrónica
        </p>
      </footer>

      {lightbox && (
        <button
          type="button"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightbox(null)}
        >
          <img src={lightbox} alt="" className="max-h-full max-w-full rounded-xl object-contain" />
        </button>
      )}

      {showFixedBar && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur @md:hidden">
          <div className="mx-auto flex max-w-lg gap-2 p-3">
            <a
              href="#captacao"
              className="flex min-h-11 flex-1 items-center justify-center rounded-full text-center text-sm font-semibold text-white"
              style={{ background: primary }}
            >
              Pré-Matrícula
            </a>
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 flex-1 items-center justify-center rounded-full border border-black/10 text-center text-sm font-semibold"
              >
                WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function isModernHero(id: WebsiteTemplateId) {
  return id === "modern-academy" || id === "tech-future";
}
