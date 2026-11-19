import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Perfil de Instagram: nombre y foto del perfil; si Meta no los da, `@usuario` de quien mandó el mensaje; si no, el motivo. */

const urls: string[] = [];
let responses: { match: string; status: number; body: unknown }[] = [];

const creds = { token: "tok", organizationId: "org_1", source: "meta", igUserId: "ig1" } as never;

describe("perfil de Instagram", () => {
  beforeEach(() => {
    urls.length = 0;
    responses = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(String(url));
      const r = responses.find((x) => String(url).includes(x.match));
      if (!r) throw new Error(`sin simular: ${url}`);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("trae nombre (o @usuario) y foto del perfil con UNA consulta", async () => {
    responses = [{ match: "fields=name,username,profile_pic", status: 200, body: { name: "Ana López", username: "ana", profile_pic: "https://cdn/p.jpg" } }];
    const { fetchMetaInstagramProfile } = await import("@/server/instagram/ingest");
    const r = await fetchMetaInstagramProfile(creds, "igsid1", { messageId: "mid1" });
    expect(r).toEqual({ name: "Ana López", picUrl: "https://cdn/p.jpg", error: null });
    expect(urls).toHaveLength(1);
  });

  it("sin nombre pero con usuario, usa @usuario", async () => {
    responses = [{ match: "fields=name,username,profile_pic", status: 200, body: { username: "ana.lopez" } }];
    const { fetchMetaInstagramProfile } = await import("@/server/instagram/ingest");
    expect((await fetchMetaInstagramProfile(creds, "igsid1")).name).toBe("@ana.lopez");
  });

  it("si Meta rechaza el perfil, prueba con quién mandó el mensaje (from.username)", async () => {
    responses = [
      { match: "fields=name,username,profile_pic", status: 400, body: { error: { code: 100, message: "sin permiso" } } },
      { match: "fields=from", status: 200, body: { from: { username: "luis_p", id: "igsid1" } } },
    ];
    const { fetchMetaInstagramProfile } = await import("@/server/instagram/ingest");
    const r = await fetchMetaInstagramProfile(creds, "igsid1", { messageId: "mid=1" });
    expect(r.name).toBe("@luis_p");
    expect(r.error).toBeNull();
    expect(urls[1]).toContain("mid%3D1?fields=from");
  });

  it("si no hay nada, devuelve el MOTIVO real (acceso avanzado de la app) en vez de fallar callado", async () => {
    responses = [
      { match: "fields=name,username,profile_pic", status: 400, body: { error: { code: 100, message: "sin permiso" } } },
      { match: "fields=from", status: 200, body: { from: { id: "igsid1" } } },
    ];
    const { fetchMetaInstagramProfile } = await import("@/server/instagram/ingest");
    const r = await fetchMetaInstagramProfile(creds, "igsid1", { messageId: "mid1" });
    expect(r.name).toBeNull();
    expect(r.error).toMatch(/instagram_manage_messages/);
  });

  it("una red caída no revienta: nulos y un motivo", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("sin red");
    });
    const { fetchMetaInstagramProfile } = await import("@/server/instagram/ingest");
    const r = await fetchMetaInstagramProfile(creds, "igsid1");
    expect(r.name).toBeNull();
    expect(r.error).toMatch(/No se pudo contactar a Meta/);
  });
});
