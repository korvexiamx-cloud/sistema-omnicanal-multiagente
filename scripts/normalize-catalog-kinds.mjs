/**
 * Reasigna a «otro» los artículos del catálogo cuya sección (`catalog_item.kind`) ya no existe en el producto
 * (las 20 vigentes viven en `src/lib/catalog-kinds.ts`; «paquete», de una versión anterior, se muestra como «suscripcion» y NO se reasigna). OPCIONAL: la app ya muestra y
 * envía esos artículos como «Otro» con sus campos como campos libres (`kindMeta`, `src/lib/catalog-kinds.ts`); este
 * script solo deja la base consistente. NO borra ni toca los atributos. Por defecto es VISTA PREVIA; con --apply
 * escribe. Re-ejecutable (idempotente).
 *
 *   node --env-file=.env scripts/normalize-catalog-kinds.mjs           # vista previa
 *   node --env-file=.env scripts/normalize-catalog-kinds.mjs --apply   # aplica
 */
import postgres from "postgres";

// Mantener igual a CATALOG_KINDS (src/lib/catalog-kinds.ts) + «paquete» (alias heredado: no se toca).
const KINDS = [
  "producto", "servicio", "vehiculo", "inmueble", "viaje", "plataforma", "dispositivo", "curso", "evento",
  "suscripcion", "alimento", "hospedaje", "financiero", "salud", "flores", "belleza", "mascotas",
  "automotriz", "construccion", "otro", "paquete",
];
const apply = process.argv.includes("--apply");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL no está definida");
  process.exit(1);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const rows = await sql`select kind, count(*)::int as n from catalog_item where kind <> all(${KINDS}) group by kind order by n desc`;
  const total = rows.reduce((a, r) => a + r.n, 0);
  console.log(`Artículos con una sección que ya no existe: ${total}.`);
  for (const r of rows) console.log(`  ${r.kind}: ${r.n}`);
  if (!apply) {
    console.log("\nVista previa: no se escribió nada. Corre con --apply para reasignarlos a «otro».");
  } else {
    const res = await sql`update catalog_item set kind = 'otro' where kind <> all(${KINDS})`;
    console.log(`\nListo: ${res.count} artículo(s) reasignado(s) a «otro».`);
  }
} finally {
  await sql.end();
}
