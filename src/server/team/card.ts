import { persistTestMedia, persistTestOutbound } from "@/server/ai/sandbox-persist";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  buildCardFields,
  cardAllowed,
  renderCardText,
  type CardTrigger,
  type MemberProfileDto,
} from "@/lib/pro-profile";
import type { Channel } from "@/lib/channels";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { sendMediaMessage, sendText } from "@/server/inbox/send";
import { galleryImagePaths, getProfileRow, getProProfileConfig, serviceNamesFor, toDto } from "@/server/team/profile";

/**
 * Tarjeta del profesional que se manda al cliente (023). Tres disparadores:
 * al confirmar una cita, cuando el cliente pregunta por un especialista y
 * cuando una persona toma el chat. Reglas:
 *  - todo apagado por defecto (interruptor general + uno por disparador);
 *  - solo lo que está lleno, visible (`showToClients`) y no oculto;
 *  - la misma tarjeta nunca sale dos veces en la misma conversación;
 *  - formato por canal: foto con pie en WhatsApp/Instagram/Messenger/Telegram,
 *    solo texto si no hay foto o el canal no manda adjuntos;
 *  - un fallo jamás tumba el flujo que la disparó.
 */

type CardResult =
  | { sent: true }
  | { sent: false; reason: "disabled" | "hidden" | "empty" | "already_sent" | "not_found" | "failed" };

function decodePhoto(photoUrl: string | null): { data: Buffer; mimeType: string } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photoUrl ?? "");
  if (!m) return null; // una URL https externa no se descarga: sale solo el texto
  const data = Buffer.from(m[2]!, "base64");
  return data.byteLength > 0 ? { data, mimeType: m[1]! } : null;
}

/** Lo que se le mostraría al cliente de esta persona (vacío = nada). Útil también para el prompt del agente. */
async function publicCardFor(organizationId: string, dto: MemberProfileDto) {
  const config = await getProProfileConfig(organizationId);
  const names = await serviceNamesFor(organizationId, dto.serviceItemIds);
  const fields = buildCardFields(dto, config, names);
  const showPhoto = dto.showToClients && !dto.hiddenFields.includes("photo") && Boolean(dto.photoUrl);
  return { config, fields, showPhoto };
}

export async function sendProfessionalCard(input: {
  organizationId: string;
  conversationId: string;
  /** `user.id` del miembro (la fila del perfil se resuelve aquí). */
  userId: string;
  trigger: CardTrigger;
  /**
   * La manda una PERSONA a mano desde la Bandeja (botón «Compartir»): no depende de los interruptores del negocio (ella
   * decidió mandarla) ni del candado de «una sola vez por chat», y sale a nombre de quien la manda. La privacidad sigue
   * igual: si el perfil no se muestra a clientes, no sale.
   */
  manual?: { byUserId: string | null };
}): Promise<CardResult> {
  try {
    const { organizationId, conversationId, trigger } = input;
    const config = await getProProfileConfig(organizationId);
    if (!input.manual && !cardAllowed(config, trigger)) return { sent: false, reason: "disabled" };

    const row = await getProfileRow(organizationId, input.userId);
    if (!row) return { sent: false, reason: "not_found" };
    const dto = toDto(row);
    if (!dto.showToClients || !row.active) return { sent: false, reason: "hidden" };

    const db = getDb();
    const conv = (
      await db
        .select({ channel: schema.conversation.channel, isTest: schema.conversation.isTest })
        .from(schema.conversation)
        .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)))
        .limit(1)
    )[0];
    if (!conv) return { sent: false, reason: "not_found" };
    const { fields, showPhoto } = await publicCardFor(organizationId, dto);
    if (fields.length === 0) return { sent: false, reason: "empty" };

    // Candado: el INSERT único decide quién la manda. Si el envío falla se libera.
    const claimId = input.manual ? null : newId("professionalCardSent");
    if (claimId) {
      const claimed = await db
        .insert(schema.professionalCardSent)
        .values({ id: claimId, organizationId, conversationId, professionalId: row.id, trigger })
        .onConflictDoNothing()
        .returning({ id: schema.professionalCardSent.id });
      if (claimed.length === 0) return { sent: false, reason: "already_sent" };
    }

    try {
      const caps = capabilitiesFor(conv.channel);
      const text = renderCardText(fields, caps.maxTextBytes);
      const photo = showPhoto && caps.outboundMedia ? decodePhoto(dto.photoUrl) : null;
      if (conv.isTest) {
        // Sandbox: jamás toca un canal real, pero la tarjeta se ve en «Probar agente» como saldría en el canal.
        const target = { id: conversationId, organizationId };
        const shown = photo
          ? await persistTestMedia(target, { data: photo.data, mime: photo.mimeType, caption: text, fileName: "perfil.jpg" })
          : false;
        if (!shown) await persistTestOutbound(target, text);
      } else if (photo) {
        await sendMediaMessage({
          conversationId,
          organizationId,
          file: { ...photo, fileName: "perfil.jpg" },
          caption: text,
          sentByUserId: input.manual?.byUserId ?? null,
        });
      } else {
        await sendText({
          conversationId,
          organizationId,
          text,
          ...(input.manual ? { sentByUserId: input.manual.byUserId } : { unsigned: true }),
        });
      }
      return { sent: true };
    } catch (err) {
      if (claimId) await db.delete(schema.professionalCardSent).where(eq(schema.professionalCardSent.id, claimId));
      console.warn(`[tarjeta] no se pudo mandar la tarjeta (${trigger}):`, err);
      if (input.manual) throw err; // a mano, quien la manda debe ver el motivo (ventana cerrada, canal desconectado…)
      return { sent: false, reason: "failed" };
    }
  } catch (err) {
    console.warn("[tarjeta] error inesperado:", err);
    if (input.manual) throw err;
    return { sent: false, reason: "failed" };
  }
}

