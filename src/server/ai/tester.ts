import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { runAgentTurn } from "@/server/ai/pipeline";
import { upsertFicha } from "@/server/bot/ficha";
import { normalizeTestSlot, testSlotName, testSlotPhone } from "@/lib/test-slots";

/**
 * "Probar el agente" (Ajustes del agente): una conversación sandbox FIJA por
 * organización (a diferencia del Laboratorio, que crea una nueva por cada
 * corrida con seis personas distintas) — para que el dueño chatee libremente
 * con SU agente real mientras ajusta comportamiento y conocimiento. Mismo
 * sandbox que el Laboratorio (`is_test = true`): nunca toca la API real.
 */

async function getOrCreateTestContact(organizationId: string, slot = 1): Promise<string> {
  const db = getDb();
  const TEST_CONTACT_PHONE = testSlotPhone(slot);
  const rows = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.phone, TEST_CONTACT_PHONE)
      )
    )
    .limit(1);
  if (rows[0]) return rows[0].id;

  const inserted = await db
    .insert(schema.contact)
    .values({
      id: newId("contact"),
      organizationId,
      phone: TEST_CONTACT_PHONE,
      waIdentity: TEST_CONTACT_PHONE,
      name: testSlotName(slot),
      archivedAt: new Date(),
    })
    .onConflictDoNothing({
      target: [
        schema.contact.organizationId,
        schema.contact.channel,
        schema.contact.waIdentity,
      ],
    })
    .returning();
  if (inserted[0]) return inserted[0].id;

  const retry = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.phone, TEST_CONTACT_PHONE)
      )
    )
    .limit(1);
  return retry[0]!.id;
}

async function getOrCreateTestConversation(organizationId: string, slot = 1): Promise<string> {
  const db = getDb();
  const contactId = await getOrCreateTestContact(organizationId, slot);

  const rows = await db
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, true)
      )
    )
    .limit(1);
  if (rows[0]) return rows[0].id;

  const convId = newId("conversation");
  await db.insert(schema.conversation).values({
    id: convId,
    organizationId,
    contactId,
    isTest: true,
    aiEnabled: true,
  });
  return convId;
}

type TestMessage = {
  id: string;
  direction: "in" | "out";
  text: string | null;
  createdAt: string;
  /** Adjunto (foto, video, audio, PDF…) tal como lo vería el cliente. */
  media: {
    assetId: string;
    kind: "image" | "video" | "audio" | "document" | "sticker" | "location" | "contacts";
    mimeType: string | null;
    fileName: string | null;
    fileSize: number | null;
    caption: string | null;
    fetchStatus: "available" | "pending" | "failed";
    payload: unknown;
  } | null;
};

export async function getTestTranscript(organizationId: string, slot = 1): Promise<TestMessage[]> {
  const conversationId = await getOrCreateTestConversation(organizationId, normalizeTestSlot(slot));
  const db = getDb();
  const rows = await db
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .leftJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(eq(schema.message.conversationId, conversationId))
    .orderBy(asc(schema.message.createdAt));
  return rows.map(({ message: m, media }) => ({
    id: m.id,
    direction: m.direction,
    text: m.text,
    createdAt: m.createdAt.toISOString(),
    media: media
      ? {
          assetId: media.id,
          kind: media.kind,
          mimeType: media.mimeType,
          fileName: media.fileName,
          fileSize: media.fileSize,
          caption: media.caption,
          fetchStatus: media.fetchStatus,
          payload: media.payload,
        }
      : null,
  }));
}

/** Manda un mensaje "del cliente" y corre UN turno real del agente sobre él. */
export async function sendTestMessage(
  organizationId: string,
  text: string,
  asStaffId?: string,
  /** El agente que se está probando (Agente de IA con varios agentes); sin él, el del canal de la conversación de prueba. */
  agentId?: string,
  /** Probar como este cliente registrado (Modo clientes). */
  asClientId?: string,
  /** Cuál de los 10 clientes simulados escribe (1 a 10). */
  slot = 1
): Promise<TestMessage[]> {
  const db = getDb();
  slot = normalizeTestSlot(slot);
  const conversationId = await getOrCreateTestConversation(organizationId, slot);
  const now = new Date();

  await db.insert(schema.message).values({
    id: newId("message"),
    organizationId,
    conversationId,
    direction: "in",
    type: "text",
    text,
    status: "delivered",
    waTimestamp: now,
  });
  await db
    .update(schema.conversation)
    .set({ lastInboundAt: now, lastMessageAt: now, updatedAt: now })
    .where(eq(schema.conversation.id, conversationId));

  await runAgentTurn(conversationId, { asStaffId, agentId, asClientId });

  return getTestTranscript(organizationId, slot);
}

/** Empieza de cero: nueva conversación sandbox (la anterior queda archivada, no se borra). */
export async function resetTestConversation(organizationId: string, slot = 1): Promise<void> {
  const db = getDb();
  slot = normalizeTestSlot(slot);
  const contactId = await getOrCreateTestContact(organizationId, slot);
  // Un solo contacto de prueba por organización (índice único), así que en
  // vez de crear otro para "reiniciar", se borran sus conversaciones y
  // mensajes de prueba — nadie más los referencia (contacto archivado, sin
  // leads ni actividad real).
  const rows = await db
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, true)
      )
    );
  for (const row of rows) {
    await db.delete(schema.message).where(eq(schema.message.conversationId, row.id));
    await db.delete(schema.conversation).where(eq(schema.conversation.id, row.id));
  }
  // La ficha (presupuesto, nombre, preferencias…) también es de la prueba: si no se limpia, el agente «recuerda»
  // datos de una prueba anterior y la siguiente conversación ya no empieza de cero. Se borra por la única puerta
  // de la ficha (`upsertFicha`, `null` borra una clave), no escribiendo la columna a mano.
  const actual = await db
    .select({ ficha: schema.contact.ficha })
    .from(schema.contact)
    .where(and(eq(schema.contact.id, contactId), eq(schema.contact.organizationId, organizationId)))
    .limit(1)
    .then((r) => r[0]?.ficha ?? null);
  const borrar = Object.fromEntries(Object.keys(actual ?? {}).map((k) => [k, null]));
  if (Object.keys(borrar).length > 0) await upsertFicha({ organizationId, contactId, ficha: borrar });

  // La memoria del agente (`loadConversationMemory`) también lee las notas y el nombre del contacto, la etapa de su trato
  // y su cita vigente: sin limpiarlos, «Reiniciar» seguía contestando con el giro, las personas y la etapa de la prueba
  // anterior. Todo esto es del contacto de prueba (archivado, sin actividad real); las citas, solo las de prueba.
  await db
    .update(schema.contact)
    .set({ notes: null, name: testSlotName(slot), updatedAt: new Date() })
    .where(and(eq(schema.contact.id, contactId), eq(schema.contact.organizationId, organizationId)));
  await db
    .delete(schema.lead)
    .where(and(eq(schema.lead.contactId, contactId), eq(schema.lead.organizationId, organizationId)));
  await db
    .delete(schema.booking)
    .where(
      and(
        eq(schema.booking.contactId, contactId),
        eq(schema.booking.organizationId, organizationId),
        eq(schema.booking.isTest, true)
      )
    );
}
