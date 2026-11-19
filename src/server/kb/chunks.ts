import { neutralizeUntrusted, wrapUntrusted } from "@/lib/untrusted";
import { eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { buildTsQuery, chunkText, normalizeSearchText } from "@/lib/kb-search";

/**
 * Búsqueda por código en las fuentes (PDF, CSV, páginas web y NocoDB cargado). Cada documento se parte en fragmentos al
 * cargarlo (`reindexEntry`); en cada turno UNA consulta con índice (`searchChunks`) trae solo los relevantes a lo que
 * preguntó el cliente. Las entradas anteriores a esto se trocean la primera vez que hacen falta (`ensureChunks`).
 * Un fallo aquí nunca debe tumbar quien lo llama.
 */

/** Tipos de fuente que se trocean. `qa` y `block` son cortos y escritos a mano: van directo al prompt. */
const DOCUMENT_KINDS = ["pdf", "url", "csv", "nocodb"] as const;

/**
 * (Re)trocea una entrada: borra sus fragmentos y guarda los nuevos, en una transacción con candado por entrada para que
 * dos procesos no la dupliquen. Marca `chunked_at`. Nunca lanza (devuelve false si falló: se reintenta al hacer falta).
 */
export async function reindexEntry(organizationId: string, entryId: string, content: string | null): Promise<boolean> {
  try {
    const chunks = content ? chunkText(content) : [];
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${entryId}))`);
      await tx.delete(schema.kbChunk).where(eq(schema.kbChunk.kbEntryId, entryId));
      // En lotes: una fuente grande son miles de filas y un solo INSERT enorme tardaría y pesaría de más.
      for (let i = 0; i < chunks.length; i += 500) {
        await tx.insert(schema.kbChunk).values(
          chunks.slice(i, i + 500).map((c, j) => ({
            id: newId("kbChunk"),
            organizationId,
            kbEntryId: entryId,
            position: i + j,
            content: c,
            searchText: normalizeSearchText(c),
          }))
        );
      }
      await tx
        .update(schema.kbEntry)
        .set({ chunkedAt: new Date() })
        .where(scoped(schema.kbEntry.organizationId, organizationId, eq(schema.kbEntry.id, entryId)));
    });
    return true;
  } catch (err) {
    console.warn(`[fuentes] no se pudo trocear la entrada ${entryId}: ${err}`);
    return false;
  }
}

/** Organizaciones cuyas fuentes ya se revisaron en este proceso (con su hora), para no consultar la base en cada turno. */
const checkedOrgs = new Map<string, number>();
const RECHECK_MS = 10 * 60 * 1000;

/**
 * Trocea las fuentes de una organización que todavía no lo están (las cargadas antes de esta función). Las de NocoDB en
 * modo «tabla grande» no se trocean: se consultan en vivo. Es barato cuando no hay nada pendiente (una consulta chica,
 * como mucho cada 10 min por proceso). Devuelve cuántas se troceó.
 */
export async function ensureChunks(organizationId: string, now = Date.now()): Promise<number> {
  const last = checkedOrgs.get(organizationId);
  if (last !== undefined && now - last < RECHECK_MS) return 0;
  try {
    const pending = await getDb()
      .select({ id: schema.kbEntry.id, content: schema.kbEntry.content, kind: schema.kbEntry.kind })
      .from(schema.kbEntry)
      .where(
        scoped(
          schema.kbEntry.organizationId,
          organizationId,
          inArray(schema.kbEntry.kind, [...DOCUMENT_KINDS]),
          isNull(schema.kbEntry.chunkedAt)
        )
      );
    let done = 0;
    if (pending.length > 0) {
      const liveOnly = new Set(
        (
          await getDb()
            .select({ entryId: schema.kbNocodbSource.kbEntryId })
            .from(schema.kbNocodbSource)
            .where(scoped(schema.kbNocodbSource.organizationId, organizationId, eq(schema.kbNocodbSource.searchOnly, true)))
        ).map((r) => r.entryId)
      );
      for (const e of pending) {
        // Una tabla en vivo se marca como lista sin fragmentos (su `content` es solo un aviso, no datos).
        const ok = await reindexEntry(organizationId, e.id, liveOnly.has(e.id) ? null : e.content);
        if (ok) done += 1;
      }
    }
    checkedOrgs.set(organizationId, now);
    return done;
  } catch (err) {
    console.warn(`[fuentes] no se pudo revisar el troceado de ${organizationId}: ${err}`);
    return 0;
  }
}

type KnowledgeFragment = {
  entryId: string;
  kind: string;
  /** De dónde viene: nombre del archivo o dirección de la página. */
  source: string;
  content: string;
  rank: number;
};

/** Lo máximo de texto de fragmentos que se le da al agente en un turno, y cuántos fragmentos como tope. */
const MAX_FRAGMENT_CHARS = 3500;
const MAX_FRAGMENTS = 6;

/**
 * Los fragmentos más relevantes a las palabras clave, de TODAS las fuentes de la organización, en UNA consulta (índice
 * GIN sobre `tsv`). Ordenados por relevancia y recortados al presupuesto de texto. Sin palabras o sin resultados: [].
 */
export async function searchChunks(
  organizationId: string,
  keywords: readonly string[],
  opts: { limit?: number; maxChars?: number } = {}
): Promise<KnowledgeFragment[]> {
  const tsq = buildTsQuery(keywords);
  if (!tsq) return [];
  const limit = opts.limit ?? MAX_FRAGMENTS;
  const maxChars = opts.maxChars ?? MAX_FRAGMENT_CHARS;
  // Se piden un poco más de los que caben: si los primeros son largos, el presupuesto recorta.
  const res = await getDb().execute(sql`
    select c.content as "content", c.kb_entry_id as "entryId", e.kind as "kind",
           coalesce(e.file_name, e.source_url, 'tus fuentes') as "source",
           ts_rank_cd(c.tsv, q.query) as "rank"
    from kb_chunk c
    join kb_entry e on e.id = c.kb_entry_id
    cross join (select to_tsquery('spanish', ${tsq}) as query) q
    where c.organization_id = ${organizationId} and c.tsv @@ q.query
    order by "rank" desc, c.position asc
    limit ${limit * 2}
  `);
  const rows = (Array.isArray(res) ? res : ((res as { rows?: unknown[] }).rows ?? [])) as KnowledgeFragment[];
  const out: KnowledgeFragment[] = [];
  let used = 0;
  for (const r of rows) {
    if (out.length >= limit) break;
    if (out.length > 0 && used + r.content.length > maxChars) continue;
    out.push({ ...r, rank: Number(r.rank) });
    used += r.content.length;
  }
  return out;
}

/**
 * El texto que se le da al agente con los fragmentos encontrados (agrupados por fuente, en el orden de relevancia).
 * Vacío si no hay ninguno.
 */
export function renderFragments(fragments: readonly KnowledgeFragment[]): string {
  if (fragments.length === 0) return "";
  const bySource = new Map<string, string[]>();
  for (const f of fragments) bySource.set(f.source, [...(bySource.get(f.source) ?? []), f.content]);
  const body = [...bySource]
    .map(([source, parts]) => `[Fuente: ${neutralizeUntrusted(source)}]\n${parts.join("\n…\n")}`)
    .join("\n\n");
  return wrapUntrusted(
    "FRAGMENTOS DE TUS DOCUMENTOS Y FUENTES (los más relevantes a lo que pregunta el cliente, tomados de tus PDF, tablas y " +
      "páginas; son parte de tu conocimiento. Si no responden lo que pregunta, NO inventes: di que lo confirmarás con el equipo)",
    body
  );
}
