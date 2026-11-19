/** Comentarios de Facebook e Instagram — tipos y etiquetas compartidos por servidor y pantalla. */
import type { ReactionCommentMode, ReactionMessageMode } from "@/lib/reactions";

export type CommentChannel = "facebook" | "instagram";
export type CommentStatus = "new" | "replied" | "done";

export const COMMENT_CHANNEL_LABEL: Record<CommentChannel, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
};

export const COMMENT_STATUS_LABEL: Record<CommentStatus, string> = {
  new: "Nuevo",
  replied: "Respondido",
  done: "Atendido",
};

/** Límite de texto de una respuesta pública (el menor de los dos canales). */
export const COMMENT_REPLY_MAX = 2000;

/** Mensaje privado automático que se manda al comentar, si el negocio no escribió el suyo. */
export const DEFAULT_AUTO_DM_TEXT =
  "¡Hola {nombre}! Gracias por tu comentario 😊 Te escribimos por aquí para ayudarte. ¿Qué te gustaría saber?";
export const AUTO_DM_MAX_LENGTH = 900;
export const AUTO_DM_KEYWORDS_MAX_LENGTH = 500;

type AutoDmStatus = "sent" | "failed" | "skipped";

/** Qué pasa bajo el comentario (público): nada, la IA redacta, o un texto fijo. */
type PublicReplyMode = "off" | "ia" | "fijo";
/** El mensaje privado: texto fijo o redactado por la IA. */
type AutoDmMode = "fijo" | "ia";

/** Respuesta pública de ejemplo para el modo «fijo» si el negocio no escribió la suya. */
export const DEFAULT_PUBLIC_REPLY_TEXT = "¡Gracias por tu comentario, {nombre}! 🙌 Te escribimos por privado con la información.";
export const PUBLIC_REPLY_TEXT_MAX_LENGTH = 900;

export type CommentSettingsDto = {
  autoDmEnabled: boolean;
  autoDmFacebook: boolean;
  autoDmInstagram: boolean;
  autoDmText: string | null;
  autoDmKeywords: string | null;
  aiReplyEnabled: boolean;
  /** Respuesta pública: apagada, con IA o con un texto fijo. `aiReplyEnabled` es solo `publicReplyMode === "ia"`. */
  publicReplyMode: PublicReplyMode;
  publicReplyText: string | null;
  /** Mensaje privado: texto fijo o redactado por la IA. */
  autoDmMode: AutoDmMode;
  defaultPublicReplyText: string;
  /** Instrucciones extra solo para la respuesta pública a comentarios; null/vacío = comportamiento por defecto. */
  aiReplyPrompt: string | null;
  defaultAutoDmText: string;
  /** Reacción automática a mensajes de Messenger/Instagram. */
  reactionMessageMode: ReactionMessageMode;
  /** «Me gusta» automático a comentarios de Facebook. */
  reactionCommentMode: ReactionCommentMode;
};

/** Límite del prompt extra de respuesta a comentarios. */
export const AI_REPLY_PROMPT_MAX_LENGTH = 4000;

export type PostPreviewDto = {
  text: string | null;
  imageUrl: string | null;
  permalink: string | null;
  createdAt: string | null;
};

export type CommentDto = {
  id: string;
  channel: CommentChannel;
  postId: string | null;
  parentExternalId: string | null;
  authorName: string | null;
  text: string;
  status: CommentStatus;
  replyText: string | null;
  repliedAt: string | null;
  commentedAt: string;
  /** Estado del mensaje privado automático; null = no aplicaba. */
  autoDmStatus: AutoDmStatus | null;
  autoDmError: string | null;
  aiReplyError: string | null;
  /** Enlace para abrirlo en la plataforma, cuando se puede construir. */
  permalink: string | null;
  /** El negocio le dio «me gusta» (solo Facebook). */
  liked: boolean;
};
