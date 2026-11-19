/**
 * Chat «Soporte»: un solo hilo por negocio entre su gente y el equipo del operador. Los mensajes viven en la BD de
 * cada CRM (cada negocio conserva su historial) y el administrador los consulta y contesta por la API de súper-admin.
 */

export const SUPPORT_TEXT_MAX = 2000;
export const SUPPORT_MAX_FILES = 4;

/** Stickers disponibles: un emoji grande como único contenido del mensaje. */
export const SUPPORT_STICKERS = [
  "👍", "👏", "🙌", "🙏", "❤️", "😀", "😂", "😅", "😉", "😎", "🤝", "🎉",
  "🔥", "💯", "✅", "⏳", "🛠️", "🚀", "🤔", "😢", "😮", "👀", "💡", "☕",
] as const;

export function isSupportSticker(v: string): boolean {
  return (SUPPORT_STICKERS as readonly string[]).includes(v);
}

/** Quién escribió: alguien del negocio o el equipo del operador. */
export type SupportSender = "client" | "staff";

type SupportAttachmentDto = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: "image" | "video" | "file";
  /** Ruta que sirve el archivo (del CRM para el negocio; el administrador la reescribe a su propio proxy). */
  url: string;
};

export type SupportMessageDto = {
  id: string;
  sender: SupportSender;
  senderName: string;
  /** Quién del negocio escribió (para su foto de perfil); null en lo del operador. */
  senderUserId: string | null;
  text: string;
  sticker: string | null;
  attachments: SupportAttachmentDto[];
  createdAt: string;
  /** Solo en lo que escribe el operador: ¿ya lo vio el negocio? En lo del negocio: ¿ya lo vio el operador? */
  seen: boolean;
};

/** Hilo de un negocio para el administrador (una fila por negocio con mensajes). */
export type SupportThreadDto = {
  organizationId: string;
  organizationName: string;
  lastMessageAt: string;
  lastMessageText: string;
  lastSender: SupportSender;
  /** Mensajes del negocio que el operador aún no ha visto. */
  unreadForStaff: number;
};


/** Texto corto para listas: lo escrito, o el sticker, o «📎 archivo». */
export function supportPreview(text: string, sticker: string | null, attachmentCount: number): string {
  if (text.trim()) return text;
  if (sticker) return `${sticker} Sticker`;
  return attachmentCount > 0 ? "📎 Archivo adjunto" : "";
}
