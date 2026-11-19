import { explainProfileError, metaSubcode, pickDisplayName } from "@/lib/profile-lookup";
import { getEnv } from "@/lib/env";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import type { MessengerCredentials } from "@/server/messenger/credentials";

/**
 * 017 — Frontera de salida del canal de Messenger (Constitución II: todo
 * request a una plataforma pasa por un único módulo).
 *
 * Todo sale directo por Meta: `graph.facebook.com`, el MISMO host que
 * WhatsApp, así que reutiliza el cliente de Graph que ya existe
 * (`graphRequest`): misma versión de API, mismo `META_GRAPH_BASE_URL` (y por
 * tanto el mismo mock en pruebas) y los mismos errores tipados que el resto
 * del CRM ya interpreta.
 */

type MessengerSendResult = { platformMessageId: string };

/**
 * Cuerpo del envío por Meta. Separado para poder afirmarlo en una prueba sin
 * red: la etiqueta de agente humano es lo único que distingue un envío dentro
 * de la ventana de uno fuera, y equivocarla no da error de compilación — da un
 * 400 de Meta en producción a las 2 de la mañana.
 */
export function buildMessengerSendBody(input: {
  recipient: string;
  text: string;
  humanAgentTag: boolean;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: { text: input.text },
    // RESPONSE dentro de la ventana estándar de 24 h. Fuera, Messenger no
    // tiene plantillas: la única vía es la etiqueta HUMAN_AGENT (7 días).
    messaging_type: input.humanAgentTag ? "MESSAGE_TAG" : "RESPONSE",
  };
  if (input.humanAgentTag) body.tag = "HUMAN_AGENT";
  return body;
}

/**
 * Envía texto. `recipient` es el PSID (sin el prefijo `fb:`).
 */
export async function sendMessengerText(input: {
  credentials: MessengerCredentials;
  recipient: string;
  text: string;
  humanAgentTag?: boolean;
}): Promise<MessengerSendResult> {
  return sendViaMeta(input);
}

/**
 * Indicador «escribiendo…» (`typing_on`) o acuse de lectura (`mark_seen`) por
 * el Send API de la página. El «escribiendo…» dura hasta ~20 s o hasta que
 * llega el mensaje real. Best-effort: quien lo llama no debe bloquear la
 * respuesta si esto falla.
 */
export async function sendMessengerSenderAction(input: {
  credentials: MessengerCredentials;
  recipient: string;
  action: "typing_on" | "mark_seen";
}): Promise<void> {
  const { pageId } = input.credentials;
  if (!pageId) {
    throw new MetaApiError(
      "La conexión de Messenger no tiene ID de página para enviar",
      { status: 400 }
    );
  }
  await graphRequest(`${pageId}/messages`, {
    method: "POST",
    token: input.credentials.token,
    body: {
      recipient: { id: input.recipient },
      sender_action: input.action,
    },
  });
}

/**
 * Reacciona (`react`, con el emoji) o quita la reacción (`unreact`, emoji null) a un mensaje del cliente por el Send
 * API de la página. `messageId` es el `mid` crudo de Meta (sin el prefijo `fb_` del CRM).
 */
export async function sendMessengerReaction(input: {
  credentials: MessengerCredentials;
  recipient: string;
  messageId: string;
  emoji: string | null;
}): Promise<void> {
  const { pageId } = input.credentials;
  if (!pageId) {
    throw new MetaApiError(
      "La conexión de Messenger no tiene ID de página para enviar",
      { status: 400 }
    );
  }
  await graphRequest(`${pageId}/messages`, {
    method: "POST",
    token: input.credentials.token,
    body: {
      recipient: { id: input.recipient },
      sender_action: input.emoji ? "react" : "unreact",
      payload: input.emoji
        ? { message_id: input.messageId, reaction: input.emoji }
        : { message_id: input.messageId },
    },
  });
}

/**
 * Voz — nota de audio saliente. Solo Meta directo: Messenger (a diferencia de
 * WhatsApp) no acepta el binario subido, exige `payload.url` alcanzable por
 * sus servidores.
 */
export async function sendMessengerAudio(input: {
  credentials: MessengerCredentials;
  recipient: string;
  audioUrl: string;
  humanAgentTag?: boolean;
}): Promise<MessengerSendResult> {
  const { pageId } = input.credentials;
  if (!pageId) {
    throw new MetaApiError(
      "La conexión de Messenger no tiene ID de página para enviar",
      { status: 400 }
    );
  }
  const res = await graphRequest<{
    message_id?: string;
    messages?: { id: string }[];
  }>(`${pageId}/messages`, {
    method: "POST",
    token: input.credentials.token,
    body: {
      recipient: { id: input.recipient },
      message: {
        attachment: { type: "audio", payload: { url: input.audioUrl } },
      },
      messaging_type: input.humanAgentTag ? "MESSAGE_TAG" : "RESPONSE",
      ...(input.humanAgentTag ? { tag: "HUMAN_AGENT" } : {}),
    },
  });
  const id = res.message_id ?? res.messages?.[0]?.id;
  if (!id) {
    throw new MetaApiError("Meta no devolvió ID de mensaje", { status: 502 });
  }
  return { platformMessageId: String(id) };
}

