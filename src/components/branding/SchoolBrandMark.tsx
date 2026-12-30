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

type BrandPhase = "loading" | "school-logo" | "edukamba";

type BrandCacheEntry = {
  schoolId: string;
  name: string | null;
  logoSrc: string | null;
};

type BrandCacheStore = {
  lastSchoolId: string | null;
  bySchool: Record<string, BrandCacheEntry>;
};

const BRAND_CACHE_KEY = "edukamba:school-brand-mark";

function readBrandStore(): BrandCacheStore {
  if (typeof window === "undefined") return { lastSchoolId: null, bySchool: {} };
  try {
    const raw = window.localStorage.getItem(BRAND_CACHE_KEY);
    if (!raw) return { lastSchoolId: null, bySchool: {} };
    const parsed = JSON.parse(raw) as BrandCacheStore;
    return {
      lastSchoolId: parsed.lastSchoolId ?? null,
      bySchool: parsed.bySchool && typeof parsed.bySchool === "object" ? parsed.bySchool : {},
    };
  } catch {
    return { lastSchoolId: null, bySchool: {} };
  }
}

function writeBrandEntry(entry: BrandCacheEntry): void {
  if (typeof window === "undefined") return;
  try {
    const store = readBrandStore();
    store.lastSchoolId = entry.schoolId;
    store.bySchool[entry.schoolId] = entry;
    window.localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(store));
  } catch {
    /* quota / private mode */
  }
}

function readInitialBrand(): { phase: BrandPhase; logoSrc: string | null; schoolName: string | null } {
  const store = readBrandStore();
  const cached = store.lastSchoolId ? store.bySchool[store.lastSchoolId] : null;
  if (!cached) return { phase: "loading", logoSrc: null, schoolName: null };
  if (cached.logoSrc) {
    return { phase: "school-logo", logoSrc: cached.logoSrc, schoolName: cached.name };
  }
  return { phase: "edukamba", logoSrc: null, schoolName: cached.name };
}

function preloadImage(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

export function SchoolBrandMark({ className, imgClassName, wordmarkClassName }: SchoolBrandMarkProps) {
  const [phase, setPhase] = useState<BrandPhase>(() => readInitialBrand().phase);
  const [logoSrc, setLogoSrc] = useState<string | null>(() => readInitialBrand().logoSrc);
  const [schoolName, setSchoolName] = useState<string | null>(() => readInitialBrand().schoolName);

  const applyResolved = useCallback((next: { logoSrc: string | null; schoolName: string | null }) => {
    setSchoolName(next.schoolName);
    if (next.logoSrc) {
      setLogoSrc(next.logoSrc);
      setPhase("school-logo");
      return;
    }
    setLogoSrc(null);
    setPhase("edukamba");
  }, []);

  const load = useCallback(
    async (opts?: { showPlaceholder?: boolean }) => {
      if (opts?.showPlaceholder) {
        setPhase("loading");
        setLogoSrc(null);
      }
      try {
        const schoolId = await fetchMySchoolId();
        if (!schoolId) {
          applyResolved({ logoSrc: null, schoolName: null });
          return;
        }

        const cached = readBrandStore().bySchool[schoolId];
        if (cached) {
          applyResolved({ logoSrc: cached.logoSrc, schoolName: cached.name });
        }

        const { data: school } = await supabase
          .from("schools")
          .select("name, logo_url")
          .eq("id", schoolId)
          .maybeSingle();
        const name = school?.name ?? null;
        const rawLogo = school?.logo_url?.trim() || "";
        if (!rawLogo) {
          writeBrandEntry({ schoolId, name, logoSrc: null });
          applyResolved({ logoSrc: null, schoolName: name });
          return;
        }

        let resolved: string | null = null;
        try {
          resolved = await resolveFileUrl(rawLogo, "school-logos");
        } catch {
          resolved = null;
        }
        if (!resolved) {
          writeBrandEntry({ schoolId, name, logoSrc: null });
          applyResolved({ logoSrc: null, schoolName: name });
          return;
        }

        const ok = await preloadImage(resolved);
        if (!ok) {
          writeBrandEntry({ schoolId, name, logoSrc: null });
          applyResolved({ logoSrc: null, schoolName: name });
          return;
        }

        writeBrandEntry({ schoolId, name, logoSrc: resolved });
        applyResolved({ logoSrc: resolved, schoolName: name });
      } catch {
        if (!readBrandStore().lastSchoolId) {
          applyResolved({ logoSrc: null, schoolName: null });
        }
      }
    },
    [applyResolved],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onTenant = () => {
      void load({ showPlaceholder: true });
    };
    window.addEventListener(TENANT_CHANGED_EVENT, onTenant);
    return () => window.removeEventListener(TENANT_CHANGED_EVENT, onTenant);
  }, [load]);

  if (phase === "school-logo" && logoSrc) {
    return (
      <img
        src={logoSrc}
        alt={schoolName || ""}
        className={cn("h-12 w-auto max-w-[11rem] object-contain", imgClassName, className)}
        onError={() => {
          setLogoSrc(null);
          setPhase("edukamba");
        }}
      />
    );
  }

  if (phase === "loading") {
    return (
      <span
        className={cn(
          "inline-block aspect-square h-12 w-auto animate-pulse rounded-md bg-muted",
          imgClassName,
          "w-auto",
          className,
        )}
        aria-hidden
      />
    );
  }

  return <EdukambaWordmark className={cn(wordmarkClassName, className)} />;
}
