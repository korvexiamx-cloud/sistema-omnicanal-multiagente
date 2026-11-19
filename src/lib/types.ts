/** DTOs que viajan por la API interna (lado cliente). */

import type { Channel } from "@/lib/channels";
import type { TagLite } from "@/lib/tags";
import type { BlockInfo } from "@/lib/contact-block";
import type { ReadingDto } from "@/lib/doc-insight";

export type ConversationDto = {
  id: string;
  /** 014: canal de la conversacion, para el distintivo de la bandeja. */
  channel: Channel;
  contact: {
    id: string;
    name: string;
    phone: string | null;
    photoUrl?: string | null;
    /** ID que el canal da al contacto (PSID de Messenger, IGSID, chat de Telegram…); null en WhatsApp/Correo. */
    channelId?: string | null;
  };
  stageName: string | null;
  aiEnabled: boolean;
  /** ISO si los seguimientos automáticos están pausados (dijo no / evaluando). */
  followupsPausedAt: string | null;
  /** ISO de la próxima cita agendada del contacto; con una, no se mandan seguimientos. */
  nextBookingAt?: string | null;
  /** ISO hasta cuándo dura la ventana gratis de 72 h de un anuncio Click-to-WhatsApp; null = no vino de un anuncio. */
  adWindowUntil?: string | null;
  assignedUserId: string | null;
  assignedTeamId: string | null;
  handoffAt: string | null;
  handoffReason: string | null;
  /** Hay atención humana Y todavía falta que una persona conteste (enciende el aviso de la Bandeja). */
  awaitingHuman: boolean;
  lastInboundAt: string | null;
  /** Último mensaje que salió (IA o humano): base de la alerta de atraso. */
  lastOutboundAt: string | null;
  /** Del lead: monto en centavos, moneda y prioridad (NULL = nadie lo capturó). */
  leadAmountCents: number | null;
  leadCurrency: string | null;
  leadPriority: "alta" | "media" | "baja" | null;
  lastMessageAt: string | null;
  unreadCount: number;
  windowOpen: boolean;
  windowRemainingMs: number;
  preview: string | null;
  /** Etiquetas del contacto (independientes del pipeline). */
  tags: TagLite[];
  /** Bloqueo INTERNO del contacto en el CRM (null = no está bloqueado). */
  blocked: BlockInfo | null;
};

/** 008 — Adjunto de un mensaje, para previsualización en el hilo. */
export type MessageMediaDto = {
  assetId: string;
  kind:
    | "image"
    | "video"
    | "audio"
    | "document"
    | "sticker"
    | "location"
    | "contacts";
  mimeType: string | null;
  fileName: string | null;
  fileSize: number | null;
  caption: string | null;
  fetchStatus: "available" | "pending" | "failed";
  /** location {latitude, longitude, name?, address?} / contacts (subset). */
  payload: unknown;
  /** Lo que el sistema leyó (sin IA) del archivo del cliente; null/ausente = no se leyó. */
  reading?: ReadingDto | null;
};

export type MessageDto = {
  id: string;
  conversationId: string;
  direction: "in" | "out";
  type: string;
  text: string | null;
  status: "pending" | "sent" | "delivered" | "read" | "failed";
  /** Motivo del fallo en lenguaje llano cuando status = "failed". */
  error: string | null;
  aiGenerated: boolean;
  /** Agente humano del CRM que lo mandó (null: IA, cliente o el teléfono). */
  sentByUserId: string | null;
  /** 008 — Origen del saliente (en entrantes viene 'operator' y se ignora). */
  origin: "ai" | "operator" | "manual" | "template";
  /** Reacción (emoji) del cliente a este mensaje; null = ninguna. */
  reactionIn: string | null;
  /** Reacción (emoji) del negocio a este mensaje del cliente; null = ninguna. */
  reactionOut: string | null;
  media: MessageMediaDto | null;
  createdAt: string;
};

export type TemplateDto = {
  id: string;
  name: string;
  language: string;
  category: string;
  body: string;
  status: "draft" | "pending" | "approved" | "rejected";
  rejectionReason: string | null;
};

export type BulkCampaignDto = {
  id: string;
  name: string;
  templateName: string;
  status: "running" | "done" | "cancelled";
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  createdAt: string;
  finishedAt: string | null;
};

