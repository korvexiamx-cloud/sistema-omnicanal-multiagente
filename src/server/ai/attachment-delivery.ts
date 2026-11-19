import { and, eq } from "drizzle-orm";
import type { Channel } from "@/lib/channels";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { renderLocationText } from "@/lib/location-share";
import { fixedAttachmentsOf, parseCustomMessages, type FixedAttachments, type FixedMessageId } from "@/lib/fixed-messages";
import { parseAttachments, type Attachment } from "@/lib/message-attachments";
import { agendaEnabled } from "@/server/agenda/flag";
import { loadFixedAttachments } from "@/server/agenda/messages";
import { sendMediaMessage } from "@/server/inbox/send";
import { readMediaFile } from "@/server/whatsapp/media";
import { listLocationMedia } from "@/server/agenda/location-media";
import { renderCatalogCaption } from "@/server/catalog/caption";
import { catalogEnabled } from "@/server/catalog/flag";
import type { MediaFile } from "@/server/catalog/media-files";
import { listMedia } from "@/server/catalog/media";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { previewProfessionalCard } from "@/server/team/card";

/**
 * Entrega de los ADJUNTOS de un mensaje fijo o de una respuesta del Conocimiento (ver `lib/message-attachments.ts`).
 *
 * El agente cita el `[id:…]` de esa entrada en `mediaRefs`; aquí se convierte en:
 *  - `lines`: texto que se agrega debajo de la respuesta (enlaces, ficha del producto, tarjeta del perfil, lugar con
 *    su mapa) — siempre datos REALES del sistema, nunca inventados;
 *  - `files`: archivos que salen detrás del texto (imagen, video, audio, PDF, fotos del producto o del lugar).
 * Un adjunto que ya no existe (artículo borrado, persona que dejó de mostrarse) se omite en silencio.
 */

type RefSource = {
  kb: { id: string; attachments?: unknown }[];
  customMessages: unknown;
};

/** Los adjuntos de cada `[id:…]` citado (de entradas del Conocimiento y de mensajes fijos propios). */
export function attachmentsForRefs(refs: string[] | undefined, src: RefSource): Attachment[] {
  if (!refs || refs.length === 0) return [];
  const customs = parseCustomMessages(src.customMessages);
  const out: Attachment[] = [];
  for (const ref of new Set(refs)) {
    const entry = src.kb.find((e) => e.id === ref);
    if (entry) out.push(...parseAttachments(entry.attachments));
    const custom = customs.find((m) => m.id === ref);
    if (custom?.attachments) out.push(...custom.attachments);
  }
  return out;
}

const normText = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Adjuntos a mandar con una respuesta: los de las entradas que el agente CITÓ (`mediaRefs`) más los de todo mensaje
 * fijo propio cuyo texto la respuesta trae tal cual. Sin lo segundo, un mensaje fijo con imagen salía solo en texto
 * cada vez que el modelo lo copiaba sin acordarse de citar su `[id:…]`.
 */
export function attachmentsForReply(text: string, refs: string[] | undefined, src: RefSource): Attachment[] {
  const out = attachmentsForRefs(refs, src);
  const seen = new Set(out.map((a) => JSON.stringify(a)));
  const body = normText(text);
  for (const m of parseCustomMessages(src.customMessages)) {
    const t = normText(m.text);
    if (!m.attachments?.length || t.length < 20 || !body.includes(t)) continue;
    for (const a of m.attachments) {
      const k = JSON.stringify(a);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(a);
    }
  }
  return out;
}

