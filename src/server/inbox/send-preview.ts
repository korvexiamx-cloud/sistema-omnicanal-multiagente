import { and, eq } from "drizzle-orm";
import type { Channel } from "@/lib/channels";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { mapsLinkFor, renderLocationText } from "@/lib/location-share";
import { agendaEnabled } from "@/server/agenda/flag";
import { listLocationMedia } from "@/server/agenda/location-media";
import { catalogSendPlan, CatalogSendError } from "@/server/catalog/manual-send";
import { listMedia } from "@/server/catalog/media";
import { renderCatalogCaption } from "@/server/catalog/caption";
import { WHATSAPP_CAPTION_LIMIT } from "@/server/catalog/media-files";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { ShareError, answerPlan } from "@/server/inbox/share";
import { previewProfessionalCard } from "@/server/team/card";

/**
 * Vista previa de lo que la Bandeja va a mandar con «Enviar del catálogo» y «Compartir»: el MISMO texto, los mismos
 * archivos y la misma foto que el envío (se arma con las mismas funciones), más los avisos de lo que saldrá distinto de
 * lo esperado en ESE canal. No envía nada ni toca la conversación.
 */

type SendPreview = {
  /** Texto tal como llegará (la ficha de pie de foto o el mensaje solo). */
  text: string;
  /** Archivos que salen, en orden; `url` es una ruta autenticada de este CRM (o una imagen en data URL). */
  files: { kind: "image" | "video"; url: string }[];
  /** Avisos para quien envía. */
  notes: string[];
};

/** Rutas autenticadas de un archivo del artículo: la de la Bandeja (permiso de contestar) o la del Catálogo (su página). */
function fileUrlFor(from: "inbox" | "catalog", itemId: string, token: string): string {
  if (from === "inbox") return `/api/catalog/sendable/${itemId}/file/${token}`;
  if (token === "image" || token === "video") return `/api/catalog/${itemId}/${token}`;
  return `/api/catalog/${itemId}/media/${token}`;
}

/** Qué fila de multimedia (o la foto/video únicos de antes) corresponde a un archivo del plan de envío. */
function mediaToken(assetId: string, rows: { id: string; assetId: string }[]): string {
  const row = rows.find((r) => r.assetId === assetId);
  if (row) return row.id;
  return assetId.endsWith("-video") ? "video" : "image";
}

export async function previewCatalogItem(input: {
  organizationId: string;
  channel: Channel;
  itemId: string;
  note?: string | null;
  /** De dónde se piden los archivos: la Bandeja (por omisión) o la pantalla del Catálogo. */
  filesFrom?: "inbox" | "catalog";
}): Promise<SendPreview> {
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
  const caps = capabilitiesFor(input.channel);

  const notes: string[] = [];
  if (!item.available) notes.push("Este artículo está marcado como no disponible.");
  if (files.length > 0 && !caps.outboundMedia) {
    notes.push(`Todavía no se pueden enviar archivos por ${caps.label}: el envío fallará, manda el texto.`);
  }
  if (files.length > 0 && `${renderCatalogCaption(item)}\n\n${note}`.trim().length > WHATSAPP_CAPTION_LIMIT) {
    notes.push(`La ficha y tu mensaje pasan de ${WHATSAPP_CAPTION_LIMIT} caracteres: tu mensaje sale justo después, en otro mensaje.`);
  }
  if (rows.length > files.length) notes.push(`Salen ${files.length} de ${rows.length} archivos (hay un tope por envío).`);
  if (files.length === 0) notes.push("El artículo no tiene fotos ni video: sale solo el texto.");

  return {
    text,
    files: files.map((f) => ({
      kind: f.mime.startsWith("video/") ? ("video" as const) : ("image" as const),
      url: fileUrlFor(input.filesFrom ?? "inbox", item.id, mediaToken(f.assetId, rows)),
    })),
    notes,
  };
}

export async function previewLocation(input: {
  organizationId: string;
  channel: Channel;
  locationId: string;
  /** De dónde se pide la foto: la Bandeja (por omisión) o la pantalla de Ubicaciones. */
  filesFrom?: "inbox" | "settings";
}): Promise<SendPreview> {
  const loc = (
    await getDb()
      .select()
      .from(schema.agendaLocation)
      .where(
        scoped(
          schema.agendaLocation.organizationId,
          input.organizationId,
          and(eq(schema.agendaLocation.id, input.locationId), eq(schema.agendaLocation.active, true))
        )
      )
      .limit(1)
  )[0];
  if (!loc || !agendaEnabled()) throw new ShareError(404, "Ese lugar ya no existe");
  const photo = (await listLocationMedia(input.organizationId, loc.id).catch(() => [])).find((m) => m.kind === "image");
  const caps = capabilitiesFor(input.channel);
  const notes: string[] = [];
  if (mapsLinkFor(loc) === null) notes.push("Este lugar no tiene dirección ni enlace de mapa: sale solo el nombre.");
  if (photo && !caps.outboundMedia) notes.push(`${caps.label} no manda fotos: sale solo el texto.`);
  return {
    text: renderLocationText(loc),
    files:
      photo && caps.outboundMedia
        ? [
            {
              kind: "image",
              url:
                input.filesFrom === "settings"
                  ? `/api/calendar/locations/${loc.id}/media/${photo.id}`
                  : `/api/share/location/${loc.id}/photo`,
            },
          ]
        : [],
    notes,
  };
}

export async function previewProfile(input: {
  organizationId: string;
  channel: Channel;
  memberUserId: string;
}): Promise<SendPreview> {
  const r = await previewProfessionalCard({
    organizationId: input.organizationId,
    userId: input.memberUserId,
    channel: input.channel,
  });
  if (!r.ok) {
    const msg = {
      hidden: "Esta persona no se muestra a clientes (Ajustes → Equipo → Perfil).",
      empty: "Esta persona no tiene datos visibles para clientes que mandar.",
      not_found: "No se encontró el perfil.",
    }[r.reason];
    throw new ShareError(r.reason === "not_found" ? 404 : 409, msg);
  }
  const caps = capabilitiesFor(input.channel);
  const notes: string[] = [];
  if (r.photoDropped) notes.push(`${caps.label} no manda fotos: sale solo el texto.`);
  if (r.trimmed) notes.push(`Se acorta para que quepa en ${caps.label}.`);
  return { text: r.text, files: r.photoUrl ? [{ kind: "image", url: r.photoUrl }] : [], notes };
}

export async function previewAnswer(input: { organizationId: string; channel: Channel; entryId: string }): Promise<SendPreview> {
  const plan = await answerPlan(input.organizationId, input.entryId, input.channel);
  const caps = capabilitiesFor(input.channel);
  const notes: string[] = [];
  const shown = plan.mediaKind && plan.files[0] ? [{ kind: plan.mediaKind, url: `/api/share/kb/${input.entryId}/media` }] : [];
  const others = plan.files.length - shown.length;
  if (others > 0) notes.push(`Además sale${others === 1 ? "" : "n"} ${others} archivo${others === 1 ? "" : "s"} (PDF u otros) detrás del mensaje.`);
  if (!caps.outboundMedia) notes.push(`${caps.label} no manda archivos: sale solo el texto.`);
  return { text: plan.text, files: shown, notes };
}
