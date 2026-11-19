import { asc } from "drizzle-orm";
import { withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { renderKb } from "@/server/ai/prompts";

export const dynamic = "force-dynamic";

/**
 * Tamaño estimado del conocimiento que va DIRECTO al prompt (preguntas y bloques escritos a mano); umbral de aviso
 * heurístico: ~24.000 caracteres (≈6k tokens). Las fuentes cargadas se buscan por fragmentos y no cuentan aquí.
 */
const WARN_CHARS = 24_000;

export const GET = withPage("agent", async (session) => {
  const db = getDb();
  const entries = await db
    .select()
    .from(schema.kbEntry)
    .where(scoped(schema.kbEntry.organizationId, session.organizationId))
    .orderBy(asc(schema.kbEntry.createdAt));
  // Las fuentes (PDF, CSV, páginas, NocoDB) ya no entran completas al prompt: se buscan por fragmentos.
  const chars = renderKb(entries.filter((e) => e.kind === "qa" || e.kind === "block")).length;
  return Response.json({
    chars,
    warnAt: WARN_CHARS,
    warning: chars >= WARN_CHARS,
  });
});
