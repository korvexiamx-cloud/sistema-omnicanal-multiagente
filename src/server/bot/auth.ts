import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { apiError } from "@/lib/api";
import { checkRateLimit, isRateLimited } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";

/**
 * Autenticación de la API de servicio `/api/bot/*`.
 *
 * Esta superficie NO la consume el navegador: la consume un cerebro externo
 * (un microservicio propio del operador, en su mismo servidor) que quiere
 * conducir la conversación sin que el token de WhatsApp salga del CRM.
 * Header `X-API-Key` contra `BOT_API_KEY` (env), comparación en tiempo
 * constante. Sin `BOT_API_KEY` configurada, toda la superficie responde 401.
 */

// Fallos de llave por IP (más estricto que el tope general de 600/min).
const BAD_KEY_LIMIT = { windowMs: 60_000, max: 20 };

export function requireBotKey(req: Request): Response | null {
  const caller = clientIp(req.headers);
  const rl = checkRateLimit(`bot-api:${caller}`, { windowMs: 60_000, max: 600 });
  if (!rl.allowed) return apiError(429, "rate_limited", "Demasiadas solicitudes");

  // Fallos de llave por IP: al agotarse ni se compara la llave. Es por IP (no
  // global) para que un atacante no pueda dejar fuera a tu bot legítimo.
  const badKey = `bot-api:bad:${caller}`;
  if (isRateLimited(badKey, BAD_KEY_LIMIT)) {
    return apiError(429, "rate_limited", "Demasiadas solicitudes");
  }

  const expected = process.env.BOT_API_KEY;
  const provided = req.headers.get("x-api-key");
  if (!expected || expected.length < 16 || !provided) {
    checkRateLimit(badKey, BAD_KEY_LIMIT);
    return apiError(401, "unauthorized", "No autorizado");
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    checkRateLimit(badKey, BAD_KEY_LIMIT);
    return apiError(401, "unauthorized", "No autorizado");
  }
  return null;
}

/**
 * A qué organización le habla el cerebro externo. Esta API es de la INSTANCIA (una llave, `BOT_API_KEY`), así que
 * solo tiene sentido para un negocio: `BOT_ORG_ID` lo fija; sin él, solo si la instancia tiene UNA organización.
 * Con varias organizaciones y sin `BOT_ORG_ID` responde null (409): jamás se adivina «la primera», porque la llave
 * daría acceso a los datos de un negocio que no es el del bot. Cacheada en memoria: no cambia en runtime.
 */
let cachedOrgId: string | null | undefined;

export async function resolveInstanceOrg(): Promise<string | null> {
  if (cachedOrgId !== undefined) return cachedOrgId;
  const db = getDb();
  const wanted = process.env.BOT_ORG_ID?.trim();
  if (wanted) {
    const rows = await db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.id, wanted))
      .limit(1);
    cachedOrgId = rows[0]?.id ?? null;
    return cachedOrgId;
  }
  const rows = await db.select({ id: schema.organization.id }).from(schema.organization).limit(2);
  cachedOrgId = rows.length === 1 ? (rows[0]?.id ?? null) : null;
  return cachedOrgId;
}

