export const ROOT_DOMAIN = (import.meta.env.VITE_ROOT_DOMAIN as string | undefined)?.trim() || "edukamba.ao";

/** Endereços da aplicação. edukamba.com é o domínio público; edukamba.ao continua a servir a app e os subdomínios das escolas. */
export const PLATFORM_ROOTS = ["edukamba.ao", "edukamba.com"] as const;

export const APP_ORIGIN =
  (import.meta.env.VITE_APP_ORIGIN as string | undefined)?.trim() ||
  (typeof window !== "undefined" ? window.location.origin : `https://${ROOT_DOMAIN}`);

export const VERCEL_A_IP = "76.76.21.21";
export const VERCEL_CNAME = "cname.vercel-dns.com";

const RESERVED_LABELS = new Set([
  "www",
  "app",
  "api",
  "admin",
  "super",
  "mail",
  "smtp",
  "ftp",
  "cdn",
  "static",
  "status",
]);

export type DnsInstruction = {
  type: "A" | "CNAME" | "TXT";
  name: string;
  value: string;
  note?: string;
};

export function sanitizeDomain(raw: string): string | null {
  let d = raw.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, "");
  d = d.replace(/\/.*$/, "");
  d = d.replace(/:\d+$/, "");
  d = d.replace(/^\.+|\.+$/g, "");
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d)) {
    return null;
  }
  return d;
}

export function platformRoots(root = ROOT_DOMAIN): string[] {
  return [...new Set([root.toLowerCase(), ...PLATFORM_ROOTS])];
}

export function isPlatformSubdomain(domain: string, root = ROOT_DOMAIN): boolean {
  const d = domain.toLowerCase();
  return platformRoots(root).some((name) => d === name || d === `www.${name}` || d.endsWith(`.${name}`));
}

export function isReservedDomain(domain: string, root = ROOT_DOMAIN): boolean {
  if (isPlatformSubdomain(domain, root)) return true;
  const labels = domain.split(".");
  if (labels.some((l) => RESERVED_LABELS.has(l))) {
    // allow normal words in custom domains except blocking edukamba subdomains already handled
    if (domain.endsWith(`.${root}`) || domain === root) return true;
  }
  return false;
}

/** Apex = two labels for common TLDs, or 3 for co.ao / com.br style. */
export function isApexDomain(domain: string): boolean {
  const parts = domain.split(".");
  if (parts.length === 2) return true;
  if (parts.length === 3 && ["co", "com", "org", "net", "edu", "gov"].includes(parts[1])) return true;
  return false;
}

export function freeSubdomainUrl(slug: string, root = ROOT_DOMAIN): string {
  return `https://${slug}.${root}`;
}

export function buildDnsInstructions(
  domain: string,
  verificationData?: { txt?: { type?: string; name?: string; value?: string } | null } | null,
): DnsInstruction[] {
  const rows: DnsInstruction[] = [];
  if (isApexDomain(domain)) {
    rows.push({ type: "A", name: "@", value: VERCEL_A_IP, note: "Domínio raiz" });
    rows.push({ type: "CNAME", name: "www", value: VERCEL_CNAME, note: "Variante www" });
  } else {
    const host = domain.split(".")[0] || "@";
    rows.push({ type: "CNAME", name: host, value: VERCEL_CNAME, note: "Subdomínio" });
  }

  const txt = verificationData?.txt;
  if (txt?.value) {
    rows.push({
      type: "TXT",
      name: txt.name || "_vercel",
      value: txt.value,
      note: "Verificação de propriedade (Vercel)",
    });
  }
  return rows;
}

export function parseHost(hostname?: string): string {
  const h = (hostname || (typeof window !== "undefined" ? window.location.hostname : "")).toLowerCase();
  return h.replace(/:\d+$/, "").replace(/^\.+|\.+$/g, "");
}

export function isAppPrimaryHost(host: string, root = ROOT_DOMAIN): boolean {
  const h = host.toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "127.0.0.1" || h === "[::1]") return true;
  if (h.endsWith(".vercel.app")) return true;
  return platformRoots(root).some((name) => h === name || h === `www.${name}` || h === `app.${name}`);
}

export function slugFromPlatformHost(host: string, root = ROOT_DOMAIN): string | null {
  const h = host.toLowerCase();
  const suffix = `.${root.toLowerCase()}`;
  if (!h.endsWith(suffix)) return null;
  if (h === root || h === `www.${root}`) return null;
  const slug = h.slice(0, -suffix.length);
  if (!slug || slug.includes(".") || RESERVED_LABELS.has(slug)) return null;
  return slug;
}

export function portalLoginUrl(): string {
  const origin = APP_ORIGIN.replace(/\/$/, "");
  return `${origin}/auth?tab=login`;
}
