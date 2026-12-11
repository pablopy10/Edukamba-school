/**
 * Gere domínios próprios do website escolar via API Vercel.
 *
 * Secrets: VERCEL_PROJECT_ID, VERCEL_AUTH_TOKEN, VERCEL_TEAM_ID (opcional),
 *          ROOT_DOMAIN (opcional, default edukamba.ao)
 *
 * Body: { action: "add" | "verify" | "remove", domain?: string }
 */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ADMIN_ROLES = new Set([
  "ADMIN",
  "DIRECTOR",
  "SECRETARY",
  "TREASURER",
  "LIBRARIAN",
  "STOCK_MANAGER",
  "RECEPTIONIST",
  "SUPER_ADMIN",
]);

type Action = "add" | "verify" | "remove";

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function sanitizeDomain(raw: string): string | null {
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

function isApexDomain(domain: string): boolean {
  const parts = domain.split(".");
  if (parts.length === 2) return true;
  if (parts.length === 3 && ["co", "com", "org", "net", "edu", "gov"].includes(parts[1])) return true;
  return false;
}

function vercelUrl(path: string, teamId: string | undefined) {
  const u = new URL(`https://api.vercel.com${path}`);
  if (teamId) u.searchParams.set("teamId", teamId);
  return u.toString();
}

async function vercelFetch(
  path: string,
  opts: { method?: string; token: string; teamId?: string; body?: unknown },
) {
  const res = await fetch(vercelUrl(path, opts.teamId), {
    method: opts.method ?? "GET",
    headers: {
      Authorization: `Bearer ${opts.token}`,
      "Content-Type": "application/json",
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }
  return { ok: res.ok, status: res.status, data };
}

function extractVerification(data: Record<string, unknown>) {
  const verification = data.verification as Array<Record<string, unknown>> | undefined;
  const txt = verification?.find((v) => String(v.type).toUpperCase() === "TXT");
  return {
    verification: verification ?? null,
    txt: txt
      ? {
          type: "TXT",
          name: String(txt.domain || txt.name || "_vercel"),
          value: String(txt.value || ""),
        }
      : null,
    verified: Boolean(data.verified),
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization" }, 401);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const PROJECT_ID = Deno.env.get("VERCEL_PROJECT_ID");
    const TOKEN = Deno.env.get("VERCEL_AUTH_TOKEN");
    const TEAM_ID = Deno.env.get("VERCEL_TEAM_ID") || undefined;
    const ROOT_DOMAIN = (Deno.env.get("ROOT_DOMAIN") || "edukamba.ao").toLowerCase();

    if (!PROJECT_ID || !TOKEN) {
      return json({ error: "Vercel domain integration not configured" }, 503);
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userRes, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userRes.user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: profile } = await admin
      .from("profiles")
      .select("school_id, support_context_school_id, role")
      .eq("id", userRes.user.id)
      .maybeSingle();

    const schoolId =
      profile?.role === "SUPER_ADMIN"
        ? profile.support_context_school_id
        : profile?.school_id;

    if (!schoolId || !profile?.role || !ADMIN_ROLES.has(profile.role)) {
      return json({ error: "Sem permissão" }, 403);
    }

    const body = (await req.json()) as { action?: Action; domain?: string };
    const action = body.action;
    if (!action || !["add", "verify", "remove"].includes(action)) {
      return json({ error: "Acção inválida" }, 400);
    }

    const { data: website, error: webErr } = await admin
      .from("school_websites")
      .select("id, school_id, slug, custom_domain, domain_verified, domain_verification_data")
      .eq("school_id", schoolId)
      .maybeSingle();

    if (webErr) return json({ error: webErr.message }, 500);
    if (!website) return json({ error: "Crie e guarde o website antes de ligar um domínio" }, 400);

    if (action === "remove") {
      const current = website.custom_domain as string | null;
      if (current) {
        const domainsToDelete = isApexDomain(current)
          ? [current, current.startsWith("www.") ? current.replace(/^www\./, "") : `www.${current}`]
          : [current];
        for (const d of [...new Set(domainsToDelete)]) {
          await vercelFetch(`/v9/projects/${PROJECT_ID}/domains/${encodeURIComponent(d)}`, {
            method: "DELETE",
            token: TOKEN,
            teamId: TEAM_ID,
          });
        }
      }
      const { error } = await admin
        .from("school_websites")
        .update({
          custom_domain: null,
          domain_verified: false,
          domain_verification_data: null,
          domain_last_checked_at: new Date().toISOString(),
        })
        .eq("id", website.id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, removed: true });
    }

    if (action === "add") {
      const domain = sanitizeDomain(body.domain || "");
      if (!domain) return json({ error: "Domínio inválido" }, 400);
      const productRoots = [...new Set([ROOT_DOMAIN, "edukamba.ao", "edukamba.com"])];
      if (productRoots.some((name) => domain === name || domain === `www.${name}` || domain.endsWith(`.${name}`))) {
        return json({ error: "Não pode usar o domínio da Edukamba como domínio próprio da escola" }, 400);
      }

      const previous = website.custom_domain as string | null;
      if (previous && previous !== domain) {
        const oldList = isApexDomain(previous)
          ? [previous, previous.startsWith("www.") ? previous.replace(/^www\./, "") : `www.${previous}`]
          : [previous];
        for (const d of [...new Set(oldList)]) {
          await vercelFetch(`/v9/projects/${PROJECT_ID}/domains/${encodeURIComponent(d)}`, {
            method: "DELETE",
            token: TOKEN,
            teamId: TEAM_ID,
          });
        }
      }

      const toAdd = isApexDomain(domain)
        ? [domain.replace(/^www\./, ""), `www.${domain.replace(/^www\./, "")}`]
        : [domain];

      let verificationPayload: Record<string, unknown> = {};
      for (const d of toAdd) {
        const added = await vercelFetch(`/v10/projects/${PROJECT_ID}/domains`, {
          method: "POST",
          token: TOKEN,
          teamId: TEAM_ID,
          body: { name: d },
        });
        // 409 = already on project — ok
        if (!added.ok && added.status !== 409) {
          return json({
            error: (added.data.error as { message?: string } | undefined)?.message ||
              `Falha ao registar ${d} na Vercel`,
            details: added.data,
          }, 400);
        }
        if (d === toAdd[0] || !verificationPayload.txt) {
          verificationPayload = extractVerification(added.data);
        }
      }

      const apex = domain.replace(/^www\./, "");
      const { error } = await admin
        .from("school_websites")
        .update({
          custom_domain: isApexDomain(domain) ? apex : domain,
          domain_verified: false,
          domain_verification_data: verificationPayload,
          domain_last_checked_at: new Date().toISOString(),
        })
        .eq("id", website.id);
      if (error) return json({ error: error.message }, 500);

      return json({
        ok: true,
        custom_domain: isApexDomain(domain) ? apex : domain,
        domain_verified: false,
        domain_verification_data: verificationPayload,
      });
    }

    // verify
    const current = website.custom_domain as string | null;
    if (!current) return json({ error: "Nenhum domínio ligado" }, 400);

    const domainRes = await vercelFetch(
      `/v9/projects/${PROJECT_ID}/domains/${encodeURIComponent(current)}`,
      { token: TOKEN, teamId: TEAM_ID },
    );
    const configRes = await vercelFetch(`/v6/domains/${encodeURIComponent(current)}/config`, {
      token: TOKEN,
      teamId: TEAM_ID,
    });

    const verified = Boolean(domainRes.data.verified);
    const misconfigured = Boolean(configRes.data.misconfigured);
    const active = verified && !misconfigured;
    const verificationPayload = {
      ...extractVerification(domainRes.data),
      misconfigured,
      config: configRes.data,
      domain: domainRes.data,
    };

    const { error } = await admin
      .from("school_websites")
      .update({
        domain_verified: active,
        domain_verification_data: verificationPayload,
        domain_last_checked_at: new Date().toISOString(),
      })
      .eq("id", website.id);
    if (error) return json({ error: error.message }, 500);

    return json({
      ok: true,
      custom_domain: current,
      domain_verified: active,
      verified,
      misconfigured,
      domain_verification_data: verificationPayload,
      status: active ? "active" : "pending",
    });
  } catch (e) {
    console.error("school-website-domain", e);
    return json({ error: e instanceof Error ? e.message : "Erro interno" }, 500);
  }
});
