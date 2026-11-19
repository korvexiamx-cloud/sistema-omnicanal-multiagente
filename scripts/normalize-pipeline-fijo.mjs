/**
 * Lleva el pipeline de los negocios que YA existen a las 6 etapas fijas:
 * NUEVO · EN CONVERSACIÓN · INTERESADO · CLIENTE · PERDIDO
 * (ya sin STAFF: las personas del equipo no tienen trato; la etapa STAFF heredada se retira, ver abajo)
 * (la fuente es src/lib/pipeline-fixed.ts; mantén esta copia en línea).
 *
 * Es un script y no una migración A PROPÓSITO: las migraciones corren solas al arrancar el contenedor y esto
 * reescribe datos del negocio (mueve tratos y borra etapas). Por defecto es VISTA PREVIA: no escribe nada y
 * muestra, por negocio, qué etapas se conservan, cuáles se fusionan, a dónde se mueven los tratos y qué
 * configuración se apagaría. Solo con --apply escribe. Cada negocio va en su propia transacción. Re-ejecutable.
 *
 * Reglas (no adivina nada que cambie el significado de un trato):
 *  - Una etapa se conserva si su nombre coincide (sin acentos ni mayúsculas) con una fija Y su tipo es el correcto;
 *    la marcada «equipo» ya no se conserva (se retira, ver abajo).
 *  - La etapa STAFF heredada (is_staff o llamada «staff»/«equipo») se RETIRA: sus tratos son de personas del equipo.
 *    Se borran los que están vacíos (sin monto, servicios ni cobros); los que tengan datos se mueven a EN CONVERSACIÓN.
 *  - Cualquier otra etapa se fusiona por TIPO: abierta → EN CONVERSACIÓN, ganado → CLIENTE, perdido → PERDIDO.
 *    El tipo del trato nunca cambia, así que no se escriben eventos de etapa (no se cuentan ventas dos veces).
 *  - No dispara nada: ni cobros automáticos, ni conversiones a Meta, ni mensajes. Solo mueve filas.
 *  - Se crean las fijas que falten. Las etapas fusionadas se borran.
 *
 *   node --env-file=.env scripts/normalize-pipeline-fijo.mjs                    # vista previa de todos
 *   node --env-file=.env scripts/normalize-pipeline-fijo.mjs --org org_xxx      # vista previa de uno
 *   node --env-file=.env scripts/normalize-pipeline-fijo.mjs --org org_xxx --apply
 *   node --env-file=.env scripts/normalize-pipeline-fijo.mjs --all --apply      # TODOS los negocios (cada uno en su transacción)
 *
 * En producción va empaquetado en la imagen como `normalize-pipeline.mjs` (ver Dockerfile): desde la Terminal de
 * Coolify de la app, donde DATABASE_URL ya existe, sin `--env-file`:
 *   node normalize-pipeline.mjs                 # vista previa
 *   node normalize-pipeline.mjs --all --apply   # aplica a todos
 */
import { randomBytes } from "node:crypto";
import postgres from "postgres";

const FIXED = [
  { key: "nuevo", name: "NUEVO", kind: "open", isStaff: false },
  { key: "en conversacion", name: "EN CONVERSACIÓN", kind: "open", isStaff: false },
  { key: "interesado", name: "INTERESADO", kind: "open", isStaff: false },
  { key: "cliente", name: "CLIENTE", kind: "won", isStaff: false },
  { key: "perdido", name: "PERDIDO", kind: "lost", isStaff: false },
];
const MERGE_INTO = { open: "en conversacion", won: "cliente", lost: "perdido" };

const fold = (s) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const newStageId = () => `stg_${randomBytes(10).toString("hex")}`;