export async function resolveAttachments(input: {
  organizationId: string;
  channel: Channel;
  attachments: Attachment[];
}): Promise<{ lines: string[]; files: MediaFile[] }> {
  const lines: string[] = [];
  const files: MediaFile[] = [];
  const caps = capabilitiesFor(input.channel);
  const db = getDb();

  for (const a of input.attachments) {
    try {
      switch (a.type) {
        case "link":
          lines.push(a.label?.trim() ? `${a.label.trim()}: ${a.url}` : a.url);
          break;
        case "file":
          if (caps.outboundMedia) files.push({ assetId: a.assetId, mime: a.mime, fileName: a.name });
          break;
        case "catalog": {
          if (!catalogEnabled()) break;
          const item = (
            await db
              .select()
              .from(schema.catalogItem)
              .where(scoped(schema.catalogItem.organizationId, input.organizationId, eq(schema.catalogItem.id, a.id)))
              .limit(1)
          )[0];
          if (!item || !item.available) break;
          lines.push(renderCatalogCaption(item));
          if (caps.outboundMedia) {
            const rows = await listMedia(input.organizationId, item.id);
            const media = rows.length
              ? rows.map((r) => ({ assetId: r.assetId, mime: r.mime }))
              : [
                  ...(item.imageMime ? [{ assetId: `catalog-${item.id}`, mime: item.imageMime }] : []),
                  ...(item.videoMime ? [{ assetId: `catalog-${item.id}-video`, mime: item.videoMime }] : []),
                ];
            files.push(...media.slice(0, 5));
          }
          break;
        }
        case "profile": {
          const r = await previewProfessionalCard({
            organizationId: input.organizationId,
            userId: a.id,
            channel: input.channel,
          });
          if (r.ok) lines.push(r.text);
          break;
        }
        case "location": {
          if (!agendaEnabled()) break;
          const loc = (
            await db
              .select()
              .from(schema.agendaLocation)
              .where(
                scoped(
                  schema.agendaLocation.organizationId,
                  input.organizationId,
                  and(eq(schema.agendaLocation.id, a.id), eq(schema.agendaLocation.active, true))
                )
              )
              .limit(1)
          )[0];
          if (!loc) break;
          lines.push(renderLocationText(loc));
          if (caps.outboundMedia) {
            const photo = (await listLocationMedia(input.organizationId, loc.id)).find((m) => m.kind === "image");
            if (photo) files.push({ assetId: photo.assetId, mime: photo.mime });
          }
          break;
        }
      }
    } catch (err) {
      console.warn(`[adjuntos] no se pudo resolver un adjunto (${a.type}):`, err);
    }
  }
  // Tope por mensaje: más es spam, no atención.
  return { lines, files: files.slice(0, 8) };
}

const NO_EXTRAS = { lines: [] as string[], files: [] as MediaFile[] };

/**
 * Adjuntos de un mensaje fijo DEL SISTEMA (despedida, confirmar cancelación, reagendar, link de pago), elegidos en
 * Agente de IA → Mensajes fijos. Mismo resultado que `resolveAttachments`; sin adjuntos o si algo falla, nada: el texto
 * fijo sale igual que siempre. `attachments` evita volver a leer el perfil cuando ya se cargó.
 */
export async function fixedMessageExtras(input: {
  organizationId: string;
  channel: Channel;
  id: FixedMessageId;
  attachments?: FixedAttachments;
}): Promise<{ lines: string[]; files: MediaFile[] }> {
  try {
    const all = input.attachments ?? (await loadFixedAttachments(input.organizationId, { channel: input.channel }));
    const list = fixedAttachmentsOf(all, input.id);
    if (list.length === 0) return NO_EXTRAS;
    return await resolveAttachments({ organizationId: input.organizationId, channel: input.channel, attachments: list });
  } catch (err) {
    console.warn(`[adjuntos] no se pudieron resolver los adjuntos del mensaje fijo ${input.id}:`, err);
    return NO_EXTRAS;
  }
}

/**
 * Manda los archivos de unos adjuntos detrás de un texto que ya salió por otra vía (p. ej. el link de pago
 * automático, que no pasa por el pipeline). Uno que falle no detiene a los demás ni tumba el envío.
 */
export async function sendAttachmentFiles(input: {
  organizationId: string;
  conversationId: string;
  files: MediaFile[];
}): Promise<void> {
  for (const file of input.files) {
    try {
      const data = await readMediaFile(input.organizationId, file.assetId);
      await sendMediaMessage({
        conversationId: input.conversationId,
        organizationId: input.organizationId,
        file: { data, mimeType: file.mime, fileName: file.fileName },
        caption: file.caption,
        aiGenerated: true,
      });
    } catch (err) {
      console.warn(`[adjuntos] no se pudo mandar el adjunto ${file.assetId}:`, err);
    }
  }
}
