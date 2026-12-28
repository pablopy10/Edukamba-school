/**
 * Chamada típica: Supabase Database Webhook (INSERT em public.notifications → Edge Function).
 * Segredos: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY (REST API Key do painel OneSignal).
 * Opcional: NOTIFICATIONS_PUSH_WEBHOOK_SECRET — se definido, o webhook deve enviar o cabeçalho
 *   x-notification-push-secret com o mesmo valor (além ou em substituição da verificação por service role).
 * O External ID na app corresponde ao user id Supabase (recipient_id).
 * Respeita notification_preferences.channel = user_push (omitir push se disabled).
 * O email é pedido só pelo trigger da BD, em `notifications-email`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  claimNotificationDelivery,
  releaseNotificationDelivery,
} from "../_shared/notificationDelivery.ts";

const USER_PUSH_CHANNEL = "user_push";
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const pad = parts[1].length % 4;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/") + (pad ? "=".repeat(4 - pad) : "");
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
}

function authorizeNotificationsPush(req: Request): boolean {
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const shared = Deno.env.get("NOTIFICATIONS_PUSH_WEBHOOK_SECRET");
  const apikey = req.headers.get("apikey")?.trim();
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();

  if (shared) {
    const h = req.headers.get("x-notification-push-secret")?.trim();
    if (h === shared) return true;
  }

  if (serviceRole && (apikey === serviceRole || auth === serviceRole)) return true;
  if (anonKey && (apikey === anonKey || auth === anonKey)) return true;

  // Aceita JWT assinado pelo Supabase (service_role ou anon — o webhook DB usa chave interna)
  const token = auth ?? apikey ?? "";
  if (token) {
    const payload = decodeJwtPayload(token);
    if (payload && payload["iss"] === "supabase") return true;
  }

  return false;
}

interface WebhookPayload {
  type?: string;
  table?: string;
  schema?: string;
  record?: NotificationRow;
  old_record?: unknown;
}

interface NotificationRow {
  id?: string;
  recipient_id?: string;
  title?: string;
  description?: string | null;
  link?: string | null;
  category?: string | null;
  school_id?: string | null;
  delivery_email?: string | null;
}

/** Normaliza link da BD para path SPA relativo (`/presencas`) e rewrite legado `/pagamentos`. */
function resolveNotificationSpaPath(link: string | null | undefined): string | null {
  if (!link) return null;
  const raw = link.trim();
  if (!raw) return null;

  const rewriteLegacy = (path: string): string => {
    const [pathname, query = ""] = path.split("?");
    const q = query ? `?${query}` : "";
    if (pathname === "/pagamentos" || pathname === "/pagamentos/") return `/propinas${q}`;
    if (pathname === "/eventos" && /(?:^|&)tab=pagamentos(?:&|$)/.test(query)) {
      const nextQ = query
        .split("&")
        .map((p) => (p === "tab=pagamentos" ? "tab=cobrancas" : p))
        .filter(Boolean)
        .join("&");
      return `/eventos${nextQ ? `?${nextQ}` : ""}`;
    }
    return path.startsWith("/") ? path : `/${path}`;
  };

  const canonicalize = (path: string): string => {
    const trimmed = path.trim();
    const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    if (withSlash.startsWith("/app-open")) {
      try {
        const u = new URL(withSlash, "https://www.edukamba.com");
        const nested = u.searchParams.get("path");
        if (nested) return canonicalize(nested);
      } catch {
        /* fall through */
      }
    }
    return rewriteLegacy(withSlash);
  };

  if (raw.startsWith("/") && !/^\/\/[^/]/.test(raw)) {
    return canonicalize(raw);
  }

  try {
    const u = new URL(raw);
    let path: string | null = null;
    if (u.protocol === "edukamba:") {
      path = "/" + (u.host + u.pathname).replace(/^\/+/, "");
      if (u.search) path += u.search;
    } else if (u.hostname.includes("edukamba")) {
      path = (u.pathname || "/dashboard") + (u.search || "");
    } else {
      return null;
    }
    return canonicalize(path);
  } catch {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) return canonicalize(raw);
    return null;
  }
}

