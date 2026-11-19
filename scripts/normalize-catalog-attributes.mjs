/**
 * Normaliza las claves de `catalog_item.attributes`: algunas se guardaron como
 * `{'motor'}` (llaves y comillas de un artefacto) y deben ser `motor`. La app ya
 * LEE ambas formas (`cleanAttributes`, `src/lib/catalog-kinds.ts`) y guarda siempre
 * la limpia; este script solo limpia lo que ya estaba guardado. NO borra nada:
 * si vienen las dos formas gana la limpia con valor, y los campos libres sin
 * metadato se conservan tal cual. Es un script y no una migración A PROPÓSITO
 * (reescribe datos del negocio): por defecto es VISTA PREVIA; con --apply escribe.
 * Re-ejecutable (idempotente).
 *
 *   node --env-file=.env scripts/normalize-catalog-attributes.mjs           # vista previa
 *   node --env-file=.env scripts/normalize-catalog-attributes.mjs --apply   # aplica
 */
import postgres from "postgres";

const normKey = (k) => k.replace(/[{}'"\s]/g, "");

function clean(attrs) {
  const out = {};
  const dirty = [];
  for (const [k, v] of Object.entries(attrs)) {
    const nk = normKey(k);
    if (!nk) continue;
    if (nk === k) out[nk] = v;
    else dirty.push([nk, v]);
  }
  for (const [nk, v] of dirty) {
    if (out[nk] === undefined || out[nk] === null || out[nk] === "") out[nk] = v;
  }
  return out;
}

const apply = process.argv.includes("--apply");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL no está definida");
  process.exit(1);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const rows = await sql`select id, name, attributes from catalog_item where attributes is not null`;
  const changes = [];
  for (const r of rows) {
    const attrs = typeof r.attributes === "string" ? JSON.parse(r.attributes) : r.attributes;
    if (!attrs || typeof attrs !== "object") continue;
    if (!Object.keys(attrs).some((k) => normKey(k) !== k)) continue;
    changes.push({ id: r.id, name: r.name, next: clean(attrs) });
  }
  console.log(`Artículos con atributos: ${rows.length}. Con claves por normalizar: ${changes.length}.`);
  for (const c of changes.slice(0, 50)) console.log(`  ${c.id}  ${c.name}`);
  if (!apply) {
    console.log("\nVista previa: no se escribió nada. Corre con --apply para normalizar.");
  } else {
    for (const c of changes) {
      await sql`update catalog_item set attributes = ${sql.json(c.next)} where id = ${c.id}`;
    }
    console.log(`\nListo: ${changes.length} artículo(s) normalizado(s).`);
  }
} finally {
  await sql.end();
}
