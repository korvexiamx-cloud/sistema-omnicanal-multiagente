import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CHAT_REF_PAGE, SLASH_COMMANDS, findSlashContext, mentionToken } from "@/lib/team-chat";
import { ChatFileError, processAttachments, safeFileName } from "@/server/team-chat/files";
import { cleanRefs } from "@/server/team-chat/refs";

describe("comandos con «/»", () => {
  it("detecta el comando al inicio o tras un espacio", () => {
    expect(findSlashContext("/ti", 3)).toEqual({ start: 0, query: "ti" });
    expect(findSlashContext("mira /fac", 9)).toEqual({ start: 5, query: "fac" });
    expect(findSlashContext("/", 1)).toEqual({ start: 0, query: "" });
  });
  it("no se confunde con una ruta o una fracción", () => {
    expect(findSlashContext("a/b", 3)).toBeNull();
    expect(findSlashContext("http://x", 8)).toBeNull();
    expect(findSlashContext("1/2 ", 4)).toBeNull();
  });
  it("hay un comando por tipo de referencia y cada uno exige su página", () => {
    expect(SLASH_COMMANDS.map((c) => c.type)).toEqual(["task", "ticket", "invoice", "receipt", "product", "location"]);
    expect(CHAT_REF_PAGE.invoice).toBe("invoicing");
    expect(CHAT_REF_PAGE.receipt).toBe("invoicing");
  });
});

describe("menciones", () => {
  it("usa el primer nombre, o el completo si hay homónimos", () => {
    const ana = { userId: "1", name: "Ana López" };
    const ana2 = { userId: "2", name: "Ana Ruiz" };
    const luis = { userId: "3", name: "Luis Soto" };
    expect(mentionToken(luis, [ana, luis])).toBe("Luis");
    expect(mentionToken(ana, [ana, ana2])).toBe("Ana_López");
  });
});

describe("referencias", () => {
  it("limpia tipos inválidos, repetidos y pone tope", () => {
    const out = cleanRefs([
      { type: "task", id: "a" },
      { type: "task", id: "a" },
      { type: "hack", id: "b" },
      { type: "ticket" },
      { type: "invoice", id: "c" },
    ]);
    expect(out).toEqual([
      { type: "task", id: "a" },
      { type: "invoice", id: "c" },
    ]);
    expect(cleanRefs("no es lista")).toEqual([]);
    expect(cleanRefs(Array.from({ length: 20 }, (_, i) => ({ type: "task", id: `t${i}` }))).length).toBe(5);
  });
});

describe("archivos del chat", () => {
  const png = () => sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#336699" } }).png().toBuffer();

  it("una imagen se valida por contenido y se reduce a webp ≤1600 px", async () => {
    const [p] = await processAttachments([{ name: "foto.png", type: "image/png", bytes: await png() }]);
    expect(p!.attachment.kind).toBe("image");
    expect(p!.attachment.mime).toBe("image/webp");
    const meta = await sharp(p!.data).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1600);
  });
  it("un «.png» que no es imagen se rechaza", async () => {
    await expect(processAttachments([{ name: "x.png", type: "image/png", bytes: Buffer.from("no soy imagen") }])).rejects.toBeInstanceOf(ChatFileError);
  });
  it("solo documentos permitidos, con extensión que coincide", async () => {
    const ok = await processAttachments([{ name: "informe.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4") }]);
    expect(ok[0]!.attachment.kind).toBe("file");
    await expect(processAttachments([{ name: "virus.exe", type: "application/octet-stream", bytes: Buffer.from("MZ") }])).rejects.toBeInstanceOf(ChatFileError);
    await expect(processAttachments([{ name: "doc.html", type: "text/html", bytes: Buffer.from("<script>") }])).rejects.toBeInstanceOf(ChatFileError);
    await expect(processAttachments([{ name: "falso.pdf", type: "text/plain", bytes: Buffer.from("x") }])).rejects.toBeInstanceOf(ChatFileError);
  });
  it("tope de archivos y de peso", async () => {
    const f = { name: "a.txt", type: "text/plain", bytes: Buffer.from("hola") };
    await expect(processAttachments([f, f, f, f, f])).rejects.toBeInstanceOf(ChatFileError);
    await expect(processAttachments([{ name: "grande.pdf", type: "application/pdf", bytes: Buffer.alloc(10 * 1024 * 1024 + 1) }])).rejects.toBeInstanceOf(ChatFileError);
  });
  it("el nombre no puede traer rutas", () => {
    expect(safeFileName("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(safeFileName("   ")).toBe("archivo");
  });
});
