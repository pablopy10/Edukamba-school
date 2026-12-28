import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Search,
  MessageSquare,
  Bell,
  Clock,
  CalendarDays,
  Baby,
  Cloud,
  Menu,
  Wifi,
  WifiOff,
  Loader2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useSelectedChild } from "@/context/SelectedChildContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { reportOfflineFlushResult } from "@/lib/reportOfflineFlushResult";
import { isMobileAppExperience } from "@/lib/nativeApp";
import { EdukambaWordmark } from "@/components/branding/EdukambaWordmark";
import { useTranslation } from "react-i18next";

const initialsOf = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? "")
    .join("") || "?";

const nativeIconBtn =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-soft transition-[var(--transition-smooth)] hover:bg-accent active:scale-[0.98] max-[359px]:h-8 max-[359px]:w-8 [&_svg]:h-[1.05rem] [&_svg]:w-[1.05rem]";

function TopbarConnectivity({ variant }: { variant: "native" | "desktop" }) {
  const { t } = useTranslation("common");
  const {
    networkAvailableForSync,
    pendingCount,
    syncing,
    syncMode,
    setSyncMode,
    syncNow,
  } = useOfflineSync();

  const ringBase =
    variant === "native"
      ? "relative flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center rounded-full border shadow-soft max-[359px]:h-8 max-[359px]:w-8"
      : "relative flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full shadow-soft ring-2 ring-offset-2 ring-offset-background";

  const connectivityTitle = !networkAvailableForSync
    ? t("sync.status_offline")
    : pendingCount > 0
      ? t("sync.status_pending", { count: pendingCount })
      : t("sync.status_ok");

  const onSyncPress = async () => {
    if (!networkAvailableForSync) {
      toast({
        title: t("sync.toast_no_network_title"),
        description: t("sync.toast_no_network_desc"),
        variant: "destructive",
      });
      return;
    }
    if (pendingCount === 0) {
      toast({ title: t("sync.toast_nothing_pending_title"), description: t("sync.toast_nothing_pending_desc") });
      return;
    }
    const result = await syncNow();
    reportOfflineFlushResult(result, t, toast);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${t("sync.aria_prefix")} ${connectivityTitle}`}
          title={connectivityTitle}
          className={cn(
            ringBase,
            "transition-[color,background-color]",
            !networkAvailableForSync &&
              (variant === "native"
                ? "border-destructive/30 bg-destructive/15 text-destructive"
                : "bg-destructive/15 text-destructive ring-destructive/35 dark:bg-destructive/25 dark:text-destructive dark:ring-destructive/40"),
            networkAvailableForSync &&
              pendingCount > 0 &&
              (variant === "native"
                ? "border-pastel-yellow/50 bg-pastel-yellow text-pastel-yellow-foreground"
                : "bg-pastel-yellow text-pastel-yellow-foreground ring-pastel-yellow/40"),
            networkAvailableForSync &&
              pendingCount === 0 &&
              (variant === "native"
                ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400"
                : "bg-emerald-500/15 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-400 dark:ring-emerald-500/35"),
          )}
        >
          {variant === "native" ? (
            !networkAvailableForSync ? (
              <WifiOff className="h-[1.05rem] w-[1.05rem]" strokeWidth={1.75} aria-hidden />
            ) : (
              <Wifi className="h-[1.05rem] w-[1.05rem]" strokeWidth={1.75} aria-hidden />
            )
          ) : !networkAvailableForSync ? (
            <WifiOff className="h-5 w-5" strokeWidth={1.75} aria-hidden />
          ) : (
            <Cloud className="h-5 w-5" strokeWidth={1.75} aria-hidden />
          )}
          {variant === "native" && pendingCount > 0 && (
            <span
              className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-0.5 text-[10px] font-bold leading-none text-white shadow-sm ring-2 ring-card"
              aria-hidden
            >
              {pendingCount > 9 ? "9+" : pendingCount}
            </span>
          )}
          {syncing ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-card/85 dark:bg-background/85">
              <Loader2 className="h-[1rem] w-[1rem] shrink-0 animate-spin text-primary" aria-hidden />
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="z-[100] w-[min(calc(100vw-2rem),20rem)] space-y-3 p-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">{t("sync.popover_title")}</p>
          <p className="text-xs text-muted-foreground">{t("sync.popover_hint")}</p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="offline-sync-auto" className="cursor-pointer text-sm font-normal">
            {t("sync.mode_auto")}
          </Label>
          <Switch
            id="offline-sync-auto"
            checked={syncMode === "auto"}
            onCheckedChange={(v) => setSyncMode(v ? "auto" : "manual")}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          className="w-full gap-2"
          disabled={syncing || !networkAvailableForSync}
          onClick={() => void onSyncPress()}
        >
          {syncing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("sync.btn_syncing")}
            </>
          ) : (
            <>{t("sync.btn_sync_now")}</>
          )}
        </Button>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {pendingCount > 0 ? t("sync.footer_pending", { count: pendingCount }) : t("sync.footer_ok")}
        </p>
      </PopoverContent>
    </Popover>
  );
}

export const Topbar = ({ onOpenMobileMenu }: { onOpenMobileMenu?: () => void }) => {
  const native = isMobileAppExperience();
  const navigate = useNavigate();
  const { t } = useTranslation("common");
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  const { years, selectedYearId, setSelectedYearId } = useAcademicYear();
  const { isParent, children: kids, selectedChildId, setSelectedChildId } = useSelectedChild();
  const [profile, setProfile] = useState<{ full_name: string; role: string | null; avatar_url: string | null } | null>(
    null,
  );
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const fetchUnread = async () => {
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", user.id)
        .eq("status", "unread");
      if (!cancelled) setUnreadCount(count ?? 0);
    };

    void fetchUnread();

    const handleNotificationsUpdated = () => {
      if (!cancelled) void fetchUnread();
    };
    window.addEventListener("notifications_updated", handleNotificationsUpdated);

    const channel = supabase
      .channel(`notifs_topbar_${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `recipient_id=eq.${user.id}` },
        () => {
          if (!cancelled) void fetchUnread();
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.removeEventListener("notifications_updated", handleNotificationsUpdated);
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Unread chat messages count
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const fetchUnreadMessages = async () => {
      const { count } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("receiver_id", user.id)
        .eq("is_read", false);
      if (!cancelled) setUnreadMessagesCount(count ?? 0);
    };

    void fetchUnreadMessages();

    // Also refetch immediately when Chat marks messages as read
    const handleMessagesRead = () => { if (!cancelled) void fetchUnreadMessages(); };
    window.addEventListener("unread_messages_updated", handleMessagesRead);

    const channel = supabase
      .channel(`msgs_topbar_${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages", filter: `receiver_id=eq.${user.id}` },
        () => { if (!cancelled) void fetchUnreadMessages(); },
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.removeEventListener("unread_messages_updated", handleMessagesRead);
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("full_name, role, avatar_url, school_id")
      .eq("id", user.id)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!cancelled && data) setProfile(data);
        if (!cancelled && data?.school_id) {
          const { data: school } = await supabase
            .from("schools")
            .select("trial_ends_at, subscription_status")
            .eq("id", data.school_id)
            .maybeSingle();
          if (!cancelled && school && school.subscription_status === "trialing") {
            const ms = new Date(school.trial_ends_at).getTime() - Date.now();
            const days = Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
            setTrialDaysLeft(days);
          }
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const focusSearchInput = () => {
    const input = searchInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  };

  useLayoutEffect(() => {
    if (!searchOpen) return;
    focusSearchInput();
    const raf = window.requestAnimationFrame(focusSearchInput);
    const timer = window.setTimeout(focusSearchInput, 120);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [searchOpen]);

  // No iOS o teclado desloca o visual viewport; manter o painel no topo visível.
  useEffect(() => {
    if (!searchOpen) return;
    const pin = () => {
      const panel = document.querySelector<HTMLElement>('[data-native-dialog="top"]');
      const viewport = window.visualViewport;
      if (!panel || !viewport) return;
      panel.style.top = `${Math.max(0, Math.round(viewport.offsetTop))}px`;
    };
    pin();
    window.visualViewport?.addEventListener("resize", pin);
    window.visualViewport?.addEventListener("scroll", pin);
    window.addEventListener("resize", pin);
    return () => {
      window.visualViewport?.removeEventListener("resize", pin);
      window.visualViewport?.removeEventListener("scroll", pin);
      window.removeEventListener("resize", pin);
      const panel = document.querySelector<HTMLElement>('[data-native-dialog="top"]');
      if (panel) panel.style.top = "";
    };
  }, [searchOpen]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (!term) return;
    navigate(`/pesquisa?q=${encodeURIComponent(term)}`);
    setSearchOpen(false);
  };

  const displayName = profile?.full_name ?? user?.email ?? "";
  const displayRole = profile?.role
    ? String(t(`roles.${profile.role}`, { defaultValue: profile.role }))
    : "";
  const avatarUrl = profile?.avatar_url ?? "";

  if (native) {
    return (
      <header className="flex flex-col gap-3">
        <div className="flex w-full items-center gap-2">
          <div className="flex shrink-0 items-center gap-2">
            {!!onOpenMobileMenu && (
              <button
                type="button"
                className={cn(nativeIconBtn)}
                aria-label={t("topbar.open_menu")}
                onClick={onOpenMobileMenu}
              >
                <Menu strokeWidth={1.75} />
              </button>
            )}
            <Link
              to="/dashboard"
              className="shrink-0 touch-manipulation"
              aria-label={t("topbar.wordmark_aria")}
            >
              <EdukambaWordmark className="block whitespace-nowrap text-[1.35rem] leading-none max-[359px]:text-[1.15rem]" />
            </Link>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={cn(nativeIconBtn)}
              aria-label="Pesquisar"
              onClick={() => setSearchOpen(true)}
            >
              <Search strokeWidth={1.75} />
            </button>

            <Link
              to="/notificacoes"
              aria-label={t("topbar.notifications_aria")}
              className={cn(nativeIconBtn, "relative")}
            >
              <Bell strokeWidth={1.75} />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground ring-2 ring-card">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Link>

            <TopbarConnectivity variant="native" />

            <Link
              to="/perfil"
              aria-label={t("topbar.profile_aria")}
              className="flex shrink-0 touch-manipulation items-center justify-center rounded-full transition-opacity hover:opacity-80"
            >
              <div className="relative">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    className="h-9 w-9 rounded-full border border-border object-cover shadow-soft max-[359px]:h-8 max-[359px]:w-8"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-gradient-lilac text-xs font-bold text-pastel-lilac-foreground shadow-soft max-[359px]:h-8 max-[359px]:w-8">
                    {initialsOf(displayName)}
                  </div>
                )}
                <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full border-2 border-card bg-success" />
              </div>
            </Link>
          </div>
        </div>

        {isParent && kids.length > 1 && (
          <div className="w-full min-w-0 rounded-2xl border border-border/60 bg-muted/25 p-3 shadow-soft/50 ring-1 ring-border/40">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("topbar.parent_consult_heading")}
            </p>
            <Select value={selectedChildId ?? undefined} onValueChange={(v) => setSelectedChildId(v)}>
              <SelectTrigger
                aria-label={t("topbar.select_child_aria")}
                className="h-12 w-full min-w-0 gap-2 rounded-xl border-border/80 bg-card px-4 text-left text-sm font-semibold text-foreground shadow-soft [&_svg]:shrink-0 [&>span]:line-clamp-1"
              >
                <Baby className="h-4 w-4 text-pastel-pink-foreground" strokeWidth={1.75} />
                <SelectValue placeholder={t("topbar.child_placeholder")} />
              </SelectTrigger>
              <SelectContent align="center" position="popper" className="max-h-[min(60vh,20rem)] w-[min(100vw-2rem,var(--radix-select-trigger-width))]">
                {kids.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="cursor-pointer py-3">
                    <span className="flex flex-col gap-0.5 text-left">
                      <span className="font-medium leading-tight">{c.full_name}</span>
                      {c.classroom_name ? (
                        <span className="text-xs font-normal text-muted-foreground">{c.classroom_name}</span>
                      ) : null}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
          <DialogContent
            nativeMotion="top"
            className="gap-3 sm:max-w-md"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              focusSearchInput();
            }}
          >
            <DialogHeader className="pr-8 text-left">
              <DialogTitle>{t("topbar.search_dialog_title")}</DialogTitle>
              <DialogDescription className="sr-only">{t("topbar.search_dialog_desc")}</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="flex flex-col gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  type="search"
                  enterKeyHint="search"
                  autoCapitalize="sentences"
                  autoComplete="off"
                  autoCorrect="off"
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t("topbar.search_placeholder")}
                  className="h-12 pl-10 text-base"
                />
              </div>
              <Button type="submit" className="w-full">
                {t("topbar.search_submit")}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </header>
    );
  }

  return (
    <header className="flex flex-col gap-4">
      <div className="flex w-full flex-wrap items-center gap-3">
        {!!onOpenMobileMenu && (
          <button
            type="button"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-soft transition-[var(--transition-smooth)] hover:bg-accent lg:hidden"
            aria-label={t("topbar.open_menu")}
            onClick={onOpenMobileMenu}
          >
            <Menu className="h-6 w-6" strokeWidth={1.75} />
          </button>
        )}
        <form onSubmit={submit} className="relative min-w-0 max-w-md flex-1" role="search">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("topbar.search_placeholder")}
            className="h-11 w-full rounded-full border border-border bg-card pl-11 pr-4 text-sm text-foreground placeholder:text-muted-foreground shadow-soft outline-none transition-[var(--transition-smooth)] focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </form>

        <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-3 min-[480px]:w-auto min-[480px]:flex-1">
          {isParent && kids.length > 0 && (
            <div className="hidden items-center md:flex" title={t("topbar.child_selector_title")}>
              <Select
                value={selectedChildId ?? undefined}
                onValueChange={(v) => setSelectedChildId(v)}
              >
                <SelectTrigger className="h-11 w-auto gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-soft hover:bg-accent">
                  <Baby className="h-4 w-4 text-pastel-pink-foreground" strokeWidth={1.75} />
                  <SelectValue placeholder={t("topbar.child_placeholder")} />
                </SelectTrigger>
                <SelectContent>
                  {kids.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.full_name}
                      {c.classroom_name ? ` · ${c.classroom_name}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {years.length > 0 && (
            <div className="hidden items-center md:flex" title={t("topbar.academic_year_title")}>
              <Select value={selectedYearId ?? undefined} onValueChange={setSelectedYearId}>
                <SelectTrigger className="h-11 w-auto gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-soft hover:bg-accent">
                  <CalendarDays className="h-4 w-4 text-pastel-blue-foreground" strokeWidth={1.75} />
                  <SelectValue placeholder={t("topbar.academic_year_placeholder")} />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.label}
                      {y.is_active ? ` · ${t("topbar.year_active_suffix")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {trialDaysLeft !== null && (
            <div
              className={`hidden items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium shadow-soft md:flex ${
                trialDaysLeft <= 7
                  ? "bg-destructive/10 text-destructive"
                  : "bg-pastel-yellow text-pastel-yellow-foreground"
              }`}
              title={t("topbar.trial_period_title")}
            >
              <Clock className="h-3.5 w-3.5" />
              {trialDaysLeft === 0
                ? t("topbar.trial_ends_today")
                : t("topbar.trial_days", { count: trialDaysLeft })}
            </div>
          )}
          <TopbarConnectivity variant="desktop" />
          {profile?.role !== "STUDENT" && (
          <Link
            to="/chat"
            aria-label={t("topbar.chat_aria")}
            className="relative flex h-11 w-11 items-center justify-center rounded-full bg-card text-foreground shadow-soft transition-[var(--transition-smooth)] hover:bg-accent"
          >
            <MessageSquare className="h-5 w-5" strokeWidth={1.75} />
            {unreadMessagesCount > 0 && (
              <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-destructive ring-2 ring-card" />
            )}
          </Link>
          )}
          <Link
            to="/notificacoes"
            aria-label={t("topbar.notifications_aria")}
            className="relative flex h-11 w-11 items-center justify-center rounded-full bg-card text-foreground shadow-soft transition-[var(--transition-smooth)] hover:bg-accent"
          >
            <Bell className="h-5 w-5" strokeWidth={1.75} />
            {unreadCount > 0 && (
              <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-destructive ring-2 ring-card" />
            )}
          </Link>
          <Link to="/perfil" className="flex items-center gap-3 pl-2 transition-opacity hover:opacity-80">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-foreground">{displayName || "—"}</p>
              {displayRole && <p className="text-xs text-muted-foreground">{displayRole}</p>}
            </div>
            <div className="relative">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="h-11 w-11 rounded-full object-cover shadow-soft"
                />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-lilac text-sm font-bold text-pastel-lilac-foreground shadow-soft">
                  {initialsOf(displayName)}
                </div>
              )}
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card bg-success" />
            </div>
          </Link>
        </div>
      </div>
    </header>
  );
};
