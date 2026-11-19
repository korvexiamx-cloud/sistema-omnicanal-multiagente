/**
 * Cliente de la Bot API de Telegram — por REST directo, sin SDK (misma regla
 * que el resto de los conectores). Único con un método que registra SU
 * PROPIO webhook (`setWebhook`): a diferencia de Meta, aquí no hay dashboard
 * donde el dueño pegue la URL a mano — el CRM se la dice al bot en cuanto
 * guarda el token.
 */

const TELEGRAM_API_BASE =
  process.env.TELEGRAM_API_BASE_URL ?? "https://api.telegram.org";

export class TelegramApiError extends Error {
  /** true = el token del bot es inválido o fue revocado (nunca un hipo). */
  isAuthError: boolean;
  constructor(message: string, opts: { isAuthError?: boolean } = {}) {
    super(message);
    this.name = "TelegramApiError";
    this.isAuthError = opts.isAuthError ?? false;
  }
}

async function callTelegram<T>(
  botToken: string,
  method: string,
  body?: Record<string, unknown>
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new TelegramApiError("No se pudo contactar Telegram");
  }

  const json = (await res.json().catch(() => null)) as
    | { ok: boolean; result?: T; description?: string; error_code?: number }
    | null;

  if (!json?.ok) {
    const code = json?.error_code;
    throw new TelegramApiError(json?.description ?? `Telegram respondió ${res.status}`, {
      // 401 = token inválido; 404 = bot borrado/token con formato viejo revocado.
      isAuthError: code === 401 || code === 404,
    });
  }
  return json.result as T;
}

type TelegramBotInfo = { id: number; username: string; first_name: string };

/** Prueba el token y devuelve datos del bot (contrato del botón "Probar"). */
export async function getMe(botToken: string): Promise<TelegramBotInfo> {
  return callTelegram<TelegramBotInfo>(botToken, "getMe");
}

/**
 * Descarga un adjunto entrante (nota de voz, foto, etc.): a diferencia de
 * Graph, Telegram separa "resuelve la ruta del archivo" (`getFile`, JSON) de
 * "descárgalo" (una URL estática bajo `/file/bot<token>/`) — dos peticiones,
 * sin token en la segunda URL más que el que ya lleva el path.
 */
export async function downloadTelegramFile(
  botToken: string,
  fileId: string,
  maxBytes: number
): Promise<{ data: Buffer; mimeType: string | null }> {
  const meta = await callTelegram<{ file_path?: string; file_size?: number }>(
    botToken,
    "getFile",
    { file_id: fileId }
  );
  if (!meta.file_path) throw new TelegramApiError("Telegram no entregó la ruta del archivo");
  if (meta.file_size && meta.file_size > maxBytes) {
    throw new TelegramApiError("El adjunto excede el límite de tamaño");
  }

  let res: Response;
  try {
    res = await fetch(`${TELEGRAM_API_BASE}/file/bot${botToken}/${meta.file_path}`);
  } catch {
    throw new TelegramApiError("No se pudo descargar el adjunto de Telegram");
  }
  if (!res.ok) {
    throw new TelegramApiError(`La descarga devolvió ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw new TelegramApiError("El adjunto excede el límite de tamaño");
  }
  return { data: buf, mimeType: res.headers.get("content-type") };
}

/**
 * Foto de perfil de un usuario: `getUserProfilePhotos` (la más reciente) →
 * `getFile` → descarga. Devuelve null si no tiene foto, la oculta por
 * privacidad o algo falla — la foto es opcional.
 */
export async function fetchTelegramProfilePhoto(
  botToken: string,
  userId: number | string
): Promise<Buffer | null> {
  try {
    const res = await callTelegram<{ photos?: { file_id: string; width: number }[][] }>(
      botToken,
      "getUserProfilePhotos",
      { user_id: userId, limit: 1 }
    );
    const sizes = res.photos?.[0];
    if (!sizes?.length) return null;
    // La más chica que cubra 128 px (o la mayor disponible): no se baja una foto enorme para reducirla.
    const pick = [...sizes].sort((a, b) => a.width - b.width).find((x) => x.width >= 128) ?? sizes[sizes.length - 1]!;
    const { data } = await downloadTelegramFile(botToken, pick.file_id, 5 * 1024 * 1024);
    return data;
  } catch {
    return null;
  }
}

/**
 * Registra el webhook del bot. `secretToken` viaja en cada entrega como el
 * header `X-Telegram-Bot-Api-Secret-Token` — Telegram lo hace por nosotros,
 * es la única firma que esta API ofrece.
 */
export async function setWebhook(
  botToken: string,
  url: string,
  secretToken: string
): Promise<void> {
  await callTelegram(botToken, "setWebhook", {
    url,
    secret_token: secretToken,
    allowed_updates: ["message"],
  });
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ message_id: number }> {
  return callTelegram<{ message_id: number }>(botToken, "sendMessage", {
    chat_id: chatId,
    text,
  });
}

/**
 * Sube y manda una foto, video, nota de voz o documento en una sola llamada (multipart)
 * — a diferencia de Graph, la Bot API no separa "sube el binario" de "manda
 * el mensaje". `sendPhoto`/`sendVideo`/`sendVoice` aceptan el adjunto binario
 * directo, sin pasar por una URL pública.
 */
const TELEGRAM_SEND_METHOD: Record<"photo" | "video" | "voice" | "document", string> = {
  photo: "sendPhoto",
  // PDF, Word, Excel…: llega como archivo descargable (la Bot API lo permite hasta 50 MB).
  document: "sendDocument",
  video: "sendVideo",
  // sendVoice espera ogg/opus (nota de voz nativa, con forma de onda); es lo
  // que ya genera la voz del agente y lo que manda el cliente desde Telegram.
  voice: "sendVoice",
};

export async function sendTelegramMedia(
  botToken: string,
  chatId: string,
  kind: "photo" | "video" | "voice" | "document",
  file: { data: Buffer | Uint8Array; mimeType: string; fileName?: string },
  caption?: string
): Promise<{ message_id: number }> {
  const form = new FormData();
  form.set("chat_id", chatId);
  if (caption) form.set("caption", caption);
  const bytes = new Uint8Array(file.data);
  form.set(kind, new Blob([bytes], { type: file.mimeType }), file.fileName ?? kind);

  let res: Response;
  try {
    res = await fetch(
      `${TELEGRAM_API_BASE}/bot${botToken}/${TELEGRAM_SEND_METHOD[kind]}`,
      { method: "POST", body: form }
    );
  } catch {
    throw new TelegramApiError("No se pudo contactar Telegram");
  }

  const json = (await res.json().catch(() => null)) as
    | { ok: boolean; result?: { message_id: number }; description?: string; error_code?: number }
    | null;
  if (!json?.ok) {
    const code = json?.error_code;
    throw new TelegramApiError(json?.description ?? `Telegram respondió ${res.status}`, {
      isAuthError: code === 401 || code === 404,
    });
  }
  return json.result!;
}
