/**
 * Limpia las notas `[IA]` que ya están guardadas en los contactos: quita las que repiten el nombre o la Ficha
 * («Giro: cuidar niños», «Nombre del contacto: Dena»), los acuses («Respondió 'Ok'…») y las repetidas.
 * Usa las MISMAS reglas que el agente al escribir (src/lib/lead-note.ts). Lo escrito por una persona
 * (líneas sin `[IA]`) no se toca jamás.
 *
 * Es un script y no una migración A PROPÓSITO: reescribe datos del negocio. Por defecto es VISTA PREVIA
 * (no escribe nada); solo con --apply escribe. Re-ejecutable.
 *
 *   node limpiar-notas-ia.mjs                      # vista previa de todos los negocios
 *   node limpiar-notas-ia.mjs --org org_xxx        # vista previa de uno
 *   node limpiar-notas-ia.mjs --org org_xxx --apply
 *   node limpiar-notas-ia.mjs --all --apply        # TODOS los negocios
 *
 * En producción va empaquetado en la imagen como `limpiar-notas-ia.mjs` (ver Dockerfile): desde la Terminal de
 * Coolify de la app, donde DATABASE_URL ya existe.
 */
import postgres from "postgres";
import { cleanNotes, factsOf } from "@/lib/lead-note";

const apply = process.argv.includes("--apply");
const all = process.argv.includes("--all");
const orgIdx = process.argv.indexOf("--org");
const orgArg = orgIdx >= 0 ? process.argv[orgIdx + 1] : undefined;
const url = process.env.DATABASE_URL;

if (!url) {
  console.error("DATABASE_URL no está definida");
  process.exit(1);
}
if (orgIdx >= 0 && !orgArg) {
  console.error("--org necesita el id de la organización");
  process.exit(1);
}
if (apply && !orgArg && !all) {
  console.error("--apply exige --org <id> (uno) o --all (todos), después de ver la vista previa.");
  process.exit(1);
}

type Row = { id: string; organization_id: string; name: string; notes: string; ficha: Record<string, unknown> | null };

const sql = postgres(url, { max: 1 });
try {
  const rows = await sql<Row[]>`
    select id, organization_id, name, notes, ficha
    from contact
    where notes like '%[IA]%' ${orgArg ? sql`and organization_id = ${orgArg}` : sql``}
    order by organization_id, id`;

  let changed = 0;
  let removedLines = 0;
  for (const r of rows) {
    // Nombres de catálogo no se consultan aquí: solo se aplican las reglas de Ficha, nombre y acuses.
    const cleaned = cleanNotes(r.notes, [], factsOf(r.name, r.ficha));
    if (cleaned === r.notes) continue;
    changed++;
    removedLines += r.notes.split("\n").length - (cleaned ? cleaned.split("\n").length : 0);
    console.log(`\n— ${r.name} (${r.id}, ${r.organization_id})`);
    console.log(r.notes.split("\n").map((l) => `   antes:   ${l}`).join("\n"));
    console.log(cleaned ? cleaned.split("\n").map((l) => `   después: ${l}`).join("\n") : "   después: (sin notas)");
    if (apply) {
      await sql`update contact set notes = ${cleaned} where id = ${r.id} and organization_id = ${r.organization_id}`;
    }
  }
  console.log(
    `\n${apply ? "Aplicado" : "Vista previa"}: ${changed} contacto(s), ${removedLines} línea(s) quitadas de ${rows.length} con notas [IA].`
  );
  if (!apply && changed > 0) console.log("Para escribir los cambios: agrega --org <id> --apply (o --all --apply).");
} finally {
  await sql.end();
}
