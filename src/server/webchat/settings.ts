import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export type WebchatSettings = typeof schema.webchatSettings.$inferSelect;

export async function getWebchatSettingsByOrg(organizationId: string): Promise<WebchatSettings | null> {
  const rows = await getDb()
    .select()
    .from(schema.webchatSettings)
    .where(scoped(schema.webchatSettings.organizationId, organizationId))
    .limit(1);
  return rows[0] ?? null;
}

/** Enrutado del widget: la llave pública del sitio. */
export async function getWebchatSettingsBySiteKey(siteKey: string): Promise<WebchatSettings | null> {
  const rows = await getDb()
    .select()
    .from(schema.webchatSettings)
    .where(eq(schema.webchatSettings.siteKey, siteKey))
    .limit(1);
  return rows[0] ?? null;
}

/** La primera vez crea la fila con la llave; después la devuelve tal cual (la llave NO cambia). */
export async function ensureWebchatSettings(organizationId: string): Promise<WebchatSettings> {
  const existing = await getWebchatSettingsByOrg(organizationId);
  if (existing) return existing;
  await getDb()
    .insert(schema.webchatSettings)
    .values({
      id: newId("webchatSettings"),
      organizationId,
      siteKey: randomBytes(16).toString("hex"),
    })
    .onConflictDoNothing({ target: [schema.webchatSettings.organizationId] });
  const created = await getWebchatSettingsByOrg(organizationId);
  if (!created) throw new Error("no se pudo crear la configuración del chat web");
  return created;
}

export async function updateWebchatSettings(
  organizationId: string,
  patch: Partial<
    Pick<
      WebchatSettings,
      "enabled" | "title" | "welcome" | "color" | "position" | "askName" | "allowedOrigins"
    >
  >
): Promise<WebchatSettings> {
  await ensureWebchatSettings(organizationId);
  await getDb()
    .update(schema.webchatSettings)
    .set({ ...patch, updatedAt: new Date() })
    .where(scoped(schema.webchatSettings.organizationId, organizationId));
  return (await getWebchatSettingsByOrg(organizationId))!;
}
