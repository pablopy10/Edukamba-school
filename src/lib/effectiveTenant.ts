import { supabase } from "@/integrations/supabase/client";

/**
 * Escola em que as operações devem aplicar-se por sessão:
 * SUPER_ADMIN em modo suporte usa `support_context_school_id`;
 * caso contrário o campus activo (`active_school_id`) e, em último caso, `school_id`.
 * Equivale a `get_my_school()` no servidor.
 */
export type ProfileEffectiveSchoolPick = {
  school_id?: string | null;
  support_context_school_id?: string | null;
  active_school_id?: string | null;
};

export const SESSION_TENANT_PROFILE_SELECT =
  "school_id, support_context_school_id, active_school_id";

export function effectiveSchoolIdFromProfile(
  profile: ProfileEffectiveSchoolPick | null | undefined,
): string | null {
  if (!profile) return null;
  const sid =
    profile.support_context_school_id ??
    profile.active_school_id ??
    profile.school_id ??
    null;
  return sid && sid.length > 0 ? sid : null;
}

function isMissingCampusColumn(message: string | undefined): boolean {
  return !!message && /active_school_id/i.test(message);
}

/** Lê o perfil da sessão, com fallback se a coluna de campus ainda não existir. */
export async function fetchOwnTenantProfile(
  userId: string,
  extraColumns = "",
): Promise<(ProfileEffectiveSchoolPick & Record<string, any>) | null> {
  const extra = extraColumns.trim() ? `, ${extraColumns.trim()}` : "";
  const withCampus = `school_id, support_context_school_id, active_school_id${extra}`;
  const withoutCampus = `school_id, support_context_school_id${extra}`;
  const first = await supabase.from("profiles").select(withCampus).eq("id", userId).maybeSingle();
  if (!first.error) {
    return (first.data ?? null) as (ProfileEffectiveSchoolPick & Record<string, any>) | null;
  }
  if (!isMissingCampusColumn(first.error.message)) throw first.error;
  const second = await supabase.from("profiles").select(withoutCampus).eq("id", userId).maybeSingle();
  if (second.error) throw second.error;
  return (second.data ?? null) as (ProfileEffectiveSchoolPick & Record<string, any>) | null;
}

/** Escola efectiva da sessão autenticada (RLS / get_my_school). */
export async function fetchMySchoolId(): Promise<string | null> {
  const { data, error } = await supabase.rpc("get_my_school");
  if (!error) {
    return typeof data === "string" && data.length > 0 ? data : null;
  }
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return null;
  const profile = await fetchOwnTenantProfile(uid);
  return effectiveSchoolIdFromProfile(profile);
}
