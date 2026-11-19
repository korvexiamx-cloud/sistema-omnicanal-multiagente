import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `resolveAiConfig` decide qué proveedor y URL usar. La regla no negociable:
 * una instancia que solo tenía OPENROUTER_* (antes de este selector) debe
 * seguir resolviendo EXACTAMENTE igual que antes — cero migración forzada.
 */

const BASE_ENV = {
  APP_BASE_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://t:t@localhost:5432/t",
  BETTER_AUTH_SECRET: "secret-de-test-suficiente",
  ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
  META_WEBHOOK_VERIFY_TOKEN: "verify-test",
};

async function freshAiModule(extraEnv: Record<string, string>) {
  vi.resetModules();
  Object.assign(process.env, BASE_ENV, extraEnv);
  return import("@/lib/ai");
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, ORIGINAL_ENV);
  vi.resetModules();
});

describe("resolveAiConfig", () => {
  it("sin ninguna key → null (IA no configurada)", async () => {
    const { resolveAiConfig } = await freshAiModule({});
    expect(await resolveAiConfig()).toBeNull();
  });

  it("legado: solo OPENROUTER_API_TOKEN → provider openrouter, base URL de siempre", async () => {
    const { resolveAiConfig } = await freshAiModule({
      OPENROUTER_API_TOKEN: "sk-or-legado",
      OPENROUTER_MODEL: "anthropic/claude-sonnet-4.5",
    });
    const config = await resolveAiConfig();
    expect(config).toEqual({
      provider: "openrouter",
      apiKey: "sk-or-legado",
      baseUrl: "https://openrouter.ai/api",
      model: "anthropic/claude-sonnet-4.5",
      judgeModel: undefined,
    });
  });

  it("legado con OPENROUTER_BASE_URL propio (proveedor OpenAI-compatible ya usado antes)", async () => {
    const { resolveAiConfig } = await freshAiModule({
      OPENROUTER_API_TOKEN: "sk-legado",
      OPENROUTER_BASE_URL: "https://mi-proxy.example.com",
    });
    expect((await resolveAiConfig())?.baseUrl).toBe("https://mi-proxy.example.com");
  });

  it("nuevo: AI_PROVIDER=openai + AI_API_KEY → api.openai.com por defecto", async () => {
    const { resolveAiConfig } = await freshAiModule({
      AI_PROVIDER: "openai",
      AI_API_KEY: "sk-proj-openai",
      AI_MODEL: "gpt-4o-mini",
    });
    expect(await resolveAiConfig()).toEqual({
      provider: "openai",
      apiKey: "sk-proj-openai",
      baseUrl: "https://api.openai.com",
      model: "gpt-4o-mini",
      judgeModel: undefined,
    });
  });

  it("nuevo: AI_PROVIDER=anthropic + AI_API_KEY → api.anthropic.com por defecto", async () => {
    const { resolveAiConfig } = await freshAiModule({
      AI_PROVIDER: "anthropic",
      AI_API_KEY: "sk-ant-claude",
      AI_MODEL: "claude-sonnet-4-5",
      AI_JUDGE_MODEL: "claude-haiku-4-5",
    });
    expect(await resolveAiConfig()).toEqual({
      provider: "anthropic",
      apiKey: "sk-ant-claude",
      baseUrl: "https://api.anthropic.com",
      model: "claude-sonnet-4-5",
      judgeModel: "claude-haiku-4-5",
    });
  });

  it("AI_API_KEY presente gana sobre OPENROUTER_API_TOKEN (no se queda en modo legado)", async () => {
    const { resolveAiConfig } = await freshAiModule({
      AI_PROVIDER: "anthropic",
      AI_API_KEY: "sk-ant-nuevo",
      OPENROUTER_API_TOKEN: "sk-or-viejo-sin-usar",
    });
    const config = await resolveAiConfig();
    expect(config?.provider).toBe("anthropic");
    expect(config?.apiKey).toBe("sk-ant-nuevo");
  });
});

describe("callAnthropic (formato Messages API)", () => {
  beforeEach(() => {
    Object.assign(process.env, BASE_ENV, {
      AI_PROVIDER: "anthropic",
      AI_API_KEY: "sk-ant-test",
      AI_MODEL: "claude-sonnet-4-5",
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pliega los mensajes system en el campo `system` y arma headers nativos", async () => {
    const { chatJson } = await freshAiModule({
      AI_PROVIDER: "anthropic",
      AI_API_KEY: "sk-ant-test",
      AI_MODEL: "claude-sonnet-4-5",
    });
    const { z } = await import("zod");
    const schema = z.object({ action: z.literal("reply"), text: z.string() });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [{ type: "text", text: '{"action":"reply","text":"hola desde claude"}' }],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatJson(schema, [
      { role: "system", content: "eres un agente" },
      { role: "user", content: "hola" },
    ]);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.text).toBe("hola desde claude");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-test");
    expect(headers["anthropic-version"]).toBeTruthy();
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe("eres un agente");
    expect(body.messages).toEqual([{ role: "user", content: "hola" }]);
  });
});
