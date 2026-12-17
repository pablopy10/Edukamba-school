/**
 * Chamada típica: Supabase Database Webhook (INSERT em public.notifications → Edge Function).
 * Segredos: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY (REST API Key do painel OneSignal).
 * Opcional: NOTIFICATIONS_PUSH_WEBHOOK_SECRET — se definido, o webhook deve enviar o cabeçalho
 *   x-notification-push-secret com o mesmo valor (além ou em substituição da verificação por service role).
 * O External ID na app corresponde ao user id Supabase (recipient_id).
 * Respeita notification_preferences.channel = user_push (omitir push se disabled).
 *
 * Para category = «evento»: após enviar o push, reencaminha o mesmo INSERT para
 * `/functions/v1/notifications-email` (service role). Isto garante envio por email mesmo
 * quando apenas o webhook do push está ligado na BD. Para projectos que já ligam dois
 * webhooks (push + email), defina SKIP_EVENT_NOTIFICATION_EMAIL_FROM_PUSH=1 nos segredos
 * das Edge Functions (evita email duplicado).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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
  const shared = Deno.env.get("NOTIFICATIONS_PUSH_WEBHOOK_SECRET");

  if (shared) {
    const h = req.headers.get("x-notification-push-secret")?.trim();
    if (h === shared) return true;
  }

  if (serviceRole) {
    const apikey = req.headers.get("apikey")?.trim();
    const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (apikey === serviceRole || auth === serviceRole) return true;
  }

  // Aceita JWT assinado pelo Supabase (service_role ou anon — o webhook DB usa chave interna)
  const authHeader = req.headers.get("authorization") ?? req.headers.get("apikey") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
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

  // Linha só para email CTA da escola — sem push (o webhook de notifications-email trata o envio).
  if (deliveryEmail) {
    const skipEmailDup = (Deno.env.get("SKIP_EVENT_NOTIFICATION_EMAIL_FROM_PUSH") ?? "").trim();
    const shouldForwardCtaEmail =
      skipEmailDup !== "1" &&
      skipEmailDup !== "true" &&
      !!supabaseUrl &&
      !!serviceRole;
    if (shouldForwardCtaEmail) {
      try {
        await fetch(`${supabaseUrl}/functions/v1/notifications-email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceRole}`,
            apikey: serviceRole,
          },
          body: JSON.stringify({
            type: "INSERT",
            table: "notifications",
            record: {
              id,
              recipient_id: recipientId,
              title,
              description: record.description ?? null,
              link: record.link ?? null,
              category: record.category,
              school_id: record.school_id ?? null,
              delivery_email: deliveryEmail,
            },
          }),
        });
      } catch (e) {
        console.error("notifications-push: forward CTA email falhou", e);
      }
    }
    return new Response(JSON.stringify({ ok: true, skipped: "delivery_email_only" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  let subscriptionIds: string[] = [];
  const admin = supabaseUrl && serviceRole ? createClient(supabaseUrl, serviceRole) : null;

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

  const payload: Record<string, unknown> = {
    app_id: appId,
    // Dispositivos registados no Supabase; sem registo, recorre ao External ID (= auth user id).
    ...(subscriptionIds.length > 0
      ? { include_subscription_ids: subscriptionIds }
      : { include_aliases: { external_id: [recipientId] }, target_channel: "push" }),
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
    payload.url = absolute;
    payload.web_url = absolute;
    payload.app_url = `edukamba://${spaPath.replace(/^\//, "")}`;
  }

  const osRes = await fetch("https://api.onesignal.com/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${restKey}`,
    },
    body: JSON.stringify(payload),
  });

  const osText = await osRes.text();
  let osJson: Record<string, unknown> = {};
  try {
    osJson = osText ? JSON.parse(osText) as Record<string, unknown> : {};
  } catch {
    osJson = { raw: osText };
  }

  if (!osRes.ok) {
    console.error("notifications-push: OneSignal rejeitou", osRes.status, osText);
    // Retorna 200 para o webhook não retentar; o erro fica nos logs
    return new Response(
      JSON.stringify({ ok: false, warning: "OneSignal recusou", status: osRes.status, detail: osJson }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  // Subscrições que o OneSignal já não reconhece (app removida, permissão revogada).
  const errObj = osJson.errors && typeof osJson.errors === "object" && !Array.isArray(osJson.errors)
    ? osJson.errors as Record<string, unknown>
    : null;
  const invalidSubs = [errObj?.invalid_player_ids, errObj?.invalid_subscription_ids]
    .flatMap((v) => (Array.isArray(v) ? v.map(String) : []));
  if (admin && invalidSubs.length > 0) {
    await admin.from("push_subscriptions").delete().in("onesignal_subscription_id", invalidSubs);
  }

  const recipients = typeof osJson.recipients === "number" ? osJson.recipients : null;
  const osErrors = Array.isArray(osJson.errors) ? osJson.errors.map(String) : [];
  // `invalid_aliases`: o external_id não existe no OneSignal (utilizador nunca subscreveu).
  const hasInvalidAliases =
    !!osJson.errors && typeof osJson.errors === "object" && !Array.isArray(osJson.errors) &&
    "invalid_aliases" in (osJson.errors as Record<string, unknown>);
  const allSubsInvalid = subscriptionIds.length > 0 && invalidSubs.length >= subscriptionIds.length;
  const noSubscribedDevices =
    recipients === 0 ||
    hasInvalidAliases ||
    allSubsInvalid ||
    osErrors.some((e) => /not subscribed|no subscribed/i.test(e));
  if (noSubscribedDevices) {
    console.warn(
      "notifications-push: sem dispositivos subscritos para external_id",
      recipientId,
      osText,
    );
  }

  /** Email de calendário escolar mesmo sem webhook dedicado em `notifications`. */
  const cat = (record.category ?? "").trim().toLowerCase();
  const skipEmailDup = (Deno.env.get("SKIP_EVENT_NOTIFICATION_EMAIL_FROM_PUSH") ?? "").trim();
  const shouldForwardCalendarEmail =
    cat === "evento" && skipEmailDup !== "1" && skipEmailDup !== "true" &&
    !!supabaseUrl && !!serviceRole;

  if (shouldForwardCalendarEmail) {
    const emailPayload = {
      type: "INSERT",
      table: "notifications",
      record: {
        id,
        recipient_id: recipientId,
        title,
        description: record.description ?? null,
        link: record.link ?? null,
        category: record.category,
        school_id: record.school_id ?? null,
      },
    };
    try {
      const emailRes = await fetch(`${supabaseUrl}/functions/v1/notifications-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serviceRole}`,
          apikey: serviceRole,
        },
        body: JSON.stringify(emailPayload),
      });
      if (!emailRes.ok) {
        console.error("notifications-push: forward notifications-email falhou", emailRes.status, await emailRes.text());
      }
    } catch (e) {
      console.error("notifications-push: forward notifications-email exceção", e);
    }
  }

  return new Response(
    JSON.stringify({
      ok: !noSubscribedDevices,
      onesignal_id: osJson.id ?? null,
      recipients,
      warning: noSubscribedDevices ? "no_subscribed_devices" : undefined,
      onesignal: osJson,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
  } catch (err) {
    console.error("notifications-push: erro inesperado", err);
    return new Response(
      JSON.stringify({ error: "Erro interno", detail: String(err) }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }
});
