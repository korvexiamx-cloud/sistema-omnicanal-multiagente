import { z } from "zod";

/**
 * Bloqueo INTERNO de contactos: el CRM deja de atenderlos (la IA calla, no se
 * les manda nada, sus mensajes se guardan sin avisar). No toca la plataforma
 * de origen (WhatsApp, Instagram, Messenger, Telegram).
 */
export const BLOCK_REASONS = [
  { id: "spam", label: "Spam" },
  { id: "acoso", label: "Acoso o groserías" },
  { id: "no_deseado", label: "Cliente no deseado" },
  { id: "numero_equivocado", label: "Número equivocado" },
  { id: "competencia_pruebas", label: "Competencia o pruebas" },
  { id: "otro", label: "Otro" },
] as const;

export type BlockReasonId = (typeof BLOCK_REASONS)[number]["id"];
const BLOCK_REASON_IDS = BLOCK_REASONS.map((r) => r.id) as [BlockReasonId, ...BlockReasonId[]];

export const blockReasonLabel = (id: string | null | undefined): string =>
  BLOCK_REASONS.find((r) => r.id === id)?.label ?? (id ? id : "Sin motivo");

/** Cuerpo de «Bloquear»: motivo obligatorio; con «Otro» la nota también. */
export const blockBodySchema = z
  .object({
    reason: z.enum(BLOCK_REASON_IDS),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.reason !== "otro" || (v.note ?? "").length > 0, {
    path: ["note"],
    message: "Escribe una nota que explique el motivo",
  });

/** Lo que el cliente necesita saber del bloqueo de un contacto (null = no está bloqueado). */
export type BlockInfo = {
  at: string;
  reason: string;
  reasonLabel: string;
  note: string | null;
  byName: string | null;
};

export type BlockEventDto = {
  id: string;
  action: "block" | "unblock";
  reason: string | null;
  reasonLabel: string | null;
  note: string | null;
  actorName: string | null;
  at: string;
};
