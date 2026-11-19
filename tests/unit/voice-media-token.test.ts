import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * El token firmado es la única puerta sin sesión del CRM (la usa Instagram/
 * Messenger para fetchear el audio saliente). Tiene que rechazar: otro
 * asset, un token corrupto, y uno ya expirado — silencioso, sin distinguir
 * "no existe" de "token inválido" (eso es responsabilidad de la ruta).
 */

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
  vi.stubEnv("DATABASE_URL", "postgresql://t:t@localhost:5432/t");
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test-suficiente");
  vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "verify-test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("signVoiceMediaToken / verifyVoiceMediaToken", () => {
  it("un token recién firmado verifica para su propio assetId", async () => {
    const { signVoiceMediaToken, verifyVoiceMediaToken } = await import(
      "@/lib/meta/public-media-token"
    );
    const { token } = signVoiceMediaToken("ma_abc123");
    expect(verifyVoiceMediaToken("ma_abc123", token)).toBe(true);
  });

  it("el mismo token NO sirve para otro assetId", async () => {
    const { signVoiceMediaToken, verifyVoiceMediaToken } = await import(
      "@/lib/meta/public-media-token"
    );
    const { token } = signVoiceMediaToken("ma_abc123");
    expect(verifyVoiceMediaToken("ma_otro", token)).toBe(false);
  });

  it("un token corrupto/con formato inválido no verifica", async () => {
    const { verifyVoiceMediaToken } = await import("@/lib/meta/public-media-token");
    expect(verifyVoiceMediaToken("ma_abc123", "no-es-un-token")).toBe(false);
    expect(verifyVoiceMediaToken("ma_abc123", "")).toBe(false);
  });

  it("un token expirado deja de verificar", async () => {
    vi.useFakeTimers();
    const { signVoiceMediaToken, verifyVoiceMediaToken } = await import(
      "@/lib/meta/public-media-token"
    );
    const { token } = signVoiceMediaToken("ma_abc123", 1000);
    expect(verifyVoiceMediaToken("ma_abc123", token)).toBe(true);
    vi.advanceTimersByTime(1001);
    expect(verifyVoiceMediaToken("ma_abc123", token)).toBe(false);
  });
});
