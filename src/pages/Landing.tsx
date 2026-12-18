import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  ArrowRight,
  Bell,
  Bus,
  CalendarDays,
  Check,
  Cloud,
  Download,
  FileStack,
  Link2,
  Mail,
  MessagesSquare,
  Share,
  Shield,
  Smartphone,
  Wallet,
  X,
} from "lucide-react";
import heroImage from "@/assets/landing-hero.jpg";
import { cn } from "@/lib/utils";
import { DemoRequestDialog, type LandingLeadKind } from "@/components/landing/DemoRequestDialog";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { toast } from "@/hooks/use-toast";

const Landing = () => {
  const { t } = useTranslation("pages");
  const { t: tc } = useTranslation("common");
  const [leadOpen, setLeadOpen] = useState(false);
  const [leadKind, setLeadKind] = useState<LandingLeadKind>("demo");
  const [showIosGuide, setShowIosGuide] = useState(false);
  const { canPrompt, ios, alreadyInstalled, promptInstall } = usePwaInstall();

  const openLead = (kind: LandingLeadKind) => {
    setLeadKind(kind);
    setLeadOpen(true);
  };

  const onInstallApp = async () => {
    if (alreadyInstalled) {
      toast({ title: t("landing.pwa_already_installed") });
      return;
    }
    if (ios) {
      setShowIosGuide(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "unavailable") {
      toast({
        title: t("landing.pwa_install_manual_title"),
        description: t("landing.pwa_install_manual_body"),
      });
      return;
    }
    if (outcome === "accepted") {
      toast({ title: t("landing.pwa_install_ok") });
    }
  };

  const pillars = useMemo(
    () => [
      {
        icon: MessagesSquare,
        title: t("landing.pillar_comm_title"),
        bullets: [t("landing.pillar_comm_b1"), t("landing.pillar_comm_b2"), t("landing.pillar_comm_b3")],
        tone: "bg-pastel-blue text-pastel-blue-foreground",
        wash: "from-pastel-blue/50 to-transparent",
      },
      {
        icon: Bus,
        title: t("landing.pillar_log_title"),
        bullets: [t("landing.pillar_log_b1"), t("landing.pillar_log_b2")],
        tone: "bg-pastel-green text-pastel-green-foreground",
        wash: "from-pastel-green/45 to-transparent",
      },
      {
        icon: Wallet,
        title: t("landing.pillar_fin_title"),
        bullets: [t("landing.pillar_fin_b1"), t("landing.pillar_fin_b2"), t("landing.pillar_fin_b3")],
        tone: "bg-pastel-yellow text-pastel-yellow-foreground",
        wash: "from-pastel-yellow/55 to-transparent",
      },
      {
        icon: FileStack,
        title: t("landing.pillar_sec_title"),
        bullets: [t("landing.pillar_sec_b1"), t("landing.pillar_sec_b2"), t("landing.pillar_sec_b3")],
        tone: "bg-pastel-lilac text-pastel-lilac-foreground",
        wash: "from-pastel-lilac/50 to-transparent",
      },
    ],
    [t],
  );

  const comparisonRows = useMemo(
    () => [
      {
        aspect: t("landing.compare_r1_aspect"),
        trad: t("landing.compare_r1_trad"),
        edu: t("landing.compare_r1_edu"),
      },
      {
        aspect: t("landing.compare_r2_aspect"),
        trad: t("landing.compare_r2_trad"),
        edu: t("landing.compare_r2_edu"),
      },
      {
        aspect: t("landing.compare_r3_aspect"),
        trad: t("landing.compare_r3_trad"),
        edu: t("landing.compare_r3_edu"),
      },
      {
        aspect: t("landing.compare_r4_aspect"),
        trad: t("landing.compare_r4_trad"),
        edu: t("landing.compare_r4_edu"),
      },
    ],
    [t],
  );

  const faqItems = useMemo(
    () => [
      { q: t("landing.faq1_q"), a: t("landing.faq1_a") },
      { q: t("landing.faq2_q"), a: t("landing.faq2_a") },
      { q: t("landing.faq3_q"), a: t("landing.faq3_a") },
      { q: t("landing.faq4_q"), a: t("landing.faq4_a") },
    ],
    [t],
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/40 bg-background/70 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between gap-3">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src="/edukamba-logo.png" alt="Edukamba" className="h-8 w-auto" />
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-muted-foreground lg:flex">
            <a href="#certificacao" className="transition-colors hover:text-foreground">
              {t("landing.nav_certification")}
            </a>
            <a href="#funcionalidades" className="transition-colors hover:text-foreground">
              {t("landing.nav_features")}
            </a>
            <a href="#porque" className="transition-colors hover:text-foreground">
              {t("landing.nav_why")}
            </a>
            <a href="#app" className="transition-colors hover:text-foreground">
              {t("landing.nav_app")}
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              {t("landing.nav_faq")}
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild className="hidden sm:inline-flex">
              <Link to="/auth?tab=login">{tc("auth.tab_login")}</Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="rounded-full bg-pastel-blue-foreground text-primary-foreground shadow-soft hover:bg-pastel-blue-foreground/90"
            >
              <Link to="/auth?tab=signup" className="gap-1">
                {t("landing.register_school")}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero — full-bleed, brand + copy + CTA */}
      <section className="relative isolate min-h-[100svh] overflow-hidden pt-16">
        <img
          src={heroImage}
          alt=""
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          loading="eager"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-r from-background via-background/88 to-background/25"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-t from-background via-transparent to-background/40"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 top-24 -z-10 h-72 w-72 animate-landing-glow rounded-full bg-pastel-blue/60 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-10 right-[18%] -z-10 h-64 w-64 animate-landing-float rounded-full bg-pastel-green/40 blur-3xl"
        />

        <div className="container flex min-h-[calc(100svh-4rem)] flex-col justify-center py-16 lg:py-20">
          <div className="max-w-xl animate-landing-rise space-y-7">
            <img src="/edukamba-logo.png" alt="Edukamba" className="h-12 w-auto sm:h-14" />
            <h1 className="text-4xl font-extrabold leading-[1.08] tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
              {t("landing.hero_title")}
            </h1>
            <p className="max-w-lg text-lg leading-relaxed text-muted-foreground text-pretty sm:text-xl">
              {t("landing.hero_sub")}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                size="lg"
                className="h-12 rounded-full bg-pastel-blue-foreground px-7 text-primary-foreground shadow-soft hover:bg-pastel-blue-foreground/90 gap-2"
                onClick={() => openLead("demo")}
              >
                <CalendarDays className="h-4 w-4" />
                {t("landing.cta_demo")}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="h-12 rounded-full border-border/80 bg-background/70 px-7 backdrop-blur-sm gap-2"
                onClick={() => openLead("plans")}
              >
                {t("landing.cta_plans")}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Certificação AGT */}
      <section
        id="certificacao"
        className="relative overflow-hidden border-y border-border/50 bg-gradient-to-br from-pastel-green/35 via-background to-pastel-blue/30 py-16 lg:py-20"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute right-0 top-0 h-56 w-56 translate-x-1/3 -translate-y-1/4 rounded-full bg-pastel-yellow/40 blur-3xl"
        />
        <div className="container relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-4">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-pastel-green text-pastel-green-foreground shadow-soft">
              <Shield className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
              {t("landing.agt_kicker")}
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{t("landing.agt_title")}</h2>
            <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">{t("landing.agt_body")}</p>
          </div>
          <p className="w-fit rounded-2xl bg-pastel-blue-foreground px-6 py-4 font-mono text-sm font-semibold tracking-wide text-primary-foreground shadow-soft sm:text-base">
            {t("landing.agt_code")}
          </p>
        </div>
      </section>

      {/* Integração */}
      <section id="legado" className="relative py-20 lg:py-28">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-pastel-blue to-transparent"
        />
        <div className="container grid gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div className="space-y-5">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
              {t("landing.legado_kicker")}
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-[2.75rem] lg:leading-tight">
              {t("landing.legado_title")}
            </h2>
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {t("landing.legado_p1")}
            </p>
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {t("landing.legado_p2")}
            </p>
          </div>
          <div className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-pastel-blue/60 via-pastel-lilac/35 to-pastel-green/40 p-8 shadow-soft sm:p-10">
            <Link2 className="absolute -right-2 -top-2 h-24 w-24 text-pastel-blue-foreground/15" aria-hidden />
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pastel-blue-foreground">
              {t("landing.legado_card_kicker")}
            </p>
            <p className="mt-4 text-xl font-semibold leading-snug text-foreground sm:text-2xl">
              {t("landing.legado_card_title")}
            </p>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("landing.legado_card_body")}
            </p>
          </div>
        </div>
      </section>

      {/* Pilares */}
      <section id="funcionalidades" className="relative overflow-hidden bg-muted/35 py-20 lg:py-28">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-20 top-20 h-64 w-64 rounded-full bg-pastel-pink/30 blur-3xl"
        />
        <div className="container relative">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
              {t("landing.func_kicker")}
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl lg:text-[2.75rem]">
              {t("landing.func_title")}
            </h2>
            <p className="mt-4 text-base text-muted-foreground sm:text-lg">{t("landing.func_sub")}</p>
          </div>
          <div className="grid gap-6 sm:grid-cols-2">
            {pillars.map(({ icon: Icon, title, bullets, tone, wash }) => (
              <article
                key={title}
                className={cn(
                  "group relative overflow-hidden rounded-[1.75rem] border border-border/40 bg-background/80 p-7 shadow-soft backdrop-blur-sm transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-card sm:p-8",
                )}
              >
                <div
                  aria-hidden
                  className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br opacity-70", wash)}
                />
                <div className="relative space-y-5">
                  <div
                    className={cn(
                      "flex h-14 w-14 items-center justify-center rounded-2xl shadow-soft transition-transform duration-300 group-hover:scale-105",
                      tone,
                    )}
                  >
                    <Icon className="h-7 w-7" strokeWidth={1.75} />
                  </div>
                  <h3 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h3>
                  <ul className="space-y-2.5 text-sm text-muted-foreground sm:text-base">
                    {bullets.map((b) => (
                      <li key={b} className="flex gap-2.5">
                        <Check className="mt-1 h-4 w-4 shrink-0 text-pastel-blue-foreground" strokeWidth={2.5} />
                        <span className="leading-snug">{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Comparação */}
      <section id="porque" className="py-20 lg:py-28">
        <div className="container">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
              {t("landing.compare_kicker")}
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{t("landing.compare_title")}</h2>
            <p className="mt-4 text-muted-foreground sm:text-lg">{t("landing.compare_sub")}</p>
          </div>

          <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-2">
            <div className="rounded-[1.75rem] border border-border/60 bg-muted/40 p-6 sm:p-8">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {t("landing.compare_col_trad")}
              </p>
              <ul className="mt-6 space-y-5">
                {comparisonRows.map((row) => (
                  <li key={`trad-${row.aspect}`} className="flex gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-background text-muted-foreground shadow-soft">
                      <X className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{row.aspect}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{row.trad}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative overflow-hidden rounded-[1.75rem] border border-pastel-blue-foreground/20 bg-gradient-to-br from-pastel-blue/45 via-background to-pastel-green/30 p-6 shadow-soft sm:p-8">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-pastel-blue-foreground">
                  {t("landing.compare_col_edu")}
                </p>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-pastel-blue-foreground/10 px-3 py-1 text-xs font-semibold text-pastel-blue-foreground">
                  <Smartphone className="h-3.5 w-3.5" />
                  {t("landing.compare_foot_cloud")}
                </span>
              </div>
              <ul className="mt-6 space-y-5">
                {comparisonRows.map((row) => (
                  <li key={`edu-${row.aspect}`} className="flex gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pastel-green text-pastel-green-foreground shadow-soft">
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{row.aspect}</p>
                      <p className="mt-1 text-sm leading-relaxed text-foreground/80">{row.edu}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-8 inline-flex items-center gap-2 text-sm font-medium text-pastel-blue-foreground">
                <Cloud className="h-4 w-4" />
                {t("landing.compare_foot_mobile")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* App PWA */}
      <section id="app" className="relative overflow-hidden border-y border-border/40 bg-gradient-to-br from-pastel-blue/35 via-background to-pastel-green/25 py-20 lg:py-28">
        <div className="container">
          <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
                {t("landing.pwa_kicker")}
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{t("landing.pwa_title")}</h2>
              <p className="mt-4 text-muted-foreground sm:text-lg">{t("landing.pwa_body")}</p>
              <ul className="mt-6 space-y-3">
                {[t("landing.pwa_b1"), t("landing.pwa_b2"), t("landing.pwa_b3")].map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-foreground/90">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pastel-green text-pastel-green-foreground">
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {!alreadyInstalled ? (
                  <Button
                    type="button"
                    size="lg"
                    className="rounded-full bg-pastel-blue-foreground px-6 text-primary-foreground shadow-soft hover:bg-pastel-blue-foreground/90"
                    onClick={() => void onInstallApp()}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    {ios ? t("landing.pwa_cta_ios") : t("landing.pwa_cta")}
                  </Button>
                ) : (
                  <Button type="button" size="lg" className="rounded-full" disabled>
                    {t("landing.pwa_already_installed")}
                  </Button>
                )}
                <Button type="button" variant="outline" size="lg" className="rounded-full" asChild>
                  <a href="#faq">{t("landing.pwa_cta_faq")}</a>
                </Button>
              </div>
              {showIosGuide ? (
                <ol className="mt-6 space-y-3 rounded-2xl border border-border/60 bg-background/80 p-4 text-sm shadow-soft">
                  <li className="flex items-start gap-3">
                    <Share className="mt-0.5 h-4 w-4 shrink-0 text-pastel-blue-foreground" />
                    <span>
                      <span className="font-semibold">1. </span>
                      {tc("pwa.install_ios_step1")}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-xs font-bold text-pastel-blue-foreground">＋</span>
                    <span>
                      <span className="font-semibold">2. </span>
                      {tc("pwa.install_ios_step2")}
                    </span>
                  </li>
                </ol>
              ) : null}
              {!ios && !canPrompt && !alreadyInstalled ? (
                <p className="mt-4 text-sm text-muted-foreground">{t("landing.pwa_install_manual_body")}</p>
              ) : null}
            </div>
            <div className="relative overflow-hidden rounded-[1.75rem] border border-pastel-blue-foreground/15 bg-background/70 p-6 shadow-soft sm:p-8">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-pastel-blue text-pastel-blue-foreground">
                <Smartphone className="h-7 w-7" strokeWidth={1.75} />
              </div>
              <p className="mt-5 text-lg font-semibold text-foreground">{t("landing.pwa_card_title")}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("landing.pwa_card_body")}</p>
              <div className="mt-6 grid gap-3">
                <div className="flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-2.5 text-sm">
                  <Bell className="h-4 w-4 text-pastel-blue-foreground" />
                  {t("landing.pwa_card_push")}
                </div>
                <div className="flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-2.5 text-sm">
                  <Cloud className="h-4 w-4 text-pastel-green-foreground" />
                  {t("landing.pwa_card_offline")}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="relative overflow-hidden border-y border-border/50 bg-gradient-to-b from-pastel-lilac/25 to-background py-20 lg:py-28">
        <div className="container mx-auto max-w-2xl">
          <div className="mb-10 text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pastel-blue-foreground">
              {t("landing.faq_kicker")}
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{t("landing.faq_title")}</h2>
          </div>
          <Accordion type="single" collapsible className="w-full space-y-3">
            {faqItems.map((item, idx) => (
              <AccordionItem
                key={item.q}
                value={`item-${idx}`}
                className="overflow-hidden rounded-2xl border border-border/50 bg-background/90 px-5 shadow-soft"
              >
                <AccordionTrigger className="py-5 text-left text-base font-semibold hover:no-underline">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 leading-relaxed text-muted-foreground">{item.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Contacto */}
      <section id="contacto" className="container py-20 lg:py-28">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-pastel-blue via-pastel-lilac/70 to-pastel-green/60 px-8 py-14 text-center shadow-soft sm:px-14 sm:py-16">
          <div
            aria-hidden
            className="pointer-events-none absolute -left-16 bottom-0 h-48 w-48 rounded-full bg-pastel-yellow/50 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 animate-landing-glow rounded-full bg-pastel-blue-foreground/20 blur-3xl"
          />
          <div className="relative mx-auto max-w-2xl space-y-5">
            <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
              {t("landing.cta2_title")}
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">{t("landing.cta2_body")}</p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button
                type="button"
                size="lg"
                className="h-12 rounded-full bg-pastel-blue-foreground px-7 text-primary-foreground hover:bg-pastel-blue-foreground/90 gap-2"
                onClick={() => openLead("demo")}
              >
                <Mail className="h-4 w-4" />
                {t("landing.cta2_demo")}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="h-12 rounded-full border-border/70 bg-background/70 px-7 backdrop-blur-sm"
                onClick={() => openLead("plans")}
              >
                {t("landing.cta2_email_plans")}
              </Button>
              <Button asChild size="lg" variant="secondary" className="h-12 rounded-full px-7">
                <Link to="/auth?tab=signup">{t("landing.cta2_create")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <DemoRequestDialog open={leadOpen} onOpenChange={setLeadOpen} kind={leadKind} />

      <footer className="border-t border-border/60 bg-muted/20">
        <div className="container flex flex-col items-center justify-between gap-5 py-10 text-sm text-muted-foreground sm:flex-row">
          <div className="flex items-center gap-3">
            <img src="/edukamba-logo.png" alt="" className="h-7 w-auto opacity-90" />
            <span>© {new Date().getFullYear()}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <a href="#funcionalidades" className="hover:text-foreground">
              {t("landing.footer_features")}
            </a>
            <a href="#app" className="hover:text-foreground">
              {t("landing.nav_app")}
            </a>
            <a href="#legado" className="hover:text-foreground">
              {t("landing.footer_integration")}
            </a>
            <a href="#certificacao" className="hover:text-foreground">
              {t("landing.nav_certification")}
            </a>
            <a href="#faq" className="hover:text-foreground">
              {t("landing.footer_faq")}
            </a>
            <Link to="/termos" className="hover:text-foreground">
              {tc("auth.terms")}
            </Link>
            <Link to="/privacidade" className="hover:text-foreground">
              {tc("auth.privacy_policy")}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
