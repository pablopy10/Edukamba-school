import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { fetchMySchoolId } from "@/lib/effectiveTenant";
import { resolveFileUrl } from "@/lib/r2/resolveFileUrl";
import { TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";

const DEFAULT_MANIFEST_HREF = "/manifest.webmanifest";
const DEFAULT_THEME = "#0f766e";

type SchoolBrand = {
  name: string;
  primary_color: string | null;
  logo_url: string | null;
};

function setManifestHref(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "manifest";
    document.head.appendChild(link);
  }
  link.href = href;
}

/** Manifest em blob: URLs relativas (`/`, `/pwa/...`) são inválidas — o browser exige absolutas. */
function absoluteUrl(pathOrUrl: string): string {
  return new URL(pathOrUrl, window.location.origin).href;
}

function setThemeColor(color: string) {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = color;
}

/**
 * White-label do Web App Manifest por escola activa (Blob URL).
 * Sem sessão / sem escola → manifest estático Edukamba.
 */
export function PwaManifestBridge() {
  const { user } = useAuth();
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;

    let cancelled = false;

    const revokeBlob = () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };

    const applyDefault = () => {
      revokeBlob();
      setManifestHref(DEFAULT_MANIFEST_HREF);
      setThemeColor(DEFAULT_THEME);
      const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
      if (appleTitle) appleTitle.content = "Edukamba";
    };

    const applyBrand = async () => {
      if (!user?.id) {
        applyDefault();
        return;
      }

      let schoolId: string | null = null;
      try {
        schoolId = await fetchMySchoolId();
      } catch {
        applyDefault();
        return;
      }
      if (!schoolId) {
        applyDefault();
        return;
      }

      const { data: school } = await supabase
        .from("schools")
        .select("name, primary_color, logo_url")
        .eq("id", schoolId)
        .maybeSingle();

      if (cancelled || !school?.name) {
        applyDefault();
        return;
      }

      const brand = school as SchoolBrand;
      const theme = (brand.primary_color || DEFAULT_THEME).trim() || DEFAULT_THEME;
      const shortName = brand.name.length > 12 ? brand.name.slice(0, 12) : brand.name;
      let logoSrc: string | null = null;
      if (brand.logo_url?.trim()) {
        try {
          logoSrc = await resolveFileUrl(brand.logo_url, "school-logos");
        } catch {
          logoSrc = brand.logo_url;
        }
      }
      const icons = logoSrc
        ? [
            { src: absoluteUrl(logoSrc), sizes: "192x192", type: "image/png", purpose: "any" },
            { src: absoluteUrl(logoSrc), sizes: "512x512", type: "image/png", purpose: "any" },
            { src: absoluteUrl("/pwa/icon-maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
          ]
        : [
            { src: absoluteUrl("/pwa/icon-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
            { src: absoluteUrl("/pwa/icon-512.png"), sizes: "512x512", type: "image/png", purpose: "any" },
            { src: absoluteUrl("/pwa/icon-maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
          ];

      const manifest = {
        name: brand.name,
        short_name: shortName,
        description: `${brand.name} — gestão escolar Edukamba`,
        start_url: absoluteUrl("/"),
        scope: absoluteUrl("/"),
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        theme_color: theme,
        lang: "pt",
        icons,
      };

      revokeBlob();
      const blob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
      const url = URL.createObjectURL(blob);
      blobUrlRef.current = url;
      setManifestHref(url);
      setThemeColor(theme);
      const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
      if (appleTitle) appleTitle.content = shortName;
    };

    void applyBrand();
    const onTenant = () => {
      void applyBrand();
    };
    window.addEventListener(TENANT_CHANGED_EVENT, onTenant);

    return () => {
      cancelled = true;
      window.removeEventListener(TENANT_CHANGED_EVENT, onTenant);
      revokeBlob();
    };
  }, [user?.id]);

  return null;
}
