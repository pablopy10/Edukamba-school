import { supabase } from "@/integrations/supabase/client";
import { TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";

/** Campos do perfil da sessão usados no arranque da app. */
export type SessionProfile = {
  role: string | null;
  school_id: string | null;
  support_context_school_id: string | null;
  active_school_id: string | null;
  full_name: string | null;
  phone: string | null;
  language: string | null;
  is_active: boolean | null;
};

const SESSION_PROFILE_SELECT =
  "role, school_id, support_context_school_id, active_school_id, full_name, phone, language, is_active";

let cachedUserId: string | null = null;
let cachedProfile: SessionProfile | null = null;
let inflightUserId: string | null = null;
let inflight: Promise<SessionProfile | null> | null = null;

export function invalidateSessionProfile(userId?: string): void {
  if (userId && cachedUserId && cachedUserId !== userId) return;
  cachedUserId = null;
  cachedProfile = null;
  if (!userId || inflightUserId === userId) {
    inflightUserId = null;
    inflight = null;
  }
}

export function peekSessionProfile(userId: string): SessionProfile | null {
  if (cachedUserId !== userId) return null;
  return cachedProfile;
}

/**
 * Um único GET `profiles` por sessão, partilhado pelos providers do arranque.
 * Pedidos concorrentes esperam o mesmo promise.
 */
export function fetchSessionProfile(
  userId: string,
  opts?: { force?: boolean },
): Promise<SessionProfile | null> {
  if (!opts?.force && cachedUserId === userId) {
    return Promise.resolve(cachedProfile);
  }
  if (inflight && inflightUserId === userId) {
    return inflight;
  }

  inflightUserId = userId;
  inflight = (async () => {
    let { data, error } = await supabase
      .from("profiles")
      .select(SESSION_PROFILE_SELECT)
      .eq("id", userId)
      .maybeSingle();
    if (error && /active_school_id/i.test(error.message)) {
      const fallback = await supabase
        .from("profiles")
        .select("role, school_id, support_context_school_id, full_name, phone, language, is_active")
        .eq("id", userId)
        .maybeSingle();
      data = fallback.data
        ? { ...fallback.data, active_school_id: fallback.data.school_id }
        : null;
      error = fallback.error;
    }
    if (error) {
      inflightUserId = null;
      inflight = null;
      throw error;
    }
    const profile = (data ?? null) as SessionProfile | null;
    cachedUserId = userId;
    cachedProfile = profile;
    inflightUserId = null;
    inflight = null;
    return profile;
  })();

  return inflight;
}

if (typeof window !== "undefined") {
  window.addEventListener(TENANT_CHANGED_EVENT, () => {
    invalidateSessionProfile();
  });
}
