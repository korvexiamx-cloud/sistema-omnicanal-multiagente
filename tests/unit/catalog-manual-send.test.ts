import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMediaMessage = vi.fn();
const sendText = vi.fn();
const listMedia = vi.fn();
let itemRow: Record<string, unknown> | undefined;

vi.mock("@/lib/db", () => {
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(itemRow ? [itemRow] : []),
  };
  return {
    getDb: () => ({ select: () => chain }),
    schema: { catalogItem: { organizationId: "o", id: "i", name: "n" }, catalogItemMedia: { organizationId: "o", catalogItemId: "c" } },
  };
});
vi.mock("@/lib/db/tenant", () => ({ scoped: () => undefined }));
vi.mock("@/server/inbox/send", () => ({
  sendMediaMessage: (a: unknown) => sendMediaMessage(a),
  sendText: (a: unknown) => sendText(a),
}));
vi.mock("@/server/whatsapp/media", () => ({ readMediaFile: async (_o: string, id: string) => Buffer.from(id) }));
vi.mock("@/server/catalog/media", () => ({ listMedia: (...a: unknown[]) => listMedia(...a) }));

import { CatalogSendError, sendCatalogItemManually } from "@/server/catalog/manual-send";

const base = { conversationId: "cv_1", organizationId: "org_1", userId: "u_1", itemId: "ci_1" };

beforeEach(() => {
  sendMediaMessage.mockReset();
  sendText.mockReset();
  listMedia.mockReset();
  itemRow = {
    id: "ci_1",
    kind: "servicio",
    name: "Servicio A",
    description: null,
    category: null,
    attributes: null,
    priceCents: 80000,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: null,
    videoMime: null,
    stock: null,
    available: true,
  };
});

describe("enviar del catálogo a mano", () => {
  it("un artículo que ya no existe da 404 y no manda nada", async () => {
    itemRow = undefined;
    await expect(sendCatalogItemManually(base)).rejects.toMatchObject({ status: 404 });
    expect(sendMediaMessage).not.toHaveBeenCalled();
    expect(sendText).not.toHaveBeenCalled();
    expect(new CatalogSendError(404, "x")).toBeInstanceOf(Error);
  });

  it("sin fotos ni video manda la ficha como texto, firmada por quien la manda", async () => {
    listMedia.mockResolvedValue([]);
    const r = await sendCatalogItemManually({ ...base, note: "Con gusto" });
    expect(r).toEqual({ files: 0, asText: true });
    const arg = sendText.mock.calls[0]![0] as { text: string; sentByUserId: string; aiGenerated?: boolean };
    expect(arg.text).toContain("Servicio A");
    expect(arg.text).toContain("Con gusto");
    expect(arg.sentByUserId).toBe("u_1");
    expect(arg.aiGenerated).toBeUndefined();
  });

  it("con fotos: la ficha va de pie de la primera imagen y las demás salen sin pie", async () => {
    listMedia.mockResolvedValue([
      { kind: "image", mime: "image/jpeg", assetId: "a1" },
      { kind: "image", mime: "image/jpeg", assetId: "a2" },
      { kind: "video", mime: "video/mp4", assetId: "a3" },
    ]);
    const r = await sendCatalogItemManually(base);
    expect(r).toEqual({ files: 3, asText: false });
    const calls = sendMediaMessage.mock.calls.map((c) => c[0] as { caption?: string; sentByUserId: string });
    expect(calls[0]!.caption).toContain("Servicio A");
    expect(calls[1]!.caption).toBeUndefined();
    expect(calls.every((c) => c.sentByUserId === "u_1")).toBe(true);
  });

  it("si falla un archivo de más, la ficha ya salió y el envío no se deshace", async () => {
    listMedia.mockResolvedValue([
      { kind: "image", mime: "image/jpeg", assetId: "a1" },
      { kind: "image", mime: "image/jpeg", assetId: "a2" },
    ]);
    sendMediaMessage.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("boom"));
    const r = await sendCatalogItemManually(base);
    expect(r.files).toBe(1);
  });

  it("si falla la ficha (p. ej. ventana cerrada) el error sube para avisarle a la persona", async () => {
    listMedia.mockResolvedValue([{ kind: "image", mime: "image/jpeg", assetId: "a1" }]);
    sendMediaMessage.mockRejectedValueOnce(new Error("window_closed"));
    await expect(sendCatalogItemManually(base)).rejects.toThrow("window_closed");
  });
});
