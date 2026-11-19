import type { schema } from "@/lib/db";
import { renderCatalogCaption, renderCatalogPriceLine } from "./caption";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

/**
 * Archivo listo para mandar: `caption` viene SOLO en el archivo «principal» (la ficha con emojis del artículo), que
 * reemplaza al texto plano. Lo usan el agente (`ai/pipeline.ts`) y el envío manual de la Bandeja (`manual-send.ts`).
 */
export type MediaFile = {
  assetId: string;
  mime: string;
  caption?: string;
  fileName?: string;
  /** La ficha sola (sin el texto de la respuesta): permite rehacer el pie sin repetir la introducción. */
  card?: string;
  /**
   * false = el pie lleva SOLO la ficha: el texto de la respuesta no cupo y hay que mandarlo aparte. Sin este campo (o
   * true) el pie ya incluye la respuesta y no se manda el texto otra vez.
   */
  replyIncluded?: boolean;
  /** A qué artículo pertenece el archivo (para agrupar las fotos de un mismo artículo). */
  itemId?: string;
  /** El artículo en UNA línea («• Nombre — $599 + IVA»): es el pie cuando salen varias opciones a la vez. */
  line?: string;
};

/** WhatsApp corta el pie de foto/video en 1024 caracteres — recortar antes de mandarlo evita que Graph rechace el mensaje. */
export const WHATSAPP_CAPTION_LIMIT = 1024;

/** Una fila de multimedia del artículo, lo mínimo que necesita el envío. */
export type CatalogMediaRef = { kind: "image" | "video"; mime: string; assetId: string };
export type CatalogMediaByItem = Map<string, CatalogMediaRef[]>;

/** Tope de archivos que se mandan de un mismo artículo en un mensaje: más es spam, no venta. */
export const MAX_CATALOG_FILES_PER_SEND = 5;

/**
 * Recorta un texto al límite SIN partir una frase ni una palabra a la mitad: corta en la última línea completa o, si no
 * hay, en el último fin de frase; como último recurso en la última palabra, con «…».
 */
export function clipAtBoundary(text: string, limit: number): string {
  const t = text.trim();
  if (t.length <= limit) return t;
  const room = t.slice(0, limit);
  const lastLine = room.lastIndexOf("\n");
  if (lastLine >= limit * 0.4) return room.slice(0, lastLine).trim();
  const sentence = Math.max(room.lastIndexOf(". "), room.lastIndexOf("! "), room.lastIndexOf("? "));
  if (sentence >= limit * 0.4) return room.slice(0, sentence + 1).trim();
  const word = room.lastIndexOf(" ");
  return `${(word > 0 ? room.slice(0, word) : room.slice(0, limit - 1)).trim()}…`;
}

/**
 * El pie de foto de una ficha: la ficha y, debajo, el texto de la respuesta SI CABEN JUNTOS. Si no caben, el pie es la
 * ficha sola y el texto se manda aparte (antes se recortaba el texto en cualquier letra: «…tengo un pa»).
 */
export function composeCaption(
  card: string,
  replyText: string,
  limit = WHATSAPP_CAPTION_LIMIT
): { caption: string; replyIncluded: boolean } {
  const reply = replyText.trim();
  if (!reply) return { caption: clipAtBoundary(card, limit), replyIncluded: true };
  const both = `${card.trim()}\n\n${reply}`;
  if (both.length <= limit) return { caption: both, replyIncluded: true };
  return { caption: clipAtBoundary(card, limit), replyIncluded: false };
}

/**
 * Fotos y videos de un artículo, en el orden que les dio el negocio. La ficha
 * de emojis + el cierre del modelo van de pie de foto en la PRIMERA imagen (o
 * en el primer video si no hay ninguna); el resto sale sin pie. Sin filas de
 * multimedia (artículos de antes) se cae a la foto/video únicos de siempre.
 *
 * `compact` arma la ficha corta (lo esencial); sin él, la completa de siempre.
 */
export function catalogMediaFiles(
  item: CatalogItem,
  replyText: string,
  rows?: CatalogMediaRef[],
  opts: { compact?: boolean } = {}
): MediaFile[] {
  const card = renderCatalogCaption(item, { compact: opts.compact });
  const { caption, replyIncluded } = composeCaption(card, replyText);
  const media: CatalogMediaRef[] =
    rows && rows.length > 0
      ? rows
      : [
          ...(item.imageMime ? [{ kind: "image" as const, mime: item.imageMime, assetId: `catalog-${item.id}` }] : []),
          ...(item.videoMime ? [{ kind: "video" as const, mime: item.videoMime, assetId: `catalog-${item.id}-video` }] : []),
        ];
  const firstImage = media.findIndex((r) => r.kind === "image");
  const captionAt = firstImage === -1 ? 0 : firstImage;
  // El archivo con pie siempre entra, aunque quede más allá del tope.
  const picked = media.map((r, i) => ({ r, i })).filter(({ i }) => i === captionAt || i < MAX_CATALOG_FILES_PER_SEND);
  return picked.map(({ r, i }) => ({
    assetId: r.assetId,
    mime: r.mime,
    caption: i === captionAt ? caption : undefined,
    card: i === captionAt ? card : undefined,
    replyIncluded: i === captionAt ? replyIncluded : undefined,
    itemId: item.id,
    line: i === captionAt ? renderCatalogPriceLine(item) : undefined,
  }));
}

/** Cuántos artículos con foto salen a la vez cuando son varias opciones (más es spam, no venta). */
export const MAX_OPTION_CARDS = 4;

/**
 * VARIAS opciones en una respuesta: cada una sale con SU foto (la que vende) pero con un pie de una sola línea
 * («• Nombre — $599 + IVA»), sin la ficha entera ni más fotos del mismo artículo, y con un tope de `MAX_OPTION_CARDS`.
 * El detalle completo sale cuando el cliente elige una o pide más información. Con un solo artículo no cambia nada.
 */
export function condenseCards(files: MediaFile[], max = MAX_OPTION_CARDS): MediaFile[] {
  const items: string[] = [];
  for (const f of files) if (f.card && f.line && f.itemId && !items.includes(f.itemId)) items.push(f.itemId);
  if (items.length < 2) return files;
  const keep = new Set(items.slice(0, max));
  return files
    .filter((f) => f.card && f.line && f.itemId && keep.has(f.itemId))
    .map((f) =>
      // El texto de la respuesta, si iba en el pie, se queda: solo la ficha larga cambia por la línea.
      ({ ...f, caption: f.caption!.includes(f.card!) ? f.caption!.replace(f.card!, f.line!) : f.line!, card: f.line! })
    );
}

/**
 * Cuando una respuesta manda VARIAS fichas, el texto del modelo va solo en la primera: las demás llevan únicamente su
 * ficha (antes cada una repetía «Claro, aquí te presento un par de opciones…»).
 */
export function dedupeReplyAcrossCards(files: MediaFile[]): MediaFile[] {
  let first = true;
  return files.map((f) => {
    if (!f.caption) return f;
    if (first) {
      first = false;
      return f;
    }
    if (!f.card) return f;
    return { ...f, caption: clipAtBoundary(f.card, WHATSAPP_CAPTION_LIMIT), replyIncluded: false };
  });
}
