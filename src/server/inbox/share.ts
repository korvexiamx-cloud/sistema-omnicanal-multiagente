import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { Channel } from "@/lib/channels";
import { parseAttachments } from "@/lib/message-attachments";
import { resolveAttachments } from "@/server/ai/attachment-delivery";
import type { MediaFile } from "@/server/catalog/media-files";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { mapsLinkFor, renderLocationText } from "@/lib/location-share";
import { agendaEnabled } from "@/server/agenda/flag";
import { listLocationMedia } from "@/server/agenda/location-media";
import { sendMediaMessage, sendText } from "@/server/inbox/send";
import { sendProfessionalCard } from "@/server/team/card";
import { listProfiles } from "@/server/team/profile";
import { readMediaFile } from "@/server/whatsapp/media";

/**
 * «Compartir» de la Bandeja: mandar a mano un lugar dado de alta o el perfil de una persona del equipo al chat abierto.
 * Los lugares viven con la agenda (si esa bandera está apagada no hay lugares que ofrecer); los perfiles, solo los de
 * quien se muestra a clientes («Mostrar a clientes»), y sale únicamente lo que cada persona dejó visible.
 */

type ShareOptions = {
  locations: { id: string; name: string; address: string | null; hasLink: boolean }[];
  profiles: { userId: string; name: string; title: string | null }[];
  /** Respuestas (pregunta/respuesta) del Conocimiento: se mandan con su video, imagen, PDF y enlaces. */
  answers: { id: string; question: string; hasMedia: boolean }[];
};

export async function listShareOptions(organizationId: string): Promise<ShareOptions> {
  const db = getDb();
  const locations = agendaEnabled()
    ? await db
        .select()
        .from(schema.agendaLocation)
        .where(scoped(schema.agendaLocation.organizationId, organizationId, eq(schema.agendaLocation.active, true)))
        .orderBy(asc(schema.agendaLocation.name))
    : [];
  const profiles = (await listProfiles(organizationId)).filter((p) => p.showToClients);
  const answers = await db
    .select()
    .from(schema.kbEntry)
    .where(
      scoped(schema.kbEntry.organizationId, organizationId, and(eq(schema.kbEntry.kind, "qa"), isNotNull(schema.kbEntry.answer)))
    )
    .orderBy(desc(schema.kbEntry.updatedAt));
  return {
    answers: answers
      .filter((a) => (a.answer ?? "").trim() !== "")
      .map((a) => ({
        id: a.id,
        question: a.question?.trim() || (a.answer ?? "").slice(0, 80),
        hasMedia: Boolean(a.mediaMime || a.docName || parseAttachments(a.attachments).length),
      })),
    locations: locations.map((l) => ({ id: l.id, name: l.name, address: l.address, hasLink: mapsLinkFor(l) !== null })),
    profiles: profiles.map((p) => ({ userId: p.userId, name: p.publicName || p.name, title: p.title })),
  };
}

export class ShareError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

const CARD_REASON: Record<string, string> = {
  hidden: "Esta persona no se muestra a clientes (Ajustes → Equipo → Perfil).",
  empty: "Esta persona no tiene datos visibles para clientes que mandar.",
  not_found: "No se encontró el perfil.",
  disabled: "No se pudo mandar el perfil.",
  already_sent: "Ya se mandó.",
  failed: "No se pudo mandar el perfil.",
};

export async function shareLocation(input: {
  organizationId: string;
  conversationId: string;
  /** NULL cuando lo manda una automatización: sale sin firma. */
  userId: string | null;
  locationId: string;
}): Promise<void> {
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
  if (!loc) throw new ShareError(404, "Ese lugar ya no existe");
  const text = renderLocationText(loc);
  const photo = (await listLocationMedia(input.organizationId, loc.id).catch(() => [])).find((m) => m.kind === "image");
  if (photo) {
    try {
      await sendMediaMessage({
        conversationId: input.conversationId,
        organizationId: input.organizationId,
        file: { data: await readMediaFile(input.organizationId, photo.assetId), mimeType: photo.mime },
        caption: text.slice(0, 1024),
        sentByUserId: input.userId,
      });
      return;
    } catch (err) {
      // Canal sin adjuntos o archivo ilegible: va el texto. Una ventana cerrada o un canal caído vuelve a fallar ahí.
      console.warn("[compartir] no se pudo mandar la foto del lugar, va solo el texto:", err);
    }
  }
  await sendText({
    conversationId: input.conversationId,
    organizationId: input.organizationId,
    text,
    sentByUserId: input.userId,
  });
}

