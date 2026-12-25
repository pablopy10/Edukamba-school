/**
 * register-push-token — Regista um token APNs/FCM no OneSignal associado ao utilizador.
 * Chamado pela app nativa após obter o token de @capacitor/push-notifications.
 *
 * Auth: JWT de utilizador autenticado (não service_role).
 * Body: { token: string, platform: "ios" | "android" }
 * Segredos: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return corsJson({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const onesignalAppId = Deno.env.get("ONESIGNAL_APP_ID");
  const onesignalRestKey = Deno.env.get("ONESIGNAL_REST_API_KEY");

  if (!supabaseUrl || !supabaseAnonKey || !serviceRole) {
    return corsJson({ error: "Servidor mal configurado" }, 500);
  }
  if (!onesignalAppId || !onesignalRestKey) {
    console.warn("register-push-token: ONESIGNAL_APP_ID ou ONESIGNAL_REST_API_KEY não configurados");
    return corsJson({ ok: true, skipped: "onesignal_not_configured" });
  }

  // Autenticar utilizador
  const authHeader = req.headers.get("authorization") ?? "";
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authErr } = await userClient.auth.getUser();
  if (authErr || !user) {
    return corsJson({ error: "Não autenticado" }, 401);
  }

  let body: { token: string; platform: "ios" | "android" };
  try {
    body = await req.json();
  } catch {
    return corsJson({ error: "JSON inválido" }, 400);
  }

  const { token, platform } = body;
  if (!token || !platform) {
    return corsJson({ error: "token e platform são obrigatórios" }, 400);
  }

  // Registar token no OneSignal via User Model API (v2)
  const subscriptionType = platform === "ios" ? "iOSPush" : "AndroidPush";

  const osPayload = {
    identity: { external_id: user.id },
    subscriptions: [
      {
        type: subscriptionType,
        token,
        enabled: true,
      },
    ],
  };

  const osRes = await fetch(`https://api.onesignal.com/apps/${onesignalAppId}/users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${onesignalRestKey}`,
    },
    body: JSON.stringify(osPayload),
  });

  if (!osRes.ok) {
    const osText = await osRes.text();
    console.error("register-push-token: OneSignal rejeitou", osRes.status, osText);
    return corsJson({ ok: false, warning: "OneSignal recusou", status: osRes.status });
  }

  console.log(`register-push-token: token ${platform} registado para user ${user.id}`);
  return corsJson({ ok: true });
});
