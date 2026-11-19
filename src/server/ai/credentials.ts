import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";
import type { AiProvider } from "@/lib/ai";

/**
 * Proveedor de IA por organización — el operador carga la API key de cada cliente
 * desde el administrador (`/api/admin/clients/[id]/ai-key`); el cliente nunca
 * la ve ni la cambia. Las variables `AI_*`/`OPENROUTER_*` de la instancia son
 * solo el fallback para organizaciones sin key asignada.
 */

type OrgAiCredentials = {
  id: string;
  organizationId: string;
  provider: AiProvider;
  apiKey: string;
  baseUrl: string | null;
  model: string;
  judgeModel: string | null;
  status: "connected" | "reconnect_required";
  providedBy: "client" | "operator";
};

type Row = typeof schema.aiCredentials.$inferSelect;

function toCredentials(row: Row): OrgAiCredentials {
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider,
    apiKey: decryptSecret({
      cipher: row.apiKeyCipher,
      iv: row.apiKeyIv,
      tag: row.apiKeyTag,
    }),
    baseUrl: row.baseUrl,
    model: row.model,
    judgeModel: row.judgeModel,
    status: row.status,
    providedBy: row.providedBy,
  };
}

export async function getAiCredentialsByOrg(
  organizationId: string
): Promise<OrgAiCredentials | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.aiCredentials)
    .where(scoped(schema.aiCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function saveAiCredentials(input: {
  organizationId: string;
  provider: AiProvider;
  apiKey: string;
  baseUrl?: string | null;
  model: string;
  judgeModel?: string | null;
  /** Quién la puso; si se omite, en una key ya guardada se conserva el valor que tenía (el operador por defecto en una nueva). */
  providedBy?: "client" | "operator";
}): Promise<void> {
  const db = getDb();
  const enc = encryptSecret(input.apiKey);

  await db
    .insert(schema.aiCredentials)
    .values({
      id: newId("credentials"),
      organizationId: input.organizationId,
      provider: input.provider,
      apiKeyCipher: enc.cipher,
      apiKeyIv: enc.iv,
      apiKeyTag: enc.tag,
      baseUrl: input.baseUrl ?? null,
      model: input.model,
      judgeModel: input.judgeModel ?? null,
      status: "connected",
      providedBy: input.providedBy ?? "operator",
    })
    .onConflictDoUpdate({
      target: [schema.aiCredentials.organizationId],
      set: {
        provider: input.provider,
        apiKeyCipher: enc.cipher,
        apiKeyIv: enc.iv,
        apiKeyTag: enc.tag,
        baseUrl: input.baseUrl ?? null,
        model: input.model,
        judgeModel: input.judgeModel ?? null,
        status: "connected",
        ...(input.providedBy ? { providedBy: input.providedBy } : {}),
        updatedAt: new Date(),
      },
    });
}

/**
 * Quién paga la API de IA de la organización, sin que nadie lo marque:
 * - key conectada por el cliente → 'own' (le paga directo a su proveedor);
 * - key cargada por el operador, o sin key propia (cae a la de la instancia) → 'operator'.
 */
export async function getAiKeyMode(organizationId: string): Promise<"own" | "operator"> {
  // Lo que el negocio eligió manda (`organization.ai_source`); sin elección (negocios de siempre) se deduce de la key.
  const [org] = await getDb()
    .select({ source: schema.organization.aiSource })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (org?.source === "own") return "own";
  if (org?.source === "operator") return "operator";
  const rows = await getDb()
    .select({ providedBy: schema.aiCredentials.providedBy })
    .from(schema.aiCredentials)
    .where(scoped(schema.aiCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] && rows[0].providedBy === "client" ? "own" : "operator";
}

export async function deleteAiCredentials(organizationId: string): Promise<void> {
  const db = getDb();
  await db
    .delete(schema.aiCredentials)
    .where(scoped(schema.aiCredentials.organizationId, organizationId));
}

