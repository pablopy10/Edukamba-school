export type WebsiteTemplateId =
  | "modern-academy"
  | "classic-prestige"
  | "kids-vibrant"
  | "tech-future"
  | "editorial-minimal";

export type WebsiteStat = { label: string; value: string };
export type WebsiteGalleryItem = { url: string; caption?: string; category?: string };
export type WebsiteTestimonial = {
  parent_name: string;
  student_grade?: string;
  quote: string;
  avatar_url?: string;
};
export type WebsiteFaq = { question: string; answer: string };
export type WebsiteContactInfo = {
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  province?: string;
  municipality?: string;
  google_maps_embed_url?: string;
  working_hours?: string;
};
export type WebsiteSocialLinks = {
  facebook?: string;
  instagram?: string;
  youtube?: string;
  linkedin?: string;
};
export type WebsiteDirectorQuote = {
  name?: string;
  role?: string;
  photo_url?: string;
  quote?: string;
};
export type WebsiteSeoMeta = {
  title?: string;
  description?: string;
  og_image_url?: string;
};

export type SchoolWebsiteContent = {
  id?: string;
  school_id?: string;
  slug: string;
  is_published: boolean;
  template_id: WebsiteTemplateId;
  primary_color: string | null;
  secondary_color: string | null;
  font_pair: string | null;
  hero_title: string | null;
  hero_subtitle: string | null;
  hero_badge: string | null;
  hero_media_url: string | null;
  hero_cta_text: string | null;
  about_title: string | null;
  about_description: string | null;
  mission: string | null;
  vision: string | null;
  values: unknown;
  director_quote: WebsiteDirectorQuote | unknown;
  stats: WebsiteStat[] | unknown;
  gallery: WebsiteGalleryItem[] | unknown;
  testimonials: WebsiteTestimonial[] | unknown;
  faq: WebsiteFaq[] | unknown;
  contact_info: WebsiteContactInfo | unknown;
  social_links: WebsiteSocialLinks | unknown;
  seo_meta: WebsiteSeoMeta | unknown;
  auto_whatsapp_reply: boolean;
  whatsapp_welcome_template: string | null;
  custom_domain?: string | null;
  domain_verified?: boolean;
  domain_verification_data?: unknown;
  domain_last_checked_at?: string | null;
};

export type SchoolWebsiteOffering = {
  id: string;
  name: string;
  type: string | null;
  description: string | null;
};

export type SchoolWebsiteNews = {
  id: string;
  title: string;
  event_date: string;
  description: string | null;
  location: string | null;
};

export type SchoolWebsiteSchool = {
  id: string;
  name: string;
  logo_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  address: string | null;
  nif: string | null;
};

export type SchoolWebsitePayload = {
  website: SchoolWebsiteContent;
  school: SchoolWebsiteSchool;
  offerings: SchoolWebsiteOffering[];
  news: SchoolWebsiteNews[];
};

export const TEMPLATE_OPTIONS: {
  id: WebsiteTemplateId;
  label: string;
  blurb: string;
}[] = [
  {
    id: "modern-academy",
    label: "Modern Academy",
    blurb: "Moderno & executivo — colégio internacional",
  },
  {
    id: "classic-prestige",
    label: "Classic Prestige",
    blurb: "Clássico & institucional — tradição académica",
  },
  {
    id: "kids-vibrant",
    label: "Kids Vibrant",
    blurb: "Criativo & acolhedor — creche e primário",
  },
  {
    id: "tech-future",
    label: "Tech Future",
    blurb: "Inovação & STEM — ensino técnico",
  },
  {
    id: "editorial-minimal",
    label: "Editorial Minimal",
    blurb: "Minimalista — clareza e conversão",
  },
];

export function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function asObject<T extends Record<string, unknown>>(value: unknown): T {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as T) : ({} as T);
}

export function whatsappLink(phone: string | undefined, text?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 8) return null;
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${digits}${q}`;
}