export type BulkRecipientDto = {
  id: string;
  contactName: string;
  status: "pending" | "sent" | "skipped" | "failed";
  errorMessage: string | null;
  sentAt: string | null;
};

export type StageDto = {
  id: string;
  name: string;
  position: number;
  kind: "open" | "won" | "lost";
  agentInstructions: string | null;
  /** Etapa del equipo (modo staff). */
  isStaff?: boolean;
};

/** Un dato de la ficha. Escalar a propósito: ver `server/bot/ficha`. */
export type FichaValue = string | number | boolean;

/**
 * Ficha de calificación del lead. Claves libres: cada negocio califica
 * distinto, así que las define quien pregunta —el agente o el dueño— y el CRM
 * no las cablea.
 */
export type FichaDto = Record<string, FichaValue>;

export type ContactDto = {
  id: string;
  name: string;
  /** null en contactos que llegaron solo con BSUID (003). */
  phone: string | null;
  /** Foto de perfil (volumen propio); null/ausente = iniciales. */
  photoUrl?: string | null;
  /** Canal por el que escribió (WhatsApp, Instagram, Messenger, Telegram). */
  channel?: Channel;
  /** ID del canal (Telegram, Instagram, Messenger); null en WhatsApp. */
  externalId?: string | null;
  notes: string | null;
  /** Etapa del embudo del lead asociado; null si el contacto no tiene lead. */
  stageName: string | null;
  archivedAt: string | null;
  /** Bloqueo INTERNO del CRM (null = no está bloqueado). */
  blocked?: BlockInfo | null;
  /** De dónde salió el prospecto, capturada o deducida. */
  source?: SourceDto;
  /** Prioridad del lead asociado; null si nadie la fijó. */
  priority?: PriorityValue | null;
  /** Lo que se sabe del lead. `{}` mientras nadie haya calificado. */
  ficha?: FichaDto;
};

/* ============================================================
 * Bitácora de etapas
 * ============================================================ */

/** Por qué se perdió un trato. Lista corta a propósito: una taxonomía larga
 *  se responde "otro" y deja de informar. */
export type LossReason =
  | "precio"
  | "no_es_perfil"
  | "sin_presupuesto"
  | "eligio_otro"
  | "nunca_contesto"
  | "otro";

export const LOSS_REASON_LABEL: Record<LossReason, string> = {
  precio: "Le pareció caro",
  no_es_perfil: "No era el perfil",
  sin_presupuesto: "Sin presupuesto ahora",
  eligio_otro: "Se fue con otro",
  nunca_contesto: "Nunca contestó",
  otro: "Otro",
};

/** Quién provocó un movimiento de etapa. */
export type StageChangeSource = "dueno" | "bot" | "sistema" | "migracion";

/* ============================================================
 * Fuente del prospecto
 * ============================================================ */

export type SourceValue =
  | "anuncio"
  | "organico"
  | "referido"
  | "conocido"
  | "otro";

export type SourceDto = {
  /** "desconocida" cuando nadie la capturó y no se pudo deducir. */
  value: SourceValue | "desconocida";
  /** `deducida` = la infirió el sistema; `capturada` = la puso el dueño. */
  source: "capturada" | "deducida";
};

/* ============================================================
 * Prioridad del lead
 * ============================================================ */

/** La fija el dueño; NULL = nadie la ha decidido (no es "media"). */
export type PriorityValue = "alta" | "media" | "baja";

/* ============================================================
 * Historial de servicios / compras de un contacto
 * ============================================================ */

export type LeadItemStatus = "interesado" | "agendado" | "comprado" | "cancelado";

export const LEAD_ITEM_STATUS_LABEL: Record<LeadItemStatus, string> = {
  interesado: "Interesado",
  agendado: "Agendado",
  comprado: "Comprado",
  cancelado: "Cancelado",
};

export type LeadItemDto = {
  id: string;
  concept: string;
  /** Con cita, sale de la cita; sin cita, es el que se capturó. */
  status: LeadItemStatus;
  source: "manual" | "cita";
  catalogItemId: string | null;
  /** La cita de la que nació (solo los de cita). */
  bookingId: string | null;
  /** Lo que se cobra por este servicio (con cita de grupo ya viene multiplicado). null = sin monto. */
  amountCents: number | null;
  currency: string | null;
  occurredAt: string;
};
