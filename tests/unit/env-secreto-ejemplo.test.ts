import { afterEach, describe, expect, it, vi } from "vitest";

const base = {
  APP_BASE_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://x:x@localhost:5432/x",
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-123",
  NODE_ENV: "production",
};

async function cargar(secret: string) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...base, BETTER_AUTH_SECRET: secret })) vi.stubEnv(k, v);
  const { getEnv } = await import("@/lib/env");
  return getEnv();
}

describe("BETTER_AUTH_SECRET", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rechaza el valor de ejemplo de .env.example", async () => {
    await expect(cargar("REEMPLAZA_secreto_de_sesiones")).rejects.toThrow();
  });

  it("acepta un secreto real", async () => {
    const env = await cargar("s3cr3to-largo-y-aleatorio-123456");
    expect(env.BETTER_AUTH_SECRET).toContain("s3cr3to");
  });
});
