import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendBrevoEmail } from "../../supabase/functions/_shared/brevo";
import { oneSignalLaunchUrls } from "../../supabase/functions/notifications-push/launchUrls";

describe("OneSignal", () => {
  it("separa PWA e app sem enviar o campo url incompatível", () => {
    expect(oneSignalLaunchUrls("https://www.edukamba.com", "/eventos?id=123")).toEqual({
      web_url: "https://www.edukamba.com/eventos?id=123",
      app_url: "edukamba://eventos?id=123",
    });
  });

  it("omite os destinos se não houver link ou origem", () => {
    expect(oneSignalLaunchUrls("https://www.edukamba.com", null)).toEqual({});
    expect(oneSignalLaunchUrls(null, "/presencas")).toEqual({});
  });
});

describe("Brevo", () => {
  const post = vi.fn<typeof fetch>();
  const payload = { subject: "Evento", to: [{ email: "test@example.org" }] };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
    vi.stubGlobal("fetch", post.mockReset());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    ["Retry-After", "3"],
    ["Retry-After", "Mon, 28 Dec 2026 10:00:03 GMT"],
    ["x-sib-ratelimit-reset", "3"],
  ])("aguarda %s: %s e para após aceitação", async (name, value) => {
    const headers = { [name]: value };
    post.mockResolvedValueOnce(new Response(null, { status: 429, headers }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    const sending = sendBrevoEmail("test", payload);
    await vi.advanceTimersByTimeAsync(2999);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();
    expect((await sending).status).toBe(201);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  });

  it("limita as tentativas sem cabeçalhos e preserva o último erro", async () => {
    post.mockImplementation(async () => new Response("limite", { status: 429 }));
    const sending = sendBrevoEmail("test", payload);
    await vi.runAllTimersAsync();
    const response = await sending;
    expect(post).toHaveBeenCalledTimes(4);
    expect(response.status).toBe(429);
    expect(await response.text()).toBe("limite");
  });

  it("não antecipa uma espera superior à janela do webhook", async () => {
    post.mockResolvedValue(new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
    expect((await sendBrevoEmail("test", payload)).status).toBe(429);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([201, 400, 500])("não repete um pedido com resposta %i", async (status) => {
    post.mockResolvedValue(new Response(null, { status }));
    expect((await sendBrevoEmail("test", payload)).status).toBe(status);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("não repete quando a entrega é incerta", async () => {
    post.mockRejectedValue(new Error("timeout"));
    await expect(sendBrevoEmail("test", payload)).rejects.toThrow("timeout");
    expect(post).toHaveBeenCalledTimes(1);
  });
});
