/**
 * Actualiza a palavra-passe de login (auth.users) pelo painel escolar.
 * Chamador: staff da mesma escola (ADMIN/SUPER_ADMIN/DIRECTOR/SECRETARY/… sem TEACHER/PARENT/STUDENT).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function corsJson(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const CALLER_ALLOWED = new Set([
  "ADMIN",
  "SUPER_ADMIN",
  "DIRECTOR",
  "SECRETARY",
  "TREASURER",
  "LIBRARIAN",
  "STOCK_MANAGER",
  "RECEPTIONIST",
]);

const MIN_PASSWORD = 6;
const MAX_PASSWORD = 72;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return corsJson({ error: "Method not allowed" }, 405);

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return corsJson({ error: "Missing authorization" }, 401);

    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData.user) return corsJson({ error: "Unauthorized" }, 401);

    const body = (await req.json()) as { user_id?: string; password?: string };
    const targetUserId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!targetUserId) return corsJson({ error: "user_id é obrigatório" }, 400);
    if (password.length < MIN_PASSWORD) {
      return corsJson({ error: "A palavra-passe deve ter pelo menos 6 caracteres" }, 400);
    }
    if (password.length > MAX_PASSWORD) {
      return corsJson({ error: "A palavra-passe não pode exceder 72 caracteres" }, 400);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    let { data: caller, error: cErr } = await admin
      .from("profiles")
      .select("role, school_id, support_context_school_id, active_school_id")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (cErr && /active_school_id/i.test(cErr.message ?? "")) {
      const fallback = await admin
        .from("profiles")
        .select("role, school_id, support_context_school_id")
        .eq("id", authData.user.id)
        .maybeSingle();
      caller = fallback.data;
      cErr = fallback.error;
    }

    if (cErr || !caller?.role) return corsJson({ error: "Perfil inválido" }, 403);

    const callerRole = caller.role as string;
    if (!CALLER_ALLOWED.has(callerRole)) {
      return corsJson({ error: "Sem permissão para alterar palavras-passe" }, 403);
    }

    const { data: target, error: tErr } = await admin
      .from("profiles")
      .select("id, school_id, role")
      .eq("id", targetUserId)
      .maybeSingle();

    if (tErr || !target?.id) return corsJson({ error: "Utilizador não encontrado" }, 404);

    const targetRole = target.role as string | null;

    if (callerRole !== "SUPER_ADMIN") {
      const { data: rpcSchoolId } = await userClient.rpc("get_my_school");
      const callerSchoolId =
        (typeof rpcSchoolId === "string" && rpcSchoolId.length > 0 ? rpcSchoolId : null) ||
        (caller.role === "SUPER_ADMIN" && caller.support_context_school_id) ||
        caller.active_school_id ||
        caller.school_id;
      if (!callerSchoolId || callerSchoolId !== target.school_id) {
        return corsJson({ error: "Apenas utilizadores da mesma escola" }, 403);
      }
    }

    if (targetRole === "SUPER_ADMIN" && callerRole !== "SUPER_ADMIN") {
      return corsJson({ error: "Não pode alterar este utilizador" }, 403);
    }

    const { error: updAuthErr } = await admin.auth.admin.updateUserById(targetUserId, { password });
    if (updAuthErr) {
      console.error("admin-update-user-password auth", updAuthErr);
      return corsJson({ error: updAuthErr.message }, 400);
    }

    return corsJson({ ok: true });
  } catch (e) {
    console.error("admin-update-user-password", e);
    return corsJson({ error: (e as Error).message }, 500);
  }
});
