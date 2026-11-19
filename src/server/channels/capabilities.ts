import { CHANNEL_LABEL, type Channel } from "@/lib/channels";

/**
 * 014 — Capacidades declaradas por canal.
 *
 * El núcleo NO debe saber las reglas de WhatsApp: debe preguntarlas. Antes,
 * la ventana de 24 h y el "usa una plantilla aprobada" vivían incrustados en
 * el camino genérico de envío, así que cada canal nuevo tenía que pelearse con
 * suposiciones que no eran suyas — Instagram no tiene plantillas, y su salida
 * fuera de ventana es una etiqueta.
 *
 * Agregar un canal debería ser: escribir su adaptador y declarar aquí lo que
 * puede y no puede hacer.
 */

type OutsideWindowStrategy =
  /** Solo se puede reabrir con una plantilla aprobada (WhatsApp). */
  | "template"
  /** Se marca el mensaje como respuesta de agente humano (Instagram). */
  | "human_agent_tag"
  /** No hay forma: fuera de ventana no se envía. */
  | "none";

type ChannelCapabilities = {
  /** Etiqueta legible, para mensajes de error dirigidos al operador. */
  label: string;
  /** Ventana de servicio en ms desde el último entrante; null = sin ventana. */
  windowMs: number | null;
  /** Qué se puede hacer cuando la ventana está cerrada. */
  outsideWindow: OutsideWindowStrategy;
  /**
   * Con la etiqueta de agente humano (`human_agent_tag`), cuánto después del último entrante todavía se le puede
   * escribir a mano; null = no aplica. Pasado ese tiempo la plataforma rechaza el mensaje.
   */
  humanAgentWindowMs: number | null;
  /**
   * Ventana de un ANUNCIO (Click-to-…): cuánto dura el texto libre para quien llegó por uno, contada desde el mensaje
   * con `referral` (`conversation.ad_window_until`). null = el anuncio NO amplía el texto libre en este canal (en
   * WhatsApp los 72 h solo vuelven gratis las plantillas; el texto sigue siendo de 24 h).
   */
  adWindowMs: number | null;
  /** Límite de texto en BYTES (no caracteres); null = sin límite práctico. */
  maxTextBytes: number | null;
  /** ¿Se pueden mandar adjuntos por este canal hoy? */
  outboundMedia: boolean;
  /**
   * ¿El estado del mensaje avanza por webhook (entregado/leído)? Si no, la
   * aceptación de la plataforma es la confirmación y el mensaje nace `sent`
   * — sin esto se queda con el reloj puesto para siempre.
   */
  deliveryReceipts: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const HUMAN_AGENT_MS = 7 * DAY_MS;
const AD_WINDOW_MS = 3 * DAY_MS;

const CHANNEL_CAPABILITIES: Record<Channel, ChannelCapabilities> = {
  whatsapp: {
    label: CHANNEL_LABEL.whatsapp,
    windowMs: DAY_MS,
    outsideWindow: "template",
    humanAgentWindowMs: null,
    adWindowMs: null,
    maxTextBytes: null,
    outboundMedia: true,
    deliveryReceipts: true,
  },
  instagram: {
    label: CHANNEL_LABEL.instagram,
    windowMs: DAY_MS,
    outsideWindow: "human_agent_tag",
    humanAgentWindowMs: HUMAN_AGENT_MS,
    // Decisión del dueño: quien llega por un anuncio de Instagram tiene 72 h para texto libre. Solo tiene efecto
    // cuando la conversación trae `ad_window_until`.
    adWindowMs: AD_WINDOW_MS,
    // Meta corta en 1000 bytes: con acentos y emojis el margen real es menor
    // de lo que aparenta al contar caracteres.
    maxTextBytes: 1000,
    // No acepta el binario subido directo: `sendMediaMessage` lo resuelve
    // publicando el archivo en una URL firmada de vida corta que Meta
    // fetchea una sola vez (mismo mecanismo que ya usaban las notas de voz).
    outboundMedia: true,
    deliveryReceipts: false,
  },
  // 017: Messenger comparte la plataforma de mensajería de Meta con Instagram
  // (misma ventana de 24 h, misma etiqueta HUMAN_AGENT fuera de ella, sin
  // plantillas), pero admite textos más largos: 2000 caracteres. Se declara
  // en bytes para no ser más generoso que la plataforma con acentos y emojis.
  messenger: {
    label: CHANNEL_LABEL.messenger,
    windowMs: DAY_MS,
    outsideWindow: "human_agent_tag",
    humanAgentWindowMs: HUMAN_AGENT_MS,
    adWindowMs: AD_WINDOW_MS,
    maxTextBytes: 2000,
    // Mismo mecanismo de URL firmada que Instagram — ver comentario arriba.
    outboundMedia: true,
    deliveryReceipts: false,
  },
  // Telegram: sin ventana de servicio ni plantillas — un bot le puede
  // escribir a quien ya le escribió a él, sin límite de tiempo. Meta exige
  // todo ese aparato porque WhatsApp/Instagram/Messenger cobran por mensaje
  // fuera de ventana; Telegram no tiene ese modelo de negocio.
  telegram: {
    label: CHANNEL_LABEL.telegram,
    windowMs: null,
    outsideWindow: "none",
    humanAgentWindowMs: null,
    adWindowMs: null,
    // Límite real de la Bot API (en caracteres UTF-16, aquí se cuenta en
    // bytes como el resto — más estricto, nunca menos seguro).
    maxTextBytes: 4096,
    // A diferencia de Instagram/Messenger, la Bot API SÍ acepta el binario
    // directo (multipart en sendPhoto/sendVideo) — no necesita una URL
    // pública intermedia, así que no hay razón para tenerlo apagado.
    outboundMedia: true,
    deliveryReceipts: false,
  },
  // Correo: sin ventana ni plantillas — se le puede escribir a quien ya escribió, sin
  // límite de tiempo. Solo texto por ahora (los adjuntos no se envían ni se importan).
  email: {
    label: CHANNEL_LABEL.email,
    windowMs: null,
    outsideWindow: "none",
    humanAgentWindowMs: null,
    adWindowMs: null,
    maxTextBytes: 50_000,
    outboundMedia: false,
    deliveryReceipts: false,
  },
  // Chat web: el widget de la página del negocio. Sin ventana ni plantillas (el visitante ve la
  // respuesta cuando vuelve a abrir el chat). El mensaje queda guardado y el widget lo recoge por
  // sondeo, así que la aceptación al guardar es la confirmación. Los archivos del agente (fotos,
  // videos, audios, PDF) salen por una ruta pública protegida con la llave del visitante; el
  // visitante todavía no sube archivos.
  webchat: {
    label: CHANNEL_LABEL.webchat,
    windowMs: null,
    outsideWindow: "none",
    humanAgentWindowMs: null,
    adWindowMs: null,
    maxTextBytes: 4000,
    outboundMedia: true,
    deliveryReceipts: false,
  },
};

export function capabilitiesFor(channel: Channel): ChannelCapabilities {
  return CHANNEL_CAPABILITIES[channel] ?? CHANNEL_CAPABILITIES.whatsapp;
}

/**
 * ¿Se le puede escribir TEXTO LIBRE a este contacto ahora?
 *  - `open`: sin ventana (Telegram, Correo), dentro de la ventana normal o dentro de la de un anuncio.
 *  - `tagged`: la ventana normal pasó pero aún cabe la etiqueta de agente humano (Instagram / Messenger): sale solo.
 *  - `closed`: ya no hay forma de mandarle texto libre (WhatsApp pide plantilla).
 * Función pura, para decidirlo antes de intentar el envío y poder explicarlo.
 */
export type WindowState = "open" | "tagged" | "closed";

export function windowStateFor(
  channel: Channel,
  input: { lastInboundAt: Date | null; adWindowUntil?: Date | null; now?: Date }
): WindowState {
  const caps = capabilitiesFor(channel);
  if (caps.windowMs === null) return "open";
  const now = (input.now ?? new Date()).getTime();
  const last = input.lastInboundAt?.getTime() ?? null;
  if (last !== null && now - last < caps.windowMs) return "open";
  if (caps.adWindowMs !== null && input.adWindowUntil && input.adWindowUntil.getTime() > now) return "open";
  if (
    caps.outsideWindow === "human_agent_tag" &&
    caps.humanAgentWindowMs !== null &&
    last !== null &&
    now - last < caps.humanAgentWindowMs
  ) {
    return "tagged";
  }
  return "closed";
}

/** Mensaje paral operador cuando la ventana está cerrada, según el canal. */
export function windowClosedMessage(channel: Channel): string {
  const caps = capabilitiesFor(channel);
  switch (caps.outsideWindow) {
    case "template":
      return "La ventana de 24 horas está cerrada; usa una plantilla aprobada";
    case "human_agent_tag":
      // No se le pide nada al operador: el envío sale etiquetado solo.
      return "";
    case "none":
      return `La ventana de ${caps.label} está cerrada y este canal no permite reabrirla`;
  }
}

/** ¿Este texto cabe en el canal? */
export function textFits(channel: Channel, text: string): boolean {
  const max = capabilitiesFor(channel).maxTextBytes;
  if (max === null) return true;
  return Buffer.byteLength(text, "utf8") <= max;
}
