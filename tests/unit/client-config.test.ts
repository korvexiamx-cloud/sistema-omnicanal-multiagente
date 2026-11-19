import { describe, expect, it } from "vitest";
import {
  canRecognizeClients,
  CLIENT_TOPICS,
  clientConfigSchema,
  clientTopicEnabled,
  DEFAULT_CLIENT_CONFIG,
  isClientContact,
  parseClientConfig,
} from "@/lib/client-config";

describe("parseClientConfig", () => {
  it("sin nada guardado: apagado, reconoce por etapa ganada y con todas las consultas activas", () => {
    for (const raw of [null, undefined, {}, "basura", 7]) {
      const c = parseClientConfig(raw);
      expect(c.enabled).toBe(false);
      expect(c.recognize).toEqual({ wonStage: false, tagIds: [] });
      expect(c.extraInfo).toBe("");
      expect(CLIENT_TOPICS.every((t) => clientTopicEnabled(c, t.id))).toBe(true);
    }
    expect(parseClientConfig({})).toEqual(DEFAULT_CLIENT_CONFIG);
  });

  it("lo inválido cae al valor de fábrica en vez de romper", () => {
    expect(parseClientConfig({ topics: { inventada: { enabled: true } } })).toEqual(DEFAULT_CLIENT_CONFIG);
    expect(parseClientConfig({ extraInfo: "x".repeat(3001) })).toEqual(DEFAULT_CLIENT_CONFIG);
  });

  it("conserva lo guardado", () => {
    const c = parseClientConfig({
      enabled: true,
      recognize: { wonStage: false, tagIds: ["tag_1"] },
      topics: { mis_citas: { enabled: false } },
      extraInfo: "10% de descuento",
    });
    expect(c.enabled).toBe(true);
    expect(c.recognize).toEqual({ wonStage: false, tagIds: ["tag_1"] });
    expect(clientTopicEnabled(c, "mis_citas")).toBe(false);
    expect(clientTopicEnabled(c, "mi_tarjeta")).toBe(true);
    expect(c.extraInfo).toBe("10% de descuento");
  });

  it("el esquema topa las etiquetas", () => {
    const tagIds = Array.from({ length: 51 }, (_, i) => `t${i}`);
    expect(clientConfigSchema.safeParse({ recognize: { tagIds } }).success).toBe(false);
  });
});

describe("isClientContact", () => {
  const on = parseClientConfig({ enabled: true, recognize: { wonStage: true, tagIds: ["vip"] } });

  it("apagado: nadie es cliente", () => {
    expect(isClientContact(DEFAULT_CLIENT_CONFIG, { stageKind: "won", tagIds: ["vip"] })).toBe(false);
  });

  it("por etapa ganada o por etiqueta", () => {
    expect(isClientContact(on, { stageKind: "won" })).toBe(true);
    expect(isClientContact(on, { stageKind: "open", tagIds: ["vip"] })).toBe(true);
    expect(isClientContact(on, { stageKind: "open", tagIds: ["otra"] })).toBe(false);
    expect(isClientContact(on, {})).toBe(false);
  });

  it("respeta la regla apagada", () => {
    const soloEtiqueta = parseClientConfig({ enabled: true, recognize: { wonStage: false, tagIds: ["vip"] } });
    expect(isClientContact(soloEtiqueta, { stageKind: "won" })).toBe(false);
    expect(isClientContact(soloEtiqueta, { tagIds: ["vip"] })).toBe(true);
  });

  it("sin ninguna regla no se reconoce a nadie", () => {
    const none = parseClientConfig({ enabled: true, recognize: { wonStage: false, tagIds: [] } });
    expect(canRecognizeClients(none)).toBe(false);
    expect(isClientContact(none, { stageKind: "won", tagIds: ["vip"] })).toBe(false);
  });
});
