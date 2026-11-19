import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { catalogMediaFiles, type MediaFile } from "./media-files";
import { sendMediaMessage, sendText } from "@/server/inbox/send";
import { readMediaFile } from "@/server/whatsapp/media";
import { renderCatalogCaption } from "./caption";
import { listMedia } from "./media";

/**
 * Mandar a mano un artículo del Catálogo a un chat (botón de la Bandeja), para cuando la IA está apagada o la persona
 * quiere decidir qué enviar. Es EL MISMO envío que hace el agente: ficha con emojis (nombre, precio, oferta, IVA,
 * disponibilidad…) de pie de foto en la primera imagen y el resto de fotos/video detrás; sin multimedia, la ficha sale
 * como texto. Sale firmado por quien lo manda, no como «IA».
 */

type SendableItem = {
  id: string;
  name: string;
  kind: string;
  category: string | null;
  priceCents: number | null;
  offerPriceCents: number | null;
  currency: string | null;
  available: boolean;
  mediaCount: number;
};

export async function listSendableItems(organizationId: string): Promise<SendableItem[]> {
  const db = getDb();
  const items = await db
    .select()
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId))
    .orderBy(asc(schema.catalogItem.name));
  const media = await db
    .select({ itemId: schema.catalogItemMedia.catalogItemId })
    .from(schema.catalogItemMedia)
    .where(scoped(schema.catalogItemMedia.organizationId, organizationId));
  const counts = new Map<string, number>();
  for (const r of media) counts.set(r.itemId, (counts.get(r.itemId) ?? 0) + 1);
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    kind: i.kind,
    category: i.category,
    priceCents: i.priceCents,
    offerPriceCents: i.offerPriceCents,
    currency: i.currency,
    available: i.available,
    // Artículos de antes: la foto/video únicos viven en image_mime/video_mime, sin fila de multimedia.
    mediaCount: counts.get(i.id) ?? (i.imageMime ? 1 : 0) + (i.videoMime ? 1 : 0),
  }));
}

export class CatalogSendError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/**
 * Lo que saldrá de un artículo: los archivos (el primero con la ficha de pie) o, sin multimedia, la ficha como texto.
 * Lo usan el envío y la vista previa de la Bandeja, así que lo que se ve ES lo que sale.
 */
export function catalogSendPlan(
  item: typeof schema.catalogItem.$inferSelect,
  note: string,
  rows: Awaited<ReturnType<typeof listMedia>>
): { files: MediaFile[]; text: string } {
  const files = catalogMediaFiles(item, note, rows);
  const text = files[0]?.caption ?? `${renderCatalogCaption(item)}${note ? `\n\n${note}` : ""}`;
  return { files, text };
}

export async function sendCatalogItemManually(input: {
  conversationId: string;
  organizationId: string;
  /** Quien lo manda (firma el mensaje); NULL cuando lo manda una automatización. */
  userId: string | null;
  itemId: string;
  /** Texto propio que acompaña la ficha (opcional). */
  note?: string | null;
}): Promise<{ files: number; asText: boolean }> {
  const item = (
    await getDb()
      .select()
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, input.organizationId, eq(schema.catalogItem.id, input.itemId)))
      .limit(1)
  )[0];
  if (!item) throw new CatalogSendError(404, "Ese artículo ya no existe en el catálogo");

  const note = input.note?.trim() ?? "";
  const rows = await listMedia(input.organizationId, item.id);
  const { files, text } = catalogSendPlan(item, note, rows);

  // El primer archivo lleva la ficha de pie de foto. Si falla, el error sube tal cual (ventana cerrada, canal desconectado…).
  const [first, ...rest] = files;
  if (!first) {
    await sendText({
      conversationId: input.conversationId,
      organizationId: input.organizationId,
      text,
      sentByUserId: input.userId,
    });
    return { files: 0, asText: true };
  }

  await sendMediaMessage({
    conversationId: input.conversationId,
    organizationId: input.organizationId,
    file: { data: await readMediaFile(input.organizationId, first.assetId), mimeType: first.mime },
    caption: first.caption,
    sentByUserId: input.userId,
  });
  let sent = 1;
  // La nota no cupo en el pie de foto: sale justo después, completa.
  if (first.replyIncluded === false && note) {
    await sendText({
      conversationId: input.conversationId,
      organizationId: input.organizationId,
      text: note,
      sentByUserId: input.userId,
    });
  }
  for (const f of rest) {
    try {
      await sendMediaMessage({
        conversationId: input.conversationId,
        organizationId: input.organizationId,
        file: { data: await readMediaFile(input.organizationId, f.assetId), mimeType: f.mime, fileName: f.fileName },
        caption: f.caption,
        sentByUserId: input.userId,
      });
      sent++;
    } catch (err) {
      // La ficha ya salió: un archivo de más que falle no deshace el envío.
      console.warn(`[catalogo] no se pudo mandar el archivo ${f.assetId}:`, err);
    }
  }
  return { files: sent, asText: false };
}
