import { supabase } from "@/integrations/supabase/client";

type EdgeBody = { ok?: boolean; error?: string };

/**
 * Altera a palavra-passe de login (Supabase Auth) de outro utilizador.
 * Orquestrado pela Edge Function `admin-update-user-password` com JWT do utilizador staff.
 */
export async function invokeAdminUpdateUserPassword(
  userId: string,
  password: string,
): Promise<{ ok: boolean; message?: string }> {
  const id = userId.trim();
  if (!id || password.length < 6) {
    return { ok: false, message: "Palavra-passe ou utilizador inválido." };
  }

  const { data, error } = await supabase.functions.invoke("admin-update-user-password", {
    body: { user_id: id, password },
  });
  if (error) return { ok: false, message: error.message };

  const body = (data ?? {}) as EdgeBody;
  if (typeof body.error === "string") return { ok: false, message: body.error };
  if (body.ok === true) return { ok: true };
  return { ok: false, message: "Resposta inválida do servidor." };
}