const apply = process.argv.includes("--apply");
const orgArg = process.argv.includes("--org") ? process.argv[process.argv.indexOf("--org") + 1] : null;
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL no está definida");
  process.exit(1);
}
if (process.argv.includes("--org") && !orgArg) {
  console.error("--org necesita el id de la organización");
  process.exit(1);
}
if (apply && !orgArg && !process.argv.includes("--all")) {
  console.error("--apply exige --org <id> (uno) o --all (todos), después de ver la vista previa.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });

/** Qué hacer con las etapas de un negocio (puro: no escribe). */
const isStaffStage = (s) => s.is_staff || ["staff", "equipo"].includes(fold(s.name));

function plan(allStages) {
  const staffStages = allStages.filter(isStaffStage);
  const stages = allStages.filter((s) => !isStaffStage(s));
  const keep = new Map(); // key fija → etapa existente que se conserva
  const used = new Set();
  for (const f of FIXED) {
    const hit = stages.find((s) => {
      if (used.has(s.id) || s.kind !== f.kind) return false;
      return fold(s.name) === f.key;
    });
    if (hit) {
      keep.set(f.key, hit);
      used.add(hit.id);
    }
  }
  const merges = stages.filter((s) => !used.has(s.id)).map((s) => ({ stage: s, into: MERGE_INTO[s.kind] }));
  const create = FIXED.filter((f) => !keep.has(f.key));
  return { keep, merges, create, staffStages };
}

try {
  const orgs = await sql`
    select id, name from organization ${orgArg ? sql`where id = ${orgArg}` : sql``} order by name`;
  if (orgArg && orgs.length === 0) {
    console.error(`No existe la organización ${orgArg}`);
    process.exit(1);
  }
  let pending = 0;
  let failed = 0;

  for (const org of orgs) {
    const stages = await sql`
      select s.id, s.name, s.kind, s.position, s.is_staff,
             (s.agent_instructions is not null or s.retargeting_message is not null or s.inactivity_message is not null) as has_texts,
             (select count(*)::int from lead l where l.stage_id = s.id) as leads,
             (select count(*)::int from stripe_credentials p where p.auto_send_stage_id = s.id) as auto_send
      from pipeline_stage s where s.organization_id = ${org.id} order by s.position`;
    const p = plan(stages);
    const alreadyFixed =
      p.merges.length === 0 &&
      p.create.length === 0 &&
      p.staffStages.length === 0 &&
      FIXED.every((f, i) => {
        const s = p.keep.get(f.key);
        return s && s.name === f.name && s.position === i && s.is_staff === f.isStaff;
      });
    if (alreadyFixed) {
      console.log(`[${org.name}] (${org.id}) ya tiene las 5 etapas fijas.`);
      continue;
    }
    pending += 1;
    console.log(`\n[${org.name}] (${org.id})`);
    console.log("  Hoy:", stages.map((s) => `${s.name}(${s.kind}${s.is_staff ? ",staff" : ""},${s.leads})`).join(" · "));
    console.log("  Quedaría: " + FIXED.map((f) => f.name).join(" · "));
    for (const f of p.create) console.log(`  + se CREA ${f.name}`);
    for (const st of p.staffStages) {
      console.log(`  - «${st.name}» (equipo, ${st.leads} tratos) se RETIRA: tratos vacíos se borran, con datos pasan a EN CONVERSACIÓN`);
    }
    for (const m of p.merges) {
      const warn = [];
      if (m.stage.has_texts) warn.push("pierde sus textos de agente");
      if (m.stage.auto_send) warn.push("se APAGA el envío automático de Pagos");
      console.log(
        `  - «${m.stage.name}» (${m.stage.kind}, ${m.stage.leads} tratos) se fusiona en ${
          FIXED.find((f) => f.key === m.into).name
        }${warn.length ? "  ⚠ " + warn.join("; ") : ""}`
      );
    }

    if (!apply) continue;

    try {
    await sql.begin(async (tx) => {
      // 1) crear las que faltan (con posición provisoria; se ordenan en el paso 3)
      const idByKey = new Map([...p.keep].map(([k, s]) => [k, s.id]));
      for (const f of p.create) {
        const id = newStageId();
        await tx`insert into pipeline_stage (id, organization_id, name, position, kind, is_staff)
                 values (${id}, ${org.id}, ${f.name}, 1000, ${f.kind}, false)`;
        idByKey.set(f.key, id);
      }
      // 1b) retirar STAFF: borra los tratos vacíos y pasa el resto a EN CONVERSACIÓN
      for (const st of p.staffStages) {
        await tx`delete from lead l
                 where l.stage_id = ${st.id} and l.organization_id = ${org.id}
                   and (l.amount_cents is null or l.amount_cents = 0)
                   and not exists (select 1 from lead_item i where i.contact_id = l.contact_id)
                   and not exists (select 1 from payment_link pl where pl.lead_id = l.id)`;
        await tx`update lead set stage_id = ${idByKey.get("en conversacion")} where stage_id = ${st.id} and organization_id = ${org.id}`;
        await tx`delete from pipeline_stage where id = ${st.id} and organization_id = ${org.id}`;
      }
      // 2) mover los tratos de las que se fusionan y borrarlas
      for (const m of p.merges) {
        await tx`update lead set stage_id = ${idByKey.get(m.into)} where stage_id = ${m.stage.id} and organization_id = ${org.id}`;
        await tx`delete from pipeline_stage where id = ${m.stage.id} and organization_id = ${org.id}`;
      }
      // 3) nombre, tipo, orden y STAFF (una sola etapa del equipo por negocio)
      await tx`update pipeline_stage set is_staff = false where organization_id = ${org.id}`;
      for (const [i, f] of FIXED.entries()) {
        await tx`update pipeline_stage set name = ${f.name}, kind = ${f.kind}, position = ${i}, is_staff = ${f.isStaff}
                 where id = ${idByKey.get(f.key)} and organization_id = ${org.id}`;
      }
    });
    console.log("  ✔ aplicado.");
    } catch (err) {
      failed += 1;
      console.error(`  ✖ FALLÓ y no se cambió nada en este negocio (su transacción se revirtió): ${err.message}`);
    }
  }

  console.log(
    apply
      ? `\nListo.${failed ? ` ${failed} negocio(s) fallaron: corrige y vuelve a correr (es re-ejecutable).` : ""}`
      : `\nVista previa: no se escribió nada. ${pending} negocio(s) por normalizar. Para aplicar: --org <id> --apply (uno) o --all --apply (todos)`
  );
} finally {
  await sql.end();
}