/**
 * Vista previa de la tarjeta que se mandaría a mano (botón «Compartir»): MISMO texto y MISMA foto que `sendProfessionalCard`,
 * sin enviar nada ni tomar el candado. `reason` explica por qué no hay nada que mandar.
 */
export async function previewProfessionalCard(input: {
  organizationId: string;
  userId: string;
  channel: Channel;
}): Promise<
  | { ok: true; text: string; photoUrl: string | null; trimmed: boolean; photoDropped: boolean }
  | { ok: false; reason: "hidden" | "empty" | "not_found" }
> {
  const row = await getProfileRow(input.organizationId, input.userId);
  if (!row) return { ok: false, reason: "not_found" };
  const dto = toDto(row);
  if (!dto.showToClients || !row.active) return { ok: false, reason: "hidden" };
  const { fields, showPhoto } = await publicCardFor(input.organizationId, dto);
  if (fields.length === 0) return { ok: false, reason: "empty" };
  const caps = capabilitiesFor(input.channel);
  const text = renderCardText(fields, caps.maxTextBytes);
  const hasPhoto = showPhoto && decodePhoto(dto.photoUrl) !== null;
  return {
    ok: true,
    text,
    photoUrl: hasPhoto && caps.outboundMedia ? dto.photoUrl : null,
    trimmed: text !== renderCardText(fields, null),
    photoDropped: hasPhoto && !caps.outboundMedia,
  };
}

/**
 * La foto que acompaña la confirmación de una cita: UNA imagen de la GALERÍA de
 * quien atiende (nunca la de perfil, que ya va en la tarjeta cuando se nombra a
 * la persona). Respeta la privacidad: solo si la persona es visible para los
 * clientes («Mostrar a clientes»), no ocultó su galería y el negocio dejó
 * activa esta foto. Sin galería → null (la confirmación sale como texto).
 */
export async function professionalPhotoFor(
  organizationId: string,
  professionalId: string
): Promise<{ data: Buffer; mimeType: string } | null> {
  try {
    const row = (
      await getDb()
        .select()
        .from(schema.agendaProfessional)
        .where(
          scoped(
            schema.agendaProfessional.organizationId,
            organizationId,
            eq(schema.agendaProfessional.id, professionalId)
          )
        )
        .limit(1)
    )[0];
    if (!row || !row.active || !row.userId) return null;
    const dto = toDto(row);
    if (!dto.showToClients || dto.hiddenFields.includes("gallery")) return null;
    if (!cardAllowed(await getProProfileConfig(organizationId), "booking")) return null;
    const files = await galleryImagePaths(organizationId, row.userId);
    if (files.length === 0) return null;
    const file = files[0]!;
    // La galería se guarda en webp; WhatsApp solo acepta JPEG/PNG como imagen.
    const data = await sharp(await readFile(file)).jpeg({ quality: 85 }).toBuffer();
    return data.byteLength > 0 ? { data, mimeType: "image/jpeg" } : null;
  } catch (err) {
    console.warn("[tarjeta] no se pudo leer la foto de la galería:", err);
    return null;
  }
}

/** Quién es la persona de un nombre dado (para la acción del agente): solo perfiles visibles. */
export async function findVisibleProfessionalUserId(
  organizationId: string,
  requested: string
): Promise<string | null> {
  const rows = await getDb()
    .select({
      userId: schema.agendaProfessional.userId,
      name: schema.agendaProfessional.name,
      publicName: schema.agendaProfessional.publicName,
      show: schema.agendaProfessional.showToClients,
      active: schema.agendaProfessional.active,
    })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId));
  const q = requested.trim().toLowerCase();
  const hit = rows.find(
    (r) => r.userId && r.show && r.active && [r.name, r.publicName].some((n) => n?.trim().toLowerCase() === q)
  );
  return hit?.userId ?? null;
}
