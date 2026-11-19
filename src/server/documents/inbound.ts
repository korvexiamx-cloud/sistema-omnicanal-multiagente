import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeInsight, renderInsightForAgent, type Insight } from "@/lib/doc-insight";
import { readBudgetMs, understandFile } from "@/server/documents/understand";
import { ensureAssetAvailable, readMediaFile } from "@/server/whatsapp/media";

/** Cuántas lecturas recientes llegan completas al agente; las anteriores van en una línea. */
const FULL_READINGS = 3;
/** Cuánto espera un turno del agente a una lectura que sigue en curso (el tope real lo pone cada lectura). */
const WAIT_FOR_READING_MS = 45_000;

/** ¿Este negocio quiere que el sistema lea los archivos del cliente? (ENCENDIDO por defecto; hay interruptor para apagarlo) */
export async function isDocUnderstandingEnabled(organizationId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ v: schema.organization.docUnderstandingEnabled })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return rows[0]?.v ?? true;
}

/** Lecturas en curso en este proceso: un turno que llega mientras se lee un archivo espera a que termine. */
const inFlight = new Map<string, Promise<unknown>>();

/** Espera (con tope) a que terminen las lecturas en curso de estos adjuntos. Nunca lanza. */
export async function waitForReadings(assetIds: string[], maxMs = WAIT_FOR_READING_MS): Promise<void> {
  const pending = assetIds.map((id) => inFlight.get(id)).filter((p): p is Promise<unknown> => !!p);
  if (!pending.length) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled(pending),
    new Promise((resolve) => {
      timer = setTimeout(resolve, maxMs);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * Lee un adjunto entrante (PDF, CSV/texto, Excel, Word, foto o video) y guarda la lectura en el propio adjunto.
 * Nunca lanza y no tarda más de su presupuesto de tiempo: si no se puede, el mensaje queda igual que antes y el
 * agente recibe una nota de «archivo que no se pudo leer» para pedir el dato con naturalidad.
 */
export function analyzeInboundAsset(organizationId: string, assetId: string): Promise<Insight | null> {
  const existing = inFlight.get(assetId);
  if (existing) return existing as Promise<Insight | null>;
  const p = doAnalyze(organizationId, assetId).finally(() => {
    inFlight.delete(assetId);
  });
  inFlight.set(assetId, p);
  return p;
}

async function doAnalyze(organizationId: string, assetId: string): Promise<Insight | null> {
  try {
    const ready = await ensureAssetAvailable(organizationId, assetId);
    if (!ready) return null;
    if (ready.analysis) return normalizeInsight(ready.analysis);
    if (ready.fetchStatus !== "available") return null;
    const data = await readMediaFile(organizationId, assetId);
    const insight = await understandFile(data, ready.fileName, {
      deadlineAt: Date.now() + readBudgetMs(ready.kind === "video"),
    });
    await getDb()
      .update(schema.mediaAsset)
      .set({ analysis: insight, updatedAt: new Date() })
      .where(scoped(schema.mediaAsset.organizationId, organizationId, eq(schema.mediaAsset.id, assetId)));
    return insight;
  } catch (err) {
    console.warn(`[documentos] no se pudo analizar ${assetId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** Para el historial del agente: id del mensaje → texto de lo que el sistema leyó de su adjunto. */
export async function insightContextForMessages(
  organizationId: string,
  messages: { id: string; mediaAssetId: string | null }[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = messages.map((m) => m.mediaAssetId).filter((x): x is string => !!x);
  if (!ids.length) return out;
  const rows = await getDb()
    .select({ id: schema.mediaAsset.id, fileName: schema.mediaAsset.fileName, analysis: schema.mediaAsset.analysis })
    .from(schema.mediaAsset)
    .where(scoped(schema.mediaAsset.organizationId, organizationId, inArray(schema.mediaAsset.id, ids)));
  const byAsset = new Map(rows.map((r) => [r.id, r]));
  const read = messages.flatMap((m) => {
    const row = m.mediaAssetId ? byAsset.get(m.mediaAssetId) : undefined;
    const insight = row?.analysis ? normalizeInsight(row.analysis) : null;
    return row && insight ? [{ id: m.id, fileName: row.fileName, insight }] : [];
  });
  read.forEach((item, i) => {
    // Los más recientes completos; los viejos, en una línea (cada lectura pesa y el historial se repite en cada turno).
    const recent = i >= read.length - FULL_READINGS;
    out.set(
      item.id,
      recent
        ? renderInsightForAgent(item.insight, item.fileName)
        : `[Archivo anterior del cliente${item.fileName ? ` «${item.fileName.slice(0, 60)}»` : ""}: ${item.insight.kindLabel}. ${item.insight.summary.slice(0, 160)}]`
    );
  });
  return out;
}