/**
 * Foto/video saliente — mismo mecanismo de URL pública que `sendMessengerAudio`
 * (Messenger no acepta el binario subido directo). El Send API de Meta no
 * admite pie de foto en el `attachment`: si hay caption, se manda como texto
 * aparte (lo resuelve `sendMediaMessage` en `server/inbox/send.ts`).
 */
export async function sendMessengerMedia(input: {
  credentials: MessengerCredentials;
  recipient: string;
  /** `file` = documento (PDF, Word…): attachment de tipo `file` del Send API. */
  kind: "image" | "video" | "file";
  mediaUrl: string;
  /**
   * Los bytes del archivo. Si vienen, se intenta PRIMERO subirlos directo en el mismo request (multipart
   * `filedata`): no depende de que los servidores de Meta alcancen `mediaUrl`, que fallaba con
   * «(#100) Upload failed». Si esa subida falla, se cae al camino de la URL pública.
   */
  file?: { data: Buffer; mimeType: string; fileName?: string };
  humanAgentTag?: boolean;
}): Promise<MessengerSendResult> {
  const { pageId } = input.credentials;
  if (!pageId) {
    throw new MetaApiError(
      "La conexión de Messenger no tiene ID de página para enviar",
      { status: 400 }
    );
  }
  if (input.file) {
    try {
      return await sendMessengerFile({
        token: input.credentials.token,
        pageId,
        recipient: input.recipient,
        kind: input.kind,
        file: input.file,
        humanAgentTag: input.humanAgentTag ?? false,
      });
    } catch (err) {
      // Un token vencido no se arregla con la URL: que suba tal cual. Lo demás, se reintenta por URL pública.
      if (err instanceof MetaApiError && err.isAuthError) throw err;
      console.warn(`[messenger] la subida directa del adjunto falló (${describeMetaError(err)}); se prueba por URL pública`);
    }
  }
  const res = await graphRequest<{
    message_id?: string;
    messages?: { id: string }[];
  }>(`${pageId}/messages`, {
    method: "POST",
    token: input.credentials.token,
    body: {
      recipient: { id: input.recipient },
      message: {
        attachment: { type: input.kind, payload: { url: input.mediaUrl } },
      },
      messaging_type: input.humanAgentTag ? "MESSAGE_TAG" : "RESPONSE",
      ...(input.humanAgentTag ? { tag: "HUMAN_AGENT" } : {}),
    },
  });
  const id = res.message_id ?? res.messages?.[0]?.id;
  if (!id) {
    throw new MetaApiError("Meta no devolvió ID de mensaje", { status: 502 });
  }
  return { platformMessageId: String(id) };
}

/**
 * Meta responde `{ recipient_id, message_id }`; el mock de Graph del entorno
 * de pruebas responde con la forma de WhatsApp (`messages[0].id`), y se
 * aceptan las dos para que el mismo código sirva en ambos.
 */
async function sendViaMeta(input: {
  credentials: MessengerCredentials;
  recipient: string;
  text: string;
  humanAgentTag?: boolean;
}): Promise<MessengerSendResult> {
  const { pageId } = input.credentials;
  if (!pageId) {
    throw new MetaApiError(
      "La conexión de Messenger no tiene ID de página para enviar",
      { status: 400 }
    );
  }
  const res = await graphRequest<{
    message_id?: string;
    messages?: { id: string }[];
  }>(`${pageId}/messages`, {
    method: "POST",
    token: input.credentials.token,
    body: buildMessengerSendBody({
      recipient: input.recipient,
      text: input.text,
      humanAgentTag: input.humanAgentTag ?? false,
    }),
  });
  const id = res.message_id ?? res.messages?.[0]?.id;
  if (!id) {
    throw new MetaApiError("Meta no devolvió ID de mensaje", { status: 502 });
  }
  return { platformMessageId: String(id) };
}

/** Mensaje de un error de Meta con lo que sirve para diagnosticar (código, subcódigo, fbtrace_id). */
export function describeMetaError(err: unknown): string {
  if (!(err instanceof MetaApiError)) return err instanceof Error ? err.message : String(err);
  const d = err.details as { error?: { error_subcode?: number; fbtrace_id?: string; error_user_msg?: string } } | null;
  const parts = [err.message, `http ${err.status}`];
  if (err.code != null) parts.push(`code ${err.code}`);
  if (d?.error?.error_subcode != null) parts.push(`subcode ${d.error.error_subcode}`);
  if (d?.error?.error_user_msg) parts.push(d.error.error_user_msg);
  if (d?.error?.fbtrace_id) parts.push(`fbtrace_id ${d.error.fbtrace_id}`);
  return parts.join(" · ");
}

