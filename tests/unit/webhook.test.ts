import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isValidSignature,
  isValidWebhookToken,
  safeEqual,
} from "@/server/inbox/webhook";

describe("capa 1: token en la ruta (FR-041/FR-083)", () => {
  it("segmento correcto → válido", () => {
    expect(isValidWebhookToken("token-abc", "token-abc")).toBe(true);
  });

  it("segmento incorrecto → inválido (la ruta responde 404)", () => {
    expect(isValidWebhookToken("token-xyz", "token-abc")).toBe(false);
  });

  it("verify token vacío jamás valida", () => {
    expect(isValidWebhookToken("", "")).toBe(false);
  });
});

describe("capa 2: firma x-hub-signature-256 (FR-042)", () => {
  const secret = "app-secret-de-prueba";
  const body = JSON.stringify({ object: "whatsapp_business_account" });

  function sign(payload: string, key: string): string {
    return `sha256=${createHmac("sha256", key).update(payload, "utf8").digest("hex")}`;
  }

  it("firma válida → pasa", () => {
    expect(isValidSignature(body, sign(body, secret), secret)).toBe(true);
  });

  it("firma inválida → rechaza (la ruta responde 401)", () => {
    expect(isValidSignature(body, sign(body, "otro-secreto"), secret)).toBe(
      false
    );
  });

  it("firma de otro body → rechaza", () => {
    expect(isValidSignature("{}", sign(body, secret), secret)).toBe(false);
  });

  it("header ausente con secreto configurado → rechaza", () => {
    expect(isValidSignature(body, null, secret)).toBe(false);
  });

  it("sin secreto configurado, fuera de producción la capa está desactivada → pasa", () => {
    expect(isValidSignature(body, null, undefined)).toBe(true);
    expect(isValidSignature(body, "sha256=basura", undefined)).toBe(true);
  });

  describe("sin secreto en PRODUCCIÓN", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("se rechaza (fallar cerrado)", () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("ALLOW_UNSIGNED_WEBHOOKS", "");
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(isValidSignature(body, null, undefined)).toBe(false);
      expect(isValidSignature(body, "sha256=basura", undefined)).toBe(false);
    });

    it("solo pasa si el operador lo permite a propósito", () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("ALLOW_UNSIGNED_WEBHOOKS", "true");
      expect(isValidSignature(body, null, undefined)).toBe(true);
    });

    it("con secreto sigue exigiendo la firma buena", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(isValidSignature(body, sign(body, secret), secret)).toBe(true);
      expect(isValidSignature(body, null, secret)).toBe(false);
    });
  });
});

describe("safeEqual", () => {
  it("longitudes distintas no lanzan", () => {
    expect(safeEqual("a", "aa")).toBe(false);
  });
});
