import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isBigEmoji, parseSticker, previewBody, stickerBody, STICKERS } from "@/lib/chat-emoji";
import { CHAT_REF_TYPES, SLASH_COMMANDS } from "@/lib/team-chat";
import { ChatFileError, processAttachments } from "@/server/team-chat/files";

describe("stickers y emojis del chat", () => {
  it("un sticker se guarda y se reconoce por su id", () => {
    const s = STICKERS[0]!;
    expect(parseSticker(stickerBody(s.id))).toEqual(s);
    expect(parseSticker(":sticker:no-existe:")).toBeNull();
    expect(parseSticker("hola")).toBeNull();
  });

  it("la vista previa de un sticker es legible", () => {
    expect(previewBody(stickerBody("gracias"))).toBe("🙏 ¡Gracias!");
    expect(previewBody("hola")).toBe("hola");
  });

  it("hasta 3 emojis solos se pintan grandes; con texto, no", () => {
    expect(isBigEmoji("😀")).toBe(true);
    expect(isBigEmoji("👍 👍 👍")).toBe(true);
    expect(isBigEmoji("👍👍👍👍")).toBe(false);
    expect(isBigEmoji("hola 😀")).toBe(false);
    expect(isBigEmoji("")).toBe(false);
  });
});

describe("referencias de producto y ubicación", () => {
  it("existen como tipos y como comandos «/»", () => {
    expect(CHAT_REF_TYPES).toContain("product");
    expect(CHAT_REF_TYPES).toContain("location");
    expect(SLASH_COMMANDS.map((c) => c.cmd)).toEqual(expect.arrayContaining(["producto", "ubicacion"]));
  });
});

describe("videos del chat", () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(32)]);

  it("acepta un MP4 de verdad", async () => {
    const [p] = await processAttachments([{ name: "demo.mp4", type: "video/mp4", bytes: mp4 }]);
    expect(p!.attachment.kind).toBe("video");
    expect(p!.attachment.mime).toBe("video/mp4");
  });

  it("rechaza un archivo que dice ser video pero no lo es", async () => {
    await expect(processAttachments([{ name: "falso.mp4", type: "video/mp4", bytes: Buffer.from("hola mundo, no soy video") }])).rejects.toBeInstanceOf(ChatFileError);
  });

  it("rechaza videos de más de 25 MB", async () => {
    const big = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(26 * 1024 * 1024)]);
    await expect(processAttachments([{ name: "grande.mp4", type: "video/mp4", bytes: big }])).rejects.toThrow(/25 MB/);
  });
});

describe("el chat interno es independiente de la IA", () => {
  const roots = ["src/server/team-chat", "src/components/team-chat", "src/app/api/team-chat", "src/lib/team-chat.ts", "src/lib/chat-emoji.ts"];
  const files = (p: string): string[] =>
    statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(path.join(p, f))) : /\.(ts|tsx)$/.test(p) ? [p] : [];

  it("ningún archivo del chat de equipo importa el agente ni el proveedor de IA", () => {
    for (const f of roots.flatMap(files)) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/@\/server\/ai\b|@\/lib\/ai\b|server\/ai\/|chatJson/);
    }
  });
});
