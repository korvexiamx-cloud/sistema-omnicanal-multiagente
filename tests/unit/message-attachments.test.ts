import { describe, expect, it } from "vitest";
import { parseCustomMessages } from "@/lib/fixed-messages";
import {
  MAX_ATTACHMENTS,
  attachmentKindLabel,
  fileKindOf,
  parseAttachments,
  sniffAttachmentMime,
} from "@/lib/message-attachments";
import { attachmentsForRefs } from "@/server/ai/attachment-delivery";

const bytes = (...b: number[]) => Uint8Array.from([...b, ...new Array(Math.max(0, 16 - b.length)).fill(0)]);
const ascii = (s: string, pad = 16) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)).concat(new Array(pad).fill(0)));

describe("adjuntos de mensajes", () => {
  it("el tipo sale de los bytes, no del nombre", () => {
    expect(sniffAttachmentMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffAttachmentMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffAttachmentMime(ascii("%PDF-1.7\n"))).toBe("application/pdf");
    expect(sniffAttachmentMime(ascii("OggS\u0000\u0002"))).toBe("audio/ogg");
    expect(sniffAttachmentMime(ascii("\u0000\u0000\u0000\u0018ftypmp42"))).toBe("video/mp4");
    expect(sniffAttachmentMime(ascii("\u0000\u0000\u0000\u0018ftypM4A "))).toBe("audio/mp4");
    expect(sniffAttachmentMime(ascii("MZ-ejecutable-nada-que-ver"))).toBeNull();
    expect(sniffAttachmentMime(ascii("hi", 2))).toBeNull();
  });

  it("clasifica por MIME y rechaza lo no admitido", () => {
    expect(fileKindOf("image/webp")).toBe("image");
    expect(fileKindOf("audio/ogg; codecs=opus")).toBe("audio");
    expect(fileKindOf("application/pdf")).toBe("document");
    expect(fileKindOf("application/x-msdownload")).toBeNull();
    expect(fileKindOf("image/svg+xml")).toBeNull();
  });

  it("lee lo guardado sin tumbar nada con datos rotos y respeta el tope", () => {
    expect(parseAttachments(null)).toEqual([]);
    expect(parseAttachments([{ type: "nada" }, { type: "link", url: "javascript:alert(1)" }])).toEqual([]);
    const ok = parseAttachments([
      { type: "link", url: "https://example.com", label: "Sitio" },
      { type: "catalog", id: "cat_1" },
      { type: "file", assetId: "cmf-abcDEF123", mime: "image/png", name: "foto.png" },
    ]);
    expect(ok).toHaveLength(3);
    const many = parseAttachments(Array.from({ length: 30 }, (_, i) => ({ type: "catalog", id: `c${i}` })));
    expect(many).toHaveLength(MAX_ATTACHMENTS);
  });

  it("solo acepta ids de archivo con el prefijo propio", () => {
    expect(parseAttachments([{ type: "file", assetId: "../../etc/passwd", mime: "image/png", name: "x" }])).toEqual([]);
    expect(parseAttachments([{ type: "file", assetId: "catalog-abc", mime: "image/png", name: "x" }])).toEqual([]);
  });

  it("etiqueta cada tipo", () => {
    expect(attachmentKindLabel({ type: "location", id: "l" })).toBe("Ubicación");
    expect(attachmentKindLabel({ type: "file", assetId: "cmf-abcdef12", mime: "audio/ogg", name: "a" })).toBe("Audio");
  });

  it("los mensajes fijos propios conservan sus adjuntos", () => {
    const list = parseCustomMessages([
      { id: "cm_1", title: "Ubicación", text: "Estamos aquí", attachments: [{ type: "location", id: "loc_1" }] },
      { id: "cm_2", title: "Sin adjuntos", text: "Hola" },
    ]);
    expect(list[0]?.attachments).toEqual([{ type: "location", id: "loc_1" }]);
    expect(list[1]?.attachments).toBeUndefined();
  });

  it("junta los adjuntos de lo que el agente citó (Conocimiento y mensajes fijos)", () => {
    const kb = [
      { id: "kb_1", attachments: [{ type: "catalog", id: "cat_9" }] },
      { id: "kb_2", attachments: null },
    ];
    const customMessages = [{ id: "cm_1", title: "t", text: "x", attachments: [{ type: "link", url: "https://a.mx" }] }];
    const got = attachmentsForRefs(["kb_1", "cm_1", "kb_2", "inventado"], { kb, customMessages });
    expect(got).toEqual([
      { type: "catalog", id: "cat_9" },
      { type: "link", url: "https://a.mx" },
    ]);
    expect(attachmentsForRefs(undefined, { kb, customMessages })).toEqual([]);
  });
});
