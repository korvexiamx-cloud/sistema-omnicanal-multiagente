import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE_ENV = {
  APP_BASE_URL: "https://crm.example.com",
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "secret-de-test-suficiente",
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-test",
};

/**
 * 017/014 — El login de Facebook/Instagram como Tech Provider solo existe si
 * el operador configuró su propia app (APP_ID + APP_SECRET). El caso que importa
 * es el default: una instancia sin esas variables no ofrece el botón, y cae
 * al pegado manual de token (BYO app) sin romperse.
 */

/**
 * `stored` simula lo guardado en /admin/meta (tabla platform_setting): se cifra
 * con la misma clave de test y se sirve como única fila de la consulta.
 */
async function freshOAuthModule(
  extraEnv: Record<string, string>,
  stored?: Record<string, string>
) {
  vi.resetModules();
  Object.assign(process.env, BASE_ENV, extraEnv);
  const { encryptSecret } = await import("@/lib/crypto");
  const enc = stored ? encryptSecret(JSON.stringify(stored)) : null;
  const rows = enc
    ? [{ key: "meta_app", valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag }]
    : [];
  vi.doMock("@/lib/db", async (orig) => {
    const actual = await orig<typeof import("@/lib/db")>();
    const chain = { from: () => chain, where: () => chain, limit: async () => rows };
    return { ...actual, getDb: () => ({ select: () => chain }) };
  });
  return import("@/lib/meta/oauth");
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

describe("facebookOAuthAvailable / instagramOAuthAvailable", () => {
  it("sin APP_ID/APP_SECRET, el login no está disponible", async () => {
    const mod = await freshOAuthModule({});
    expect(await mod.facebookOAuthAvailable()).toBe(false);
    expect(await mod.instagramOAuthAvailable()).toBe(false);
  });

  it("con ambas variables, el login está disponible", async () => {
    const mod = await freshOAuthModule({
      FACEBOOK_APP_ID: "fb123",
      FACEBOOK_APP_SECRET: "fbsecret",
      INSTAGRAM_APP_ID: "ig123",
      INSTAGRAM_APP_SECRET: "igsecret",
    });
    expect(await mod.facebookOAuthAvailable()).toBe(true);
    expect(await mod.instagramOAuthAvailable()).toBe(true);
  });

  it("con solo el ID (sin secret), no cuenta como disponible", async () => {
    const mod = await freshOAuthModule({ FACEBOOK_APP_ID: "fb123" });
    expect(await mod.facebookOAuthAvailable()).toBe(false);
  });
});

describe("facebookAuthUrl / instagramAuthUrl", () => {
  it("arma la URL de Facebook con redirect_uri, state y config_id", async () => {
    const mod = await freshOAuthModule({
      FACEBOOK_APP_ID: "fb123",
      FACEBOOK_APP_SECRET: "fbsecret",
      FACEBOOK_LOGIN_CONFIG_ID: "cfg456",
    });
    const url = new URL(await mod.facebookAuthUrl("nonce-abc"));
    expect(url.origin + url.pathname).toContain("facebook.com");
    expect(url.searchParams.get("client_id")).toBe("fb123");
    expect(url.searchParams.get("state")).toBe("nonce-abc");
    expect(url.searchParams.get("config_id")).toBe("cfg456");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://crm.example.com/api/oauth/facebook/callback"
    );
  });

  it("sin config_id configurado, no lo incluye en la URL", async () => {
    const mod = await freshOAuthModule({
      FACEBOOK_APP_ID: "fb123",
      FACEBOOK_APP_SECRET: "fbsecret",
    });
    const url = new URL(await mod.facebookAuthUrl("nonce-abc"));
    expect(url.searchParams.has("config_id")).toBe(false);
  });

  it("arma la URL de Instagram con los scopes de mensajería", async () => {
    const mod = await freshOAuthModule({
      INSTAGRAM_APP_ID: "ig123",
      INSTAGRAM_APP_SECRET: "igsecret",
    });
    const url = new URL(await mod.instagramAuthUrl("nonce-xyz"));
    expect(url.hostname).toBe("www.instagram.com");
    expect(url.searchParams.get("client_id")).toBe("ig123");
    expect(url.searchParams.get("scope")).toContain("instagram_business_manage_messages");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://crm.example.com/api/oauth/instagram/callback"
    );
  });
});

describe("credenciales guardadas desde /admin/meta", () => {
  it("con lo guardado en la página (sin variables de entorno), todo queda disponible", async () => {
    const mod = await freshOAuthModule(
      {},
      {
        appId: "app-db",
        appSecret: "secret-db",
        whatsappConfigId: "wa-cfg",
        instagramAppId: "ig-db",
        instagramAppSecret: "igsecret-db",
      }
    );
    expect(await mod.facebookOAuthAvailable()).toBe(true);
    expect(await mod.instagramOAuthAvailable()).toBe(true);
    expect(await mod.whatsappEmbeddedAvailable()).toBe(true);
  });

  it("lo guardado gana sobre las variables de entorno", async () => {
    const mod = await freshOAuthModule(
      { FACEBOOK_APP_ID: "fb-env", FACEBOOK_APP_SECRET: "fbsecret-env" },
      { appId: "app-db", appSecret: "secret-db" }
    );
    const url = new URL(await mod.facebookAuthUrl("n"));
    expect(url.searchParams.get("client_id")).toBe("app-db");
  });

  it("WhatsApp Embedded exige App ID, secret y Configuration ID", async () => {
    const mod = await freshOAuthModule({}, { appId: "app-db", appSecret: "secret-db" });
    expect(await mod.whatsappEmbeddedAvailable()).toBe(false);
  });

  it("las variables de entorno siguen funcionando como respaldo", async () => {
    const mod = await freshOAuthModule({
      WHATSAPP_APP_ID: "wa-env",
      WHATSAPP_APP_SECRET: "wasecret-env",
      WHATSAPP_CONFIG_ID: "wacfg-env",
    });
    expect(await mod.whatsappEmbeddedAvailable()).toBe(true);
  });
});
