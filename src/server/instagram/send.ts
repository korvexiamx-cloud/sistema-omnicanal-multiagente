import { MetaApiError } from "@/lib/meta/client";
import type { InstagramCredentials } from "@/server/instagram/credentials";

/**
 * 014 — Frontera de salida del canal de Instagram (Constitución II: todo
 * request a una plataforma pasa por un único módulo).
 *
 * Todo sale directo por la API de Meta (graph.instagram.com) con el token de
 * la cuenta profesional; devuelve el id del mensaje en la plataforma.
 */

export const IG_GRAPH_BASE =
  process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com";
export const IG_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION ?? "v25.0";

type InstagramSendResult = { platformMessageId: string };

/**
 * Envía texto. `recipient` es el IGSID (sin el prefijo `ig:`).
 */
export async function sendInstagramText(input: {
  credentials: InstagramCredentials;
  recipient: string;
  text: string;
  /** Fuera de la ventana de 24 h Instagram solo admite HUMAN_AGENT. */
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  return sendViaMeta(input);
}

/**
 * Indicador «escribiendo…» (`typing_on`) o acuse de lectura (`mark_seen`) por
 * la API de mensajería de Instagram. El «escribiendo…» dura hasta ~20 s o
 * hasta que llega el mensaje real. Best-effort: quien lo llama no debe
 * bloquear la respuesta si esto falla.
 */
export async function sendInstagramSenderAction(input: {
  credentials: InstagramCredentials;
  recipient: string;
  action: "typing_on" | "mark_seen";
}): Promise<void> {
  const { credentials } = input;
  await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: { id: input.recipient },
        sender_action: input.action,
      }),
    }
  );
}

/**
 * Reacciona (`react`, «love» para el corazón) o quita la reacción (`unreact`, emoji null) a un mensaje del cliente.
 * `messageId` es el `mid` crudo de Meta (sin el prefijo `ig_` del CRM).
 */
export async function sendInstagramReaction(input: {
  credentials: InstagramCredentials;
  recipient: string;
  messageId: string;
  emoji: string | null;
}): Promise<void> {
  const { credentials } = input;
  await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: { id: input.recipient },
        sender_action: input.emoji ? "react" : "unreact",
        payload: input.emoji
          ? { message_id: input.messageId, reaction: "love" }
          : { message_id: input.messageId },
      }),
    }
  );
}

/**
 * Voz — nota de audio saliente. Solo Meta directo: Instagram (a diferencia
 * de WhatsApp) no acepta el binario subido, exige `payload.url` alcanzable
 * por sus servidores.
 */
export async function sendInstagramAudio(input: {
  credentials: InstagramCredentials;
  recipient: string;
  audioUrl: string;
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  const { credentials } = input;
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: { attachment: { type: "audio", payload: { url: input.audioUrl } } },
  };
  if (input.humanAgentTag) {
    body.messaging_type = "MESSAGE_TAG";
    body.tag = "HUMAN_AGENT";
  }
  const res = await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  const id = (res as { message_id?: string }).message_id ?? `ig_${Date.now()}`;
  return { platformMessageId: String(id) };
}

/**
 * Foto/video saliente — mismo mecanismo de URL pública que `sendInstagramAudio`
 * (Instagram no acepta el binario subido directo). El Send API de Meta no
 * admite pie de foto en el `attachment`: si hay caption, se manda como texto
 * aparte (lo resuelve `sendMediaMessage` en `server/inbox/send.ts`).
 */
export async function sendInstagramMedia(input: {
  credentials: InstagramCredentials;
  recipient: string;
  /** `file` = documento (PDF, Word…): attachment de tipo `file` del Send API. */
  kind: "image" | "video" | "file";
  mediaUrl: string;
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  const { credentials } = input;
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: { attachment: { type: input.kind, payload: { url: input.mediaUrl } } },
  };
  if (input.humanAgentTag) {
    body.messaging_type = "MESSAGE_TAG";
    body.tag = "HUMAN_AGENT";
  }
  const res = await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  const id = (res as { message_id?: string }).message_id ?? `ig_${Date.now()}`;
  return { platformMessageId: String(id) };
}

async function sendViaMeta(input: {
  credentials: InstagramCredentials;
  recipient: string;
  text: string;
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  const { credentials } = input;
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: { text: input.text },
  };
  if (input.humanAgentTag) {
    body.messaging_type = "MESSAGE_TAG";
    body.tag = "HUMAN_AGENT";
  }

  // El host es graph.instagram.com, NO graph.facebook.com: es el error mas
  // comun de esta integracion y devuelve un fallo de permisos que despista.
  const res = await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );

  const id = (res as { message_id?: string }).message_id ?? `ig_${Date.now()}`;
  return { platformMessageId: String(id) };
}

/**
 * Traduce los fallos de la plataforma al MetaApiError que el resto del
 * CRM ya sabe interpretar (incluido `isAuthError`, que distingue token muerto
 * de hipo transitorio y costó un incidente aprender).
 */
async function fetchJson(
  url: string,
  init: RequestInit
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (cause) {
    throw new MetaApiError("No se pudo contactar la API de Instagram", {
      status: 0,
      details: cause,
    });
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON: se conserva el texto crudo
  }

  if (!res.ok) {
    const err = json as
      | { error?: { message?: string; code?: number } | string }
      | null;
    const message =
      typeof err?.error === "string"
        ? err.error
        : err?.error?.message ?? `HTTP ${res.status}`;
    const code = typeof err?.error === "object" ? err.error?.code ?? null : null;
    throw new MetaApiError(message, {
      status: res.status,
      code,
      details: json ?? text,
    });
  }
  return json;
}