function extractRecord(body: unknown): NotificationRow | null {
  if (!body || typeof body !== "object") return null;
  const o = body as WebhookPayload & NotificationRow;

  if (o.table != null && o.table !== "notifications") return null;
  // INSERT e UPDATE de conteúdo (upsert); mark-as-read é filtrado no trigger da BD
  if (o.type != null) {
    const t = String(o.type).toUpperCase();
    if (t !== "INSERT" && t !== "UPDATE") return null;
  }

  const fromWebhook = o.record;
  if (fromWebhook && typeof fromWebhook === "object") return fromWebhook as NotificationRow;

  if (typeof o.recipient_id === "string" && typeof o.title === "string") {
    return {
      id: o.id,
      recipient_id: o.recipient_id,
      title: o.title,
      description: o.description ?? null,
      link: o.link ?? null,
      category: o.category ?? null,
      school_id: typeof o["school_id"] === "string" ? o["school_id"] as string : null,
    };
  }

  return null;
}

Deno.serve(async (req) => {
  let claimedPushId: string | null = null;
  let claimedPushAdmin: ReturnType<typeof createClient> | null = null;
  try {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!authorizeNotificationsPush(req)) {
    console.error("notifications-push: autorização falhou");
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const record = extractRecord(body);
  if (!record) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const recipientId = record.recipient_id?.trim();
  const title = record.title?.trim();
  const id = record.id;
  const deliveryEmail = record.delivery_email?.trim() || null;
  if (!recipientId || !title) {
    return new Response(JSON.stringify({ error: "recipient_id e title são obrigatórios" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  // Linha só para email CTA da escola — sem push. O trigger já chama notifications-email.
  if (deliveryEmail) {
    return new Response(JSON.stringify({ ok: true, skipped: "delivery_email_only" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  let subscriptionIds: string[] = [];
  const admin = supabaseUrl && serviceRole ? createClient(supabaseUrl, serviceRole) : null;
  const payloadType = String((body as { type?: string }).type ?? "INSERT").toUpperCase();
  const claimPush = payloadType !== "UPDATE";

  if (admin) {
    const { data: pushPref, error: prefErr } = await admin
      .from("notification_preferences")
      .select("enabled")
      .eq("user_id", recipientId)
      .eq("channel", USER_PUSH_CHANNEL)
      .maybeSingle();

    if (!prefErr && pushPref?.enabled === false) {
      return new Response(JSON.stringify({ ok: true, skipped: "push_disabled" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (claimPush) {
      const claimed = await claimNotificationDelivery(admin, id, "push");
      if (!claimed) {
        return new Response(JSON.stringify({ ok: true, skipped: "push_already_delivered" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      claimedPushId = id ?? null;
      claimedPushAdmin = admin;
    }

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("onesignal_subscription_id")
      .eq("user_id", recipientId);
    subscriptionIds = (subs ?? [])
      .map((s: { onesignal_subscription_id: string }) => s.onesignal_subscription_id)
      .filter(Boolean);
  }

  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const restKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!appId || !restKey) {
    if (admin && claimPush) {
      await releaseNotificationDelivery(admin, id, "push");
      claimedPushId = null;
    }
    console.error("notifications-push: em falta ONESIGNAL_APP_ID ou ONESIGNAL_REST_API_KEY");
    return new Response(JSON.stringify({ error: "Servidor mal configurado" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const description = (record.description ?? "").trim();
  const bodyText = description.length > 0 ? description : title;
  const spaPath = resolveNotificationSpaPath(record.link);

  // Logo URL: built from APP_URL secret (e.g. https://edukamba.app)
  const appUrl = Deno.env.get("APP_URL")?.replace(/\/$/, "") ?? null;
  const logoUrl = appUrl ? `${appUrl}/edukamba-logo.png` : null;

  const basePayload: Record<string, unknown> = {
    app_id: appId,
    // O OneSignal escolhe o texto pela língua do dispositivo e recorre a «en»: o título é sempre o da BD.
    headings: { en: title, pt: title, fr: title },
    contents: { en: bodyText, pt: bodyText, fr: bodyText },
    data: {
      ...(id ? { notification_id: id } : {}),
      ...(record.category ? { category: record.category } : {}),
      // Path relativo canónico para o clique in-app (web/PWA/nativo).
      ...(spaPath ? { link: spaPath } : {}),
    },
    // Android nativo
    small_icon: "ic_stat_onesignal_default",
    ...(logoUrl ? { large_icon: logoUrl } : {}),
    ...(logoUrl ? { ios_attachments: { logo: logoUrl } } : {}),
    // PWA / Chrome web push
    ...(logoUrl ? { chrome_web_icon: logoUrl } : {}),
  };

  // Cold start: URL absoluta abre browser/PWA; app_url abre Capacitor via custom scheme.
  if (spaPath && appUrl) {
    const absolute = `${appUrl}${spaPath}`;
    basePayload.url = absolute;
    basePayload.web_url = absolute;
    basePayload.app_url = `edukamba://${spaPath.replace(/^\//, "")}`;
  }

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const validSubscriptionIds = subscriptionIds.filter((subId) => uuidRe.test(subId));

  const postOneSignal = async (targeting: Record<string, unknown>) => {
    const osRes = await fetch("https://api.onesignal.com/notifications?c=push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Key ${restKey}`,
      },
      body: JSON.stringify({ ...basePayload, ...targeting }),
    });
    const osText = await osRes.text();
    let osJson: Record<string, unknown> = {};
    try {
      osJson = osText ? JSON.parse(osText) as Record<string, unknown> : {};
    } catch {
      osJson = { raw: osText };
    }
    return { osRes, osText, osJson };
  };

  const messageIdOf = (osJson: Record<string, unknown>) =>
    typeof osJson.id === "string" && osJson.id.trim() ? osJson.id.trim() : null;

  const invalidIdsOf = (osJson: Record<string, unknown>) => {
    const errObj = osJson.errors && typeof osJson.errors === "object" && !Array.isArray(osJson.errors)
      ? osJson.errors as Record<string, unknown>
      : null;
    return [errObj?.invalid_player_ids, errObj?.invalid_subscription_ids]
      .flatMap((v) => (Array.isArray(v) ? v.map(String) : []));
  };

  // O utilizador subscrito fica ligado ao External ID. IDs gravados na BD podem estar velhos.
  let sent = await postOneSignal({
    include_aliases: { external_id: [recipientId] },
    target_channel: "push",
  });
  let messageId = messageIdOf(sent.osJson);

  if ((!sent.osRes.ok || !messageId) && validSubscriptionIds.length > 0) {
    console.warn(
      "notifications-push: External ID sem entrega, a tentar subscription IDs",
      recipientId,
      sent.osText,
    );
    sent = await postOneSignal({ include_subscription_ids: validSubscriptionIds });
    messageId = messageIdOf(sent.osJson);
  }

  const invalidSubs = invalidIdsOf(sent.osJson);
  if (admin && invalidSubs.length > 0) {
    await admin.from("push_subscriptions").delete().in("onesignal_subscription_id", invalidSubs);
  }

  if (!sent.osRes.ok || !messageId) {
    if (admin && claimPush) {
      await releaseNotificationDelivery(admin, id, "push");
      claimedPushId = null;
    }
    console.error("notifications-push: OneSignal não criou a mensagem", sent.osRes.status, sent.osText);
    return new Response(
      JSON.stringify({
        ok: false,
        warning: sent.osRes.ok ? "no_subscribed_devices" : "OneSignal recusou",
        status: sent.osRes.status,
        detail: sent.osJson,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  const recipients = typeof sent.osJson.recipients === "number" ? sent.osJson.recipients : null;

  claimedPushId = null;
  return new Response(
    JSON.stringify({
      ok: true,
      onesignal_id: messageId,
      recipients,
      onesignal: sent.osJson,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
  } catch (err) {
    if (claimedPushAdmin && claimedPushId) {
      await releaseNotificationDelivery(claimedPushAdmin, claimedPushId, "push");
    }
    console.error("notifications-push: erro inesperado", err);
    return new Response(
      JSON.stringify({ error: "Erro interno", detail: String(err) }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }
});