export async function shareProfile(input: {
  organizationId: string;
  conversationId: string;
  userId: string | null;
  memberUserId: string;
}): Promise<void> {
  const r = await sendProfessionalCard({
    organizationId: input.organizationId,
    conversationId: input.conversationId,
    userId: input.memberUserId,
    trigger: "question",
    manual: { byUserId: input.userId },
  });
  if (!r.sent) throw new ShareError(r.reason === "not_found" ? 404 : 409, CARD_REASON[r.reason] ?? "No se pudo mandar el perfil.");
}

/**
 * Lo que sale al mandar a mano una respuesta del Conocimiento: el texto de la respuesta con su enlace y los datos de
 * sus adjuntos (producto, perfil, lugar), y los archivos (video o imagen, PDF y archivos subidos). Mismo armado que
 * cuando el agente la usa; la vista previa y el envío salen de aquí.
 */
export async function answerPlan(
  organizationId: string,
  entryId: string,
  channel: Channel
): Promise<{ text: string; files: MediaFile[]; mediaKind: "image" | "video" | null }> {
  const entry = (
    await getDb()
      .select()
      .from(schema.kbEntry)
      .where(scoped(schema.kbEntry.organizationId, organizationId, and(eq(schema.kbEntry.id, entryId), eq(schema.kbEntry.kind, "qa"))))
      .limit(1)
  )[0];
  if (!entry || !(entry.answer ?? "").trim()) throw new ShareError(404, "Esa respuesta ya no existe");
  const extras = await resolveAttachments({ organizationId, channel, attachments: parseAttachments(entry.attachments) });
  const text = [entry.answer!.trim(), entry.linkUrl?.trim(), ...extras.lines].filter(Boolean).join("\n\n");
  const files: MediaFile[] = [];
  if (capabilitiesFor(channel).outboundMedia) {
    if (entry.mediaMime) files.push({ assetId: `kb-${entry.id}`, mime: entry.mediaMime });
    if (entry.docName) files.push({ assetId: `kb-${entry.id}-doc`, mime: "application/pdf", fileName: entry.docName });
    files.push(...extras.files);
  }
  const mediaKind = entry.mediaMime ? (entry.mediaMime.startsWith("video/") ? "video" : "image") : null;
  return { text, files: files.slice(0, 8), mediaKind };
}

export async function shareAnswer(input: {
  organizationId: string;
  conversationId: string;
  userId: string | null;
  entryId: string;
}): Promise<void> {
  const conv = (
    await getDb()
      .select({ channel: schema.conversation.channel })
      .from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, input.organizationId, eq(schema.conversation.id, input.conversationId)))
      .limit(1)
  )[0];
  if (!conv) throw new ShareError(404, "Conversación no encontrada");
  const plan = await answerPlan(input.organizationId, input.entryId, conv.channel);
  const base = { conversationId: input.conversationId, organizationId: input.organizationId, sentByUserId: input.userId };
  const first = plan.files[0];
  // El texto va de pie del primer archivo si es imagen o video y cabe; si no, sale primero y los archivos detrás.
  const captioned = !!first && (first.mime.startsWith("image/") || first.mime.startsWith("video/")) && plan.text.length <= 1024;
  if (!captioned) await sendText({ ...base, text: plan.text });
  for (const [i, f] of plan.files.entries()) {
    await sendMediaMessage({
      ...base,
      file: { data: await readMediaFile(input.organizationId, f.assetId), mimeType: f.mime, fileName: f.fileName },
      caption: captioned && i === 0 ? plan.text : undefined,
    });
  }
}
