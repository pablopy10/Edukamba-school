/**
 * request-demo — Pedidos públicos da landing (demonstração ou planos).
 *
 * Body JSON:
 *   { kind?: "demo" | "plans", full_name, email, phone?, school_name, message?, website? /* honeypot */ }
 *
 * Envia email via Brevo para geral@edukamba.com (CC pablopy100@gmail.com).
 * Segredos: BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME
 */

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const TO_EMAIL = "geral@edukamba.com";
const CC_EMAIL = "pablopy100@gmail.com";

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

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return corsJson({ error: "Method not allowed" }, 405);
  }

  try {
    const json = (await req.json()) as Record<string, unknown>;

    // Honeypot — bots preenchem; humanos não vêem
    const honeypot = typeof json.website === "string" ? json.website.trim() : "";
    if (honeypot) {
      return corsJson({ ok: true });
    }

    const kindRaw = typeof json.kind === "string" ? json.kind.trim().toLowerCase() : "demo";
    const kind = kindRaw === "plans" ? "plans" : "demo";

    const fullName = typeof json.full_name === "string" ? json.full_name.trim() : "";
    const email = typeof json.email === "string" ? json.email.trim().toLowerCase() : "";
    const phone = typeof json.phone === "string" ? json.phone.trim() : "";
    const schoolName = typeof json.school_name === "string" ? json.school_name.trim() : "";
    const message = typeof json.message === "string" ? json.message.trim() : "";

    if (fullName.length < 2 || fullName.length > 120) {
      return corsJson({ error: "Nome inválido" }, 400);
    }
    if (!isEmail(email) || email.length > 160) {
      return corsJson({ error: "Email inválido" }, 400);
    }
    if (schoolName.length < 2 || schoolName.length > 160) {
      return corsJson({ error: "Nome da escola inválido" }, 400);
    }
    if (phone.length > 40) {
      return corsJson({ error: "Telefone inválido" }, 400);
    }
    if (message.length > 2000) {
      return corsJson({ error: "Mensagem demasiado longa" }, 400);
    }

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) {
      console.error("request-demo: BREVO_API_KEY em falta");
      return corsJson({ error: "Serviço de email indisponível" }, 503);
    }
    const senderEmail = Deno.env.get("BREVO_SENDER_EMAIL") ?? "noreply@edukamba.com";
    const senderName = Deno.env.get("BREVO_SENDER_NAME") ?? "Edukamba";

    const isPlans = kind === "plans";
    const subject = isPlans
      ? `Pedido de planos — ${schoolName}`
      : `Pedido de demonstração — ${schoolName}`;
    const bannerLabel = isPlans ? "Pedido de planos" : "Pedido de demonstração";
    const intro = isPlans
      ? "Um contacto pediu o envio de informação de planos. Responda com a proposta adequada."
      : "Um contacto pediu uma demonstração. Responda para agendar.";

    const html = `<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8"/></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:28px 16px;"><tr><td align="center">
<table width="560" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;">
<tr><td style="background:linear-gradient(135deg,#1d4ed8,#0f766e);padding:22px 28px;text-align:center;">
<p style="margin:0;color:#fff;font-size:20px;font-weight:800;">Edukamba</p>
<p style="margin:8px 0 0;color:#e0f2fe;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;">${esc(bannerLabel)}</p>
</td></tr>
<tr><td style="padding:24px 28px;color:#0f172a;font-size:14px;line-height:1.55;">
<p style="margin:0 0 16px;color:#475569;">${esc(intro)}</p>
<p style="margin:0 0 12px;"><strong>Nome:</strong> ${esc(fullName)}</p>
<p style="margin:0 0 12px;"><strong>Email:</strong> ${esc(email)}</p>
<p style="margin:0 0 12px;"><strong>Telefone:</strong> ${esc(phone || "—")}</p>
<p style="margin:0 0 12px;"><strong>Escola:</strong> ${esc(schoolName)}</p>
${
  message
    ? `<p style="margin:16px 0 0;"><strong>Mensagem:</strong></p>
<pre style="margin:8px 0 0;white-space:pre-wrap;font-family:inherit;background:#f8fafc;padding:12px;border-radius:8px;">${esc(message)}</pre>`
    : ""
}
</td></tr>
<tr><td style="padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">
Formulário da landing Edukamba · responder directamente ao email do contacto
</td></tr>
</table></td></tr></table></body></html>`;

    const text = [
      `${bannerLabel} — Edukamba`,
      "",
      intro,
      "",
      `Nome: ${fullName}`,
      `Email: ${email}`,
      `Telefone: ${phone || "—"}`,
      `Escola: ${schoolName}`,
      message ? `\nMensagem:\n${message}` : "",
    ].join("\n");

    const brevoRes = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": brevoKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: TO_EMAIL, name: "Edukamba" }],
        cc: [{ email: CC_EMAIL }],
        replyTo: { email, name: fullName },
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });

    const brevoText = await brevoRes.text();
    if (!brevoRes.ok) {
      console.error("request-demo Brevo", brevoRes.status, brevoText);
      return corsJson({ error: "Não foi possível enviar o pedido" }, 502);
    }

    return corsJson({ ok: true, kind });
  } catch (e) {
    console.error("request-demo", e);
    return corsJson({ error: (e as Error).message || "Erro inesperado" }, 500);
  }
});
