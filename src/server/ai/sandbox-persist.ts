import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { readMediaFile, saveMediaFile, validateOutgoing } from "@/server/whatsapp/media";

/**
 * Sandbox del Laboratorio («Probar agente»): lo que el agente le MANDARÍA al cliente por un canal real se guarda como
 * mensaje de la conversación de prueba, para verlo igual que en el canal, y JAMÁS toca la API (FR-031). Todo lo que
 * en un canal sale como texto, foto con pie, nota de voz o tarjeta pasa por aquí cuando la conversación es de prueba.
 */
type SandboxConversation = { id: string; organizationId: string };

/** Mensaje saliente de texto del sandbox. */
export async function persistTestOutbound(conversation: SandboxConversation, text: string): Promise<void> {
  const db = getDb();
  await db.insert(schema.message).values({
    id: newId("message"),
    organizationId: conversation.organizationId,
    conversationId: conversation.id,
    direction: "out",
    type: "text",
    text,
    status: "sent",
    aiGenerated: true,
    origin: "ai",
  });
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversation.id));
}

/** Guarda un adjunto saliente del sandbox (copia el archivo como un asset propio del mensaje). */
export async function persistTestMedia(
  conversation: SandboxConversation,
  file: { sourceId?: string; data?: Buffer; mime: string; caption?: string; fileName?: string }
): Promise<boolean> {
  try {
    const data = file.data ?? (await readMediaFile(conversation.organizationId, file.sourceId!));
    const kind = validateOutgoing(file.mime, data.byteLength);
    const db = getDb();
    const assetId = newId("mediaAsset");
    const storagePath = await saveMediaFile(conversation.organizationId, assetId, data);
    await db.insert(schema.mediaAsset).values({
      id: assetId,
      organizationId: conversation.organizationId,
      kind,
      mimeType: file.mime,
      fileName: file.fileName ?? null,
      fileSize: data.byteLength,
      caption: file.caption ?? null,
      storagePath,
      fetchStatus: "available",
    });
    await db.insert(schema.message).values({
      id: newId("message"),
      organizationId: conversation.organizationId,
      conversationId: conversation.id,
      direction: "out",
      type: kind,
      text: null,
      status: "sent",
      aiGenerated: true,
      origin: "ai",
      mediaAssetId: assetId,
    });
    await db
      .update(schema.conversation)
      .set({ lastMessageAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.conversation.id, conversation.id));
    return true;
  } catch (err) {
    console.warn(`[agente] (prueba) no se pudo mostrar el adjunto ${file.sourceId ?? "voz"}:`, err);
    return false;
  }
}
