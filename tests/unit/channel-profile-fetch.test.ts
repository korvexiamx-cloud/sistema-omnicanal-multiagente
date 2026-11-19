import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Nombre y foto de quien escribe: Messenger pide el perfil y, si Meta no lo da, prueba con quién mandó el mensaje;
 * Instagram igual con `@usuario`. En los dos, si no hay nada, queda el MOTIVO real. La red va simulada.
 */

const calls: string[] = [];
let handlers: Record<string, () => unknown> = {};

vi.mock("@/lib/meta/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/meta/client")>();
  return {
    ...original,
    graphRequest: async (path: string) => {
      calls.push(path);
      const key = Object.keys(handlers).find((k) => path.includes(k));
      if (!key) throw new Error(`sin simular: ${path}`);
      const out = handlers[key]!();
      if (out instanceof Error) throw out;
      return out;
    },
  };
});

const messenger = { source: "meta" as const, token: "tok", pageId: "p1", organizationId: "org_1" } as never;

describe("perfil de Messenger", () => {
  beforeEach(() => {
    calls.length = 0;
    handlers = {};
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("trae nombre y foto del perfil y no pide nada más", async () => {
    handlers = { "fields=first_name": () => ({ first_name: "Ana", last_name: "López", profile_pic: "https://cdn/x.jpg" }) };
    const { fetchMessengerProfile } = await import("@/server/messenger/send");
    const r = await fetchMessengerProfile(messenger, "psid1", { messageId: "m_1" });
    expect(r).toEqual({ name: "Ana López", picUrl: "https://cdn/x.jpg", error: null });
    expect(calls).toHaveLength(1);
  });

  it("si Meta no da el perfil, prueba con quién mandó el mensaje (from.name)", async () => {
    const { MetaApiError } = await import("@/lib/meta/client");
    handlers = {
      "fields=first_name": () => new MetaApiError("(#100) sin permiso", { status: 400, code: 100, details: { error: { error_subcode: 33 } } }),
      "fields=from": () => ({ from: { name: "Luis Pérez", id: "psid1" } }),
    };
    const { fetchMessengerProfile } = await import("@/server/messenger/send");
    const r = await fetchMessengerProfile(messenger, "psid1", { messageId: "m_abc=" });
    expect(r.name).toBe("Luis Pérez");
    expect(r.error).toBeNull();
    // el id del mensaje va codificado en la ruta
    expect(calls[1]).toContain("m_abc%3D?fields=from");
  });

  it("si no hay nombre por ningún lado devuelve el MOTIVO real (permiso de la app) y la foto si la hubo", async () => {
    const { MetaApiError } = await import("@/lib/meta/client");
    handlers = {
      "fields=first_name": () => new MetaApiError("(#100) permiso", { status: 400, code: 100 }),
      "fields=from": () => ({ from: { id: "psid1" } }),
    };
    const { fetchMessengerProfile } = await import("@/server/messenger/send");
    const r = await fetchMessengerProfile(messenger, "psid1", { messageId: "m_1" });
    expect(r.name).toBeNull();
    expect(r.error).toMatch(/Business Asset User Profile Access/);
  });

  it("una respuesta vacía (Meta sin acceso) también explica el motivo", async () => {
    handlers = { "fields=first_name": () => ({}) };
    const { fetchMessengerProfile } = await import("@/server/messenger/send");
    const r = await fetchMessengerProfile(messenger, "psid1");
    expect(r.name).toBeNull();
    expect(r.error).toMatch(/Business Asset User Profile Access/);
  });

  it("sin mensaje conocido no hace la segunda consulta", async () => {
    const { MetaApiError } = await import("@/lib/meta/client");
    handlers = { "fields=first_name": () => new MetaApiError("x", { status: 400, code: 100 }) };
    const { fetchMessengerProfile } = await import("@/server/messenger/send");
    await fetchMessengerProfile(messenger, "psid1");
    expect(calls).toHaveLength(1);
  });

});