/**
 * Envío de un adjunto SUBIENDO el archivo en el mismo request (multipart, campo `filedata`), como documenta el
 * Send API de Messenger. A diferencia de `payload.url`, Meta no tiene que descargar nada de nuestro servidor.
 */
async function sendMessengerFile(input: {
  token: string;
  pageId: string;
  recipient: string;
  kind: "image" | "video" | "file";
  file: { data: Buffer; mimeType: string; fileName?: string };
  humanAgentTag: boolean;
}): Promise<MessengerSendResult> {
  const env = getEnv();
  const form = new FormData();
  form.set("recipient", JSON.stringify({ id: input.recipient }));
  form.set("message", JSON.stringify({ attachment: { type: input.kind, payload: { is_reusable: false } } }));
  form.set("messaging_type", input.humanAgentTag ? "MESSAGE_TAG" : "RESPONSE");
  if (input.humanAgentTag) form.set("tag", "HUMAN_AGENT");
  form.set(
    "filedata",
    new Blob([new Uint8Array(input.file.data)], { type: input.file.mimeType }),
    input.file.fileName ?? "adjunto"
  );

  let res: Response;
  try {
    res = await fetch(`${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/${input.pageId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}` },
      body: form,
    });
  } catch (cause) {
    throw new MetaApiError("No se pudo contactar la API de Meta", { status: 0, details: cause });
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON: se conserva el texto crudo en details
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; code?: number; type?: string } } | null)?.error;
    throw new MetaApiError(err?.message ?? `Meta respondió ${res.status}`, {
      status: res.status,
      code: err?.code ?? null,
      type: err?.type ?? null,
      details: json ?? text,
    });
  }
  const ok = json as { message_id?: string; messages?: { id: string }[] } | null;
  const id = ok?.message_id ?? ok?.messages?.[0]?.id;
  if (!id) throw new MetaApiError("Meta no devolvió ID de mensaje", { status: 502 });
  return { platformMessageId: String(id) };
}

/** Lo que se pudo saber de quien escribe. `error` explica POR QUÉ no hay nombre (solo si no lo hay). */
export type ProfileLookup = { name: string | null; picUrl: string | null; error: string | null };

/**
 * Perfil público de quien escribe (nombre y foto). El webhook de Messenger de Meta no trae nombre ni foto —solo el
 * PSID—, y un contacto llamado «Contacto de Messenger» o «8371…» en la bandeja es inservible paral operador.
 *
 * 1) Se pide el perfil por PSID. Ojo: Meta solo lo entrega a las personas SIN rol en la app si la app tiene aprobado
 *    «Business Asset User Profile Access» (acceso avanzado, por revisión); si no, responde vacío o con error.
 * 2) Si no hubo nombre y se conoce el mensaje, se intenta con quién lo mandó (`from` del propio mensaje).
 * 3) Si tampoco, queda el nombre de respaldo y `error` dice el motivo real (en el log y para la pantalla).
 *
 * Nunca lanza: un mensaje jamás se bloquea por un nombre.
 */
export async function fetchMessengerProfile(
  credentials: MessengerCredentials,
  psid: string,
  opts: { messageId?: string | null } = {}
): Promise<ProfileLookup> {
  let name: string | null = null;
  let picUrl: string | null = null;
  let error: string | null = null;
  try {
    const res = await graphRequest<{
      first_name?: string;
      last_name?: string;
      name?: string;
      profile_pic?: string;
    }>(`${psid}?fields=first_name,last_name,profile_pic`, { token: credentials.token });
    name = pickDisplayName(res);
    picUrl = typeof res.profile_pic === "string" && res.profile_pic ? res.profile_pic : null;
  } catch (err) {
    error =
      err instanceof MetaApiError
        ? explainProfileError("messenger", {
            status: err.status,
            code: err.code,
            subcode: metaSubcode(err.details),
            message: err.message,
          })
        : "No se pudo consultar el perfil en Meta.";
    console.warn(`[messenger] Meta no entregó el perfil de ${psid}: ${error}`, err instanceof Error ? err.message : err);
  }
  if (!name && opts.messageId) {
    try {
      const msg = await graphRequest<{ from?: { name?: string } }>(`${encodeURIComponent(opts.messageId)}?fields=from`, {
        token: credentials.token,
      });
      const fromName = msg.from?.name?.trim();
      if (fromName) name = fromName;
    } catch {
      /* sin respaldo: queda el motivo de arriba */
    }
  }
  if (name) return { name, picUrl, error: null };
  return {
    name: null,
    picUrl,
    error: error ?? "Meta no devolvió el nombre de esta persona (a la app le falta «Business Asset User Profile Access»).",
  };
}
