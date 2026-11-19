import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * «Probar agente»: lo que en un canal sale como foto con pie (confirmación de cita, tarjeta del profesional) se guarda
 * como mensaje de la conversación de prueba. Aquí se fija que queda el asset con su pie y el mensaje, y que NO hay
 * ninguna llamada a un canal real (este módulo ni siquiera importa el sender).
 */

const inserts: { table: string; values: Record<string, unknown> }[] = [];
let failSave = false;

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    insert: (table: { __name: string }) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table: table.__name, values });
        return Promise.resolve();
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  }),
  schema: {
    mediaAsset: { __name: "mediaAsset" },
    message: { __name: "message" },
    conversation: { id: "id" },
  },
}));

vi.mock("@/server/whatsapp/media", () => ({
  readMediaFile: async () => Buffer.from("x"),
  saveMediaFile: async () => {
    if (failSave) throw new Error("disco lleno");
    return "ruta/falsa";
  },
  validateOutgoing: (mime: string) => (mime.startsWith("image/") ? "image" : "audio"),
}));

const conv = { id: "cv_1", organizationId: "org_1" };

describe("sandbox: lo que sale con foto se ve en «Probar agente»", () => {
  beforeEach(() => {
    inserts.length = 0;
    failSave = false;
  });

  it("la foto con su pie queda como asset (con el pie) y como mensaje saliente de la IA", async () => {
    const { persistTestMedia } = await import("@/server/ai/sandbox-persist");
    const ok = await persistTestMedia(conv, {
      data: Buffer.from("jpg"),
      mime: "image/jpeg",
      caption: "¡Tu cita está confirmada!",
      fileName: "atiende.jpg",
    });

    expect(ok).toBe(true);
    const asset = inserts.find((i) => i.table === "mediaAsset")!.values;
    expect(asset).toMatchObject({ kind: "image", mimeType: "image/jpeg", caption: "¡Tu cita está confirmada!", fetchStatus: "available" });
    const msg = inserts.find((i) => i.table === "message")!.values;
    expect(msg).toMatchObject({
      conversationId: "cv_1",
      direction: "out",
      type: "image",
      aiGenerated: true,
      origin: "ai",
      mediaAssetId: asset.id,
    });
  });

  it("si no se puede guardar devuelve false (para caer al texto) y no deja un mensaje a medias", async () => {
    failSave = true;
    const { persistTestMedia } = await import("@/server/ai/sandbox-persist");
    const ok = await persistTestMedia(conv, { data: Buffer.from("jpg"), mime: "image/jpeg", caption: "hola" });
    expect(ok).toBe(false);
    expect(inserts).toHaveLength(0);
  });

  it("el texto de la tarjeta sin foto también se guarda como mensaje", async () => {
    const { persistTestOutbound } = await import("@/server/ai/sandbox-persist");
    await persistTestOutbound(conv, "Hola, soy Elena");
    expect(inserts[0]?.values).toMatchObject({ type: "text", text: "Hola, soy Elena", direction: "out", origin: "ai" });
  });
});
