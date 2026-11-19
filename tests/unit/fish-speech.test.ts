import { describe, expect, it, vi } from "vitest";

// El consumo se cuenta aparte; aquí solo importa lo que se le manda a Fish Audio y cómo se traducen sus respuestas.
vi.mock("@/server/ai/usage", () => ({ recordAiUsage: vi.fn(async () => {}) }));

import { DEFAULT_FISH_MODEL, fishErrorDetail, synthesizeWithFish } from "@/lib/ai/fish-speech";

function fakeFetch(status: number, body: BodyInit | null = new Uint8Array([1, 2, 3])) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe("voz con Fish Audio", () => {
  it("llama a /v1/tts con Bearer, el modelo en el encabezado y la voz + opus en el cuerpo", async () => {
    const { impl, calls } = fakeFetch(200);
    const res = await synthesizeWithFish({
      text: "Hola, tu cita es de $200 mañana",
      apiKey: "  fk_secreta  ",
      voiceId: " voz123 ",
      model: "s1",
      fetchImpl: impl,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mimeType).toBe("audio/opus");
      expect([...res.data]).toEqual([1, 2, 3]);
    }
    expect(calls[0]!.url).toBe("https://api.fish.audio/v1/tts");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer fk_secreta");
    expect(headers.model).toBe("s1");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ reference_id: "voz123", format: "opus" });
    // El texto se dicta (no se lee «$» ni símbolos): lo trae `toSpokenText`, no el escrito crudo.
    expect(body.text).not.toContain("$");
  });

  it("sin modelo usa el predeterminado", async () => {
    const { impl, calls } = fakeFetch(200);
    await synthesizeWithFish({ text: "hola", apiKey: "k", voiceId: "v", fetchImpl: impl });
    expect((calls[0]!.init.headers as Record<string, string>).model).toBe(DEFAULT_FISH_MODEL);
  });

  it("sin key o sin voz no llama a Fish Audio", async () => {
    const { impl, calls } = fakeFetch(200);
    expect(await synthesizeWithFish({ text: "hola", apiKey: " ", voiceId: "v", fetchImpl: impl })).toMatchObject({ ok: false });
    expect(await synthesizeWithFish({ text: "hola", apiKey: "k", voiceId: " ", fetchImpl: impl })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it("traduce los errores comunes a algo que el negocio entiende", async () => {
    const mala = await synthesizeWithFish({ text: "hola", apiKey: "k", voiceId: "v", fetchImpl: fakeFetch(401, '{"message":"bad key"}').impl });
    expect(mala).toMatchObject({ ok: false, detail: expect.stringContaining("API key de Fish Audio no es válida") });
    const sinSaldo = await synthesizeWithFish({ text: "hola", apiKey: "k", voiceId: "v", fetchImpl: fakeFetch(402, "{}").impl });
    expect(sinSaldo).toMatchObject({ ok: false, detail: expect.stringContaining("no tiene saldo") });
    expect(fishErrorDetail(404, "")).toContain("revisa el ID");
    expect(fishErrorDetail(503, "")).toContain("no está disponible");
    expect(fishErrorDetail(500, "boom")).toContain("500");
  });

  it("un audio vacío o una red caída devuelven ok:false en vez de tirar el turno", async () => {
    const vacio = await synthesizeWithFish({ text: "hola", apiKey: "k", voiceId: "v", fetchImpl: fakeFetch(200, new Uint8Array()).impl });
    expect(vacio).toMatchObject({ ok: false });
    const caida = await synthesizeWithFish({
      text: "hola",
      apiKey: "k",
      voiceId: "v",
      fetchImpl: (async () => {
        throw new Error("sin red");
      }) as typeof fetch,
    });
    expect(caida).toMatchObject({ ok: false, detail: "sin red" });
  });
});
