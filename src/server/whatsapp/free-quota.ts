import { usdMxnRate } from "@/lib/fx";
import { and, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Bolsa gratis de WhatsApp (desde el 1-oct-2026): 1,000 mensajes de servicio
 * (respuestas dentro de las 24 h) al mes por número. No se acumula y se
 * reinicia el día 1.
 */
export const WA_FREE_SERVICE_QUOTA = 1000;

type FreeQuotaUsage = {
  used: number;
  limit: number;
  remaining: number;
  /** Primer instante del mes en curso (UTC). */
  periodStart: string;
  /** Cuándo se reinicia la bolsa (UTC). */
  resetsAt: string;
  /** Mensajes enviados dentro de la ventana gratis de 72 h de un anuncio: no gastan la bolsa. */
  freeByAds: number;
  /** Respuestas por encima de la bolsa gratis (las que Meta cobra). */
  overage: number;
  /** Tarifa por respuesta en USD (`WA_SERVICE_MESSAGE_PRICE_USD`); null si no está configurada. */
  pricePerMessageUsd: number | null;
  /** overage × tarifa; null sin tarifa. Estimado: la factura real es la de Meta. */
  estimatedCostUsd: number | null;
  /** Tipo de cambio USD→MXN de referencia. */
  usdMxnRate: number;
  /** Proyección a fin de mes al ritmo actual. */
  projectedUsed: number;
  projectedCostUsd: number | null;
};

/** Tarifa por respuesta de servicio que cobra Meta al agotar la bolsa (la de tu país, USD). */
function configuredPrice(): number | null {
  const n = Number(process.env.WA_SERVICE_MESSAGE_PRICE_USD);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Ventana [inicio, fin) del mes calendario de `now`, en UTC. */
export function monthWindow(now: Date): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

/**
 * Respuestas de servicio ENTREGADAS este mes por WhatsApp: salientes del agente
 * de IA o de un operador (las plantillas se cobran siempre y los ecos del
 * teléfono no pasan por la API), sin conversaciones del Laboratorio.
 *
 * Es una APROXIMACIÓN: Meta es quien cuenta de verdad. Los mensajes enviados
 * dentro de la ventana de 72 h de un anuncio Click-to-WhatsApp (`ad_window_until`)
 * son gratis y NO gastan la bolsa: se cuentan aparte en `freeByAds`.
 */
export async function getFreeQuotaUsage(
  organizationId: string,
  now: Date = new Date()
): Promise<FreeQuotaUsage> {
  const { start, end } = monthWindow(now);
  // ¿El mensaje se mandó dentro de las 72 h gratis de un anuncio?
  const inAdWindow = sql`coalesce(${schema.message.createdAt} >= ${schema.conversation.adWindowUntil} - interval '72 hours' and ${schema.message.createdAt} < ${schema.conversation.adWindowUntil}, false)`;
  const countOut = async (extra: ReturnType<typeof sql>) => {
    const rows = await getDb()
      .select({ n: count() })
      .from(schema.message)
      .innerJoin(
        schema.conversation,
        eq(schema.conversation.id, schema.message.conversationId)
      )
      .where(
        scoped(
          schema.message.organizationId,
          organizationId,
          and(
            eq(schema.conversation.channel, "whatsapp"),
            eq(schema.conversation.isTest, false),
            eq(schema.message.direction, "out"),
            inArray(schema.message.origin, ["ai", "operator"]),
            inArray(schema.message.status, ["delivered", "read"]),
            gte(schema.message.createdAt, start),
            lt(schema.message.createdAt, end),
            extra
          )
        )
      );
    return rows[0]?.n ?? 0;
  };
  const [used, freeByAds] = await Promise.all([countOut(sql`not ${inAdWindow}`), countOut(inAdWindow)]);
  const price = configuredPrice();
  const overage = Math.max(0, used - WA_FREE_SERVICE_QUOTA);
  const elapsedDays = Math.max(1, (now.getTime() - start.getTime()) / 86_400_000);
  const monthDays = (end.getTime() - start.getTime()) / 86_400_000;
  const projectedUsed = Math.round((used / elapsedDays) * monthDays);
  const cost = (n: number) => (price === null ? null : Math.round(n * price * 100) / 100);
  return {
    freeByAds,
    overage,
    pricePerMessageUsd: price,
    estimatedCostUsd: cost(overage),
    projectedUsed,
    projectedCostUsd: cost(Math.max(0, projectedUsed - WA_FREE_SERVICE_QUOTA)),
    used,
    limit: WA_FREE_SERVICE_QUOTA,
    remaining: Math.max(0, WA_FREE_SERVICE_QUOTA - used),
    periodStart: start.toISOString(),
    resetsAt: end.toISOString(),
    usdMxnRate: usdMxnRate(),
  };
}
