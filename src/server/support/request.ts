import { apiError } from "@/lib/api";
import { SUPPORT_MAX_FILES, SUPPORT_TEXT_MAX, isSupportSticker } from "@/lib/support-chat";
import { processSupportFiles, SupportFileError, type SupportProcessed } from "@/server/support/files";

export type ParsedSupportRequest =
  | { ok: true; text: string; sticker: string | null; name: string | null; files: SupportProcessed }
  | { ok: false; response: Response };

/**
 * Lee lo que se manda al chat: JSON (solo texto o sticker) o multipart (texto + archivos). Valida que haya ALGO que enviar
 * y que los archivos sean de verdad lo que dicen ser (se reducen y revisan antes de guardar nada).
 */
export async function parseSupportRequest(req: Request): Promise<ParsedSupportRequest> {
  let text = "";
  let sticker: string | null = null;
  let name: string | null = null;
  let incoming: { name: string; type: string; bytes: Buffer }[] = [];

  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return { ok: false, response: apiError(400, "invalid_body", "No se pudo leer el mensaje") };
    text = String(form.get("text") ?? "");
    sticker = String(form.get("sticker") ?? "") || null;
    name = String(form.get("name") ?? "") || null;
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
    if (files.length > SUPPORT_MAX_FILES) {
      return { ok: false, response: apiError(422, "too_many_files", `Máximo ${SUPPORT_MAX_FILES} archivos por mensaje.`) };
    }
    incoming = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) })));
  } else {
    const body = (await req.json().catch(() => null)) as { text?: unknown; sticker?: unknown; name?: unknown } | null;
    if (!body || typeof body !== "object") return { ok: false, response: apiError(400, "invalid_body", "Cuerpo inválido") };
    text = typeof body.text === "string" ? body.text : "";
    sticker = typeof body.sticker === "string" && body.sticker ? body.sticker : null;
    name = typeof body.name === "string" && body.name.trim() ? body.name : null;
  }

  text = text.trim();
  if (text.length > SUPPORT_TEXT_MAX) return { ok: false, response: apiError(422, "too_long", `Máximo ${SUPPORT_TEXT_MAX} caracteres.`) };
  if (sticker && !isSupportSticker(sticker)) return { ok: false, response: apiError(422, "invalid_sticker", "Sticker no válido") };
  if (name) name = name.trim().slice(0, 60);
  if (!text && !sticker && incoming.length === 0) return { ok: false, response: apiError(422, "empty", "Escribe un mensaje") };

  let files: SupportProcessed;
  try {
    files = await processSupportFiles(incoming);
  } catch (err) {
    if (err instanceof SupportFileError) return { ok: false, response: apiError(err.status, "invalid_file", err.message) };
    throw err;
  }
  return { ok: true, text, sticker, name, files };
}
