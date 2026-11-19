import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE_FALLBACK_TEXT, DEFAULT_VOICE_RETRY_TEXT } from "@/lib/voice-notes";

const audio = Buffer.from([1, 2, 3, 4]);

// `getEnv()` memoiza: cada prueba reimporta el módulo con el entorno de prueba (igual que ai-adapter.test.ts).
let transcribeAudio: typeof import("@/lib/ai/speech").transcribeAudio;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
  vi.stubEnv("DATABASE_URL", "postgresql://t:t@localhost:5432/t");
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test-suficiente");
  vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 3).toString("base64"));
  vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "verify-test");
  vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
  vi.stubEnv("OPENROUTER_MODEL", "modelo-test");
  ({ transcribeAudio } = await import("@/lib/ai/speech"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("transcripción de notas de voz", () => {
  it("un fallo pasajero del proveedor (429/5xx) se marca como reintentable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limit", { status: 429 })));
    const r = await transcribeAudio(audio, "audio/ogg", "sk-test");
    expect(r).toMatchObject({ ok: false, retryable: true });
  });

  it("una caída de red es reintentable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("socket hang up"); }));
    const r = await transcribeAudio(audio, "audio/ogg", "sk-test");
    expect(r).toMatchObject({ ok: false, retryable: true });
  });

  it("un audio sin voz (transcripción vacía) NO se reintenta: no va a cambiar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ text: "  " }), { status: 200 })));
    const r = await transcribeAudio(audio, "audio/ogg", "sk-test");
    expect(r).toMatchObject({ ok: false });
    expect((r as { retryable?: boolean }).retryable).toBeUndefined();
  });

  it("una key inválida (401) no es reintentable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    const r = await transcribeAudio(audio, "audio/ogg", "sk-test");
    expect((r as { retryable?: boolean }).retryable).toBe(false);
  });

  it("transcribe cuando hay texto", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ text: "Hola, quiero una cita" }), { status: 200 })));
    const r = await transcribeAudio(audio, "audio/ogg", "sk-test");
    expect(r).toEqual({ ok: true, text: "Hola, quiero una cita" });
  });

  it("con el audio encendido NO se le dice que no puede escuchar notas de voz", () => {
    expect(DEFAULT_VOICE_RETRY_TEXT).not.toMatch(/no puedo escuchar|no alcanzo a escuchar notas/i);
    expect(DEFAULT_VOICE_RETRY_TEXT).toMatch(/repites|escribes/i);
    expect(DEFAULT_VOICE_FALLBACK_TEXT).toMatch(/no puedo escuchar notas de voz/i);
  });
});
