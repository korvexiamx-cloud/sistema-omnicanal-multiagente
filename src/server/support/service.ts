import { count, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getOperator } from "@/lib/operator";
import {
  SUPPORT_TEXT_MAX,
  supportPreview,
  type SupportMessageDto,
  type SupportSender,
  type SupportThreadDto,
} from "@/lib/support-chat";
import { publish } from "@/server/events/bus";
import { saveSupportFiles, type SupportProcessed } from "@/server/support/files";

type Row = typeof schema.supportMessage.$inferSelect;

const m = schema.supportMessage;

/** Ruta con la que se pide un archivo: la del negocio o la del administrador (cada lado tiene la suya). */
export type FileUrl = (messageId: string, fileId: string) => string;
export const clientFileUrl: FileUrl = (m, f) => `/api/support/files/${m}/${f}`;
export const adminFileUrl = (orgId: string): FileUrl => (m, f) => `/api/admin/support/${orgId}/files/${m}/${f}`;

function toDto(r: Row, fileUrl: FileUrl): SupportMessageDto {
  return {
    id: r.id,
    sender: r.sender,
    senderName: r.senderName,
    senderUserId: r.senderUserId,
    text: r.text,
    sticker: r.sticker,
    attachments: (r.attachments ?? []).map((a) => ({ ...a, url: fileUrl(r.id, a.id) })),
    createdAt: r.createdAt.toISOString(),
    // «Visto» del lado contrario: lo del negocio lo ve el operador; lo del operador lo ve el negocio.
    seen: r.sender === "client" ? r.staffReadAt !== null : r.clientReadAt !== null,
  };
}

/** Los últimos `limit` mensajes del hilo del negocio, del más viejo al más nuevo. */
export async function listSupportMessages(
  organizationId: string,
  fileUrl: FileUrl,
  limit = 200
): Promise<SupportMessageDto[]> {
  const rows = await getDb()
    .select()
    .from(m)
    .where(scoped(m.organizationId, organizationId))
    .orderBy(desc(m.createdAt))
    .limit(limit);
  return rows.reverse().map((r) => toDto(r, fileUrl));
}

async function insert(
  organizationId: string,
  sender: SupportSender,
  senderName: string,
  senderUserId: string | null,
  content: SupportContent
): Promise<SupportMessageDto> {
  const clean = content.text.trim().slice(0, SUPPORT_TEXT_MAX);
  const id = newId("supportMessage");
  // Los archivos se escriben ANTES que la fila: si falla el disco no queda un mensaje con adjuntos que no existen.
  await saveSupportFiles(organizationId, id, content.files);
  const [row] = await getDb()
    .insert(m)
    .values({
      id,
      organizationId,
      sender,
      senderUserId,
      senderName,
      text: clean,
      sticker: content.sticker ?? null,
      attachments: content.files.map((f) => f.attachment),
      // Lo propio ya está «visto» por quien lo escribió.
      clientReadAt: sender === "client" ? new Date() : null,
      staffReadAt: sender === "staff" ? new Date() : null,
    })
    .returning();
  // Solo el id viaja por SSE (el canal es de toda la organización); el texto se vuelve a pedir a la API.
  publish(organizationId, { type: "support.message", data: { messageId: row!.id } });
  return toDto(row!, sender === "client" ? clientFileUrl : adminFileUrl(organizationId));
}

export type SupportContent = { text: string; sticker?: string | null; files: SupportProcessed };

export const postClientMessage = (organizationId: string, userId: string, name: string, content: SupportContent) =>
  insert(organizationId, "client", name.trim() || "Usuario", userId, content);

export const postStaffMessage = (organizationId: string, name: string | null | undefined, content: SupportContent) =>
  insert(organizationId, "staff", name?.trim() || getOperator().supportLabel, null, content);

/** Metadatos de un adjunto (para servirlo): null si el mensaje no es de este negocio o no lo tiene. */
export async function findSupportAttachment(organizationId: string, messageId: string, fileId: string) {
  const [row] = await getDb()
    .select({ attachments: m.attachments })
    .from(m)
    .where(scoped(m.organizationId, organizationId, eq(m.id, messageId)))
    .limit(1);
  return row?.attachments?.find((a) => a.id === fileId) ?? null;
}

/** El negocio abrió el chat: lo que escribió el operador queda visto. */
export async function markReadByClient(organizationId: string): Promise<void> {
  await getDb()
    .update(m)
    .set({ clientReadAt: new Date() })
    .where(scoped(m.organizationId, organizationId, eq(m.sender, "staff"), isNull(m.clientReadAt)));
}

/** el operador abrió el hilo: lo que escribió el negocio queda visto. */
export async function markReadByStaff(organizationId: string): Promise<void> {
  await getDb()
    .update(m)
    .set({ staffReadAt: new Date() })
    .where(scoped(m.organizationId, organizationId, eq(m.sender, "client"), isNull(m.staffReadAt)));
}

/** Respuestas del operador que el negocio aún no ha visto (el contador del menú). */
export async function unreadForClient(organizationId: string): Promise<number> {
  const [r] = await getDb()
    .select({ n: count() })
    .from(m)
    .where(scoped(m.organizationId, organizationId, eq(m.sender, "staff"), isNull(m.clientReadAt)));
  return Number(r?.n ?? 0);
}

/** Todos los negocios con conversación de soporte, el más reciente primero (para el administrador). */
export async function listSupportThreads(): Promise<SupportThreadDto[]> {
  const db = getDb();
  // Una consulta para los contadores y otra (DISTINCT ON) para el último mensaje de cada negocio: nada de N+1.
  const [counts, lasts] = await Promise.all([
    db
      .select({
        organizationId: m.organizationId,
        organizationName: schema.organization.name,
        lastMessageAt: sql<Date>`max(${m.createdAt})`,
        unread: sql<number>`count(*) filter (where ${m.sender} = 'client' and ${m.staffReadAt} is null)`,
      })
      .from(m)
      .innerJoin(schema.organization, eq(schema.organization.id, m.organizationId))
      .groupBy(m.organizationId, schema.organization.name)
      .orderBy(desc(sql`max(${m.createdAt})`))
      .limit(300),
    db
      .selectDistinctOn([m.organizationId], {
        organizationId: m.organizationId,
        text: m.text,
        sticker: m.sticker,
        attachments: m.attachments,
        sender: m.sender,
      })
      .from(m)
      .orderBy(m.organizationId, desc(m.createdAt)),
  ]);
  const last = new Map(lasts.map((l) => [l.organizationId, l] as const));
  return counts.map((r) => ({
    organizationId: r.organizationId,
    organizationName: r.organizationName,
    lastMessageAt: new Date(r.lastMessageAt).toISOString(),
    lastMessageText: (() => {
      const l = last.get(r.organizationId);
      return supportPreview(l?.text ?? "", l?.sticker ?? null, l?.attachments?.length ?? 0).slice(0, 160);
    })(),
    lastSender: last.get(r.organizationId)?.sender ?? "client",
    unreadForStaff: Number(r.unread ?? 0),
  }));
}

/** ¿Existe el negocio? (el administrador pide hilos por id). */
export async function organizationExists(organizationId: string): Promise<boolean> {
  const [r] = await getDb()
    .select({ id: schema.organization.id })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return !!r;
}

