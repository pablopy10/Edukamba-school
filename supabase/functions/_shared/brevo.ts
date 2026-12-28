const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const MAX_RETRIES = 3;
// O pg_net aguarda 15 s. Reservar tempo para as consultas e a resposta final.
const RETRY_WINDOW_MS = 10_000;

function retryDelayMs(headers: Headers, retry: number): number {
  const after = headers.get("retry-after")?.trim();
  const reset = Number(headers.get("x-sib-ratelimit-reset"));
  let minDelay = 0;
  if (after) {
    minDelay = /^\d+(\.\d+)?$/.test(after)
      ? Number(after) * 1000
      : Date.parse(after) - Date.now();
  }
  if (!(minDelay > 0) && reset > 0) minDelay = reset * 1000;

  // Espalhar as tentativas de destinatários do mesmo evento por instantes diferentes.
  return Math.max(1000 * 2 ** retry, minDelay || 0) + Math.floor(Math.random() * 900);
}

/** Mantém a reserva de entrega do chamador. Só um 429 explícito permite repetir o POST. */
export async function sendBrevoEmail(apiKey: string, payload: Record<string, unknown>): Promise<Response> {
  const deadline = Date.now() + RETRY_WINDOW_MS;
  const body = JSON.stringify(payload);
  for (let retry = 0; ; retry++) {
    const response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": apiKey },
      body,
    });
    if (response.status !== 429 || retry >= MAX_RETRIES) return response;

    const delay = retryDelayMs(response.headers, retry);
    if (Date.now() + delay >= deadline) return response;
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}
