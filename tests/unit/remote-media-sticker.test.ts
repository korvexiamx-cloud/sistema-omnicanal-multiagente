import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadAttachmentUrl } from "@/server/inbox/remote-media";

// IP pública literal: la guardia anti-SSRF resuelve el DNS y `cdn.test` no existe.
afterEach(() => vi.unstubAllGlobals());

describe("downloadAttachmentUrl con stickers de Messenger", () => {
  it("acepta un sticker de 300 KB (el tope de imagen, no el de 100 KB de WhatsApp)", async () => {
    const png = Buffer.alloc(300 * 1024, 1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(png, { status: 200, headers: { "content-type": "image/png" } }))
    );
    const r = await downloadAttachmentUrl("https://8.8.8.8/sticker.png", "sticker");
    expect(r?.mimeType).toBe("image/png");
    expect(r?.data.byteLength).toBe(300 * 1024);
  });

  it("devuelve null (sin romper) si la descarga falla", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 403 })));
    expect(await downloadAttachmentUrl("https://8.8.8.8/x.png", "sticker")).toBeNull();
  });
});
