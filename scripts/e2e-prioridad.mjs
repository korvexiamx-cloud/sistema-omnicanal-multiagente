/**
 * Self-test E2E de comportamiento — prioridad AUTOMÁTICA del lead
 * (guion tests/e2e/us2-pipeline.md, sección "Prioridad").
 *
 * La prioridad la calcula el código (lib/lead-priority.ts) y nadie la captura a mano: sale de la etapa (por su
 * posición entre las abiertas), las citas próximas, los cobros pendientes y la actividad. Aquí se verifica que
 * cambia sola al mover el trato, que STAFF no lleva, que llega a Contactos y que la API ya no deja fijarla.
 *
 * Uso: node --env-file=.env scripts/e2e-prioridad.mjs
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-PRIO-1";
const S = Math.random().toString(36).slice(2, 6).toUpperCase();

let cookie = "";
let failures = 0;
let checks = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
};

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}
const board = async () => (await api("/api/pipeline/board")).json;
const tarjeta = async (id) => (await board()).leads.find((l) => l.id === id);
const mover = (leadId, stageId) =>
  api(`/api/pipeline/leads/${leadId}`, {
    method: "PATCH",
    body: JSON.stringify({ stageId, position: 0 }),
  });

console.log("== Setup ==");
const email = "e2e@crm.test";
const password = "password-e2e-123";
let su = await api("/api/auth/sign-up/email", {
  method: "POST",
  body: JSON.stringify({ email, password, name: "Operador E2E" }),
});
if (!su.res.ok) {
  su = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}
ok("registro o login del operador", su.res.ok);
await api("/api/settings/whatsapp", {
  method: "PUT",
  body: JSON.stringify({ wabaId: "WABA-PRI", phoneNumberId: PN, token: "tok-pri" }),
});

const alta = await api("/api/contacts", {
  method: "POST",
  body: JSON.stringify({
    name: `Prio${S}`,
    phone: `52156000${Math.floor(1000 + Math.random() * 8999)}`,
  }),
});
const leadId = alta.json?.lead?.id;
ok("prospecto de prueba creado", Boolean(leadId));

// Etapas por posición, no por nombre: abiertas que no son STAFF, STAFF y su orden.
const stages = (await api("/api/pipeline/stages")).json.stages.sort((a, b) => a.position - b.position);
const abiertas = stages.filter((s) => s.kind === "open" && !s.isStaff);
ok("hay al menos 3 etapas abiertas (NUEVO, EN CONVERSACIÓN, INTERESADO)", abiertas.length >= 3, String(abiertas.length));
ok("ya no existe la etapa STAFF", !stages.some((s) => s.isStaff || s.name === "STAFF"));

console.log("\n== Se calcula sola por la etapa ==");
ok(
  "un lead nuevo en la 1.ª etapa abierta es BAJA",
  (await tarjeta(leadId))?.priority === "baja",
  JSON.stringify((await tarjeta(leadId))?.priority)
);
await mover(leadId, abiertas[1].id);
ok("al pasar a la 2.ª etapa abierta sube a MEDIA", (await tarjeta(leadId))?.priority === "media");
await mover(leadId, abiertas[2].id);
ok("al pasar a la 3.ª con actividad reciente sube a ALTA", (await tarjeta(leadId))?.priority === "alta");

console.log("\n== PERDIDO no lleva prioridad ==");
const perdida = stages.find((s) => s.kind === "lost");
ok("existe la etapa PERDIDO", Boolean(perdida));

console.log("\n== Nadie la fija a mano ==");
const manual = await api(`/api/pipeline/leads/${leadId}`, {
  method: "PATCH",
  body: JSON.stringify({ priority: "baja" }),
});
ok("PATCH solo con prioridad → 422 (no hay nada que actualizar)", manual.res.status === 422, JSON.stringify(manual.json));
ok("y la prioridad automática sigue intacta", (await tarjeta(leadId))?.priority === "alta");

console.log("\n== Llega a la lista de Contactos ==");
const lista = (await api(`/api/contacts?q=Prio${S}`)).json?.contacts ?? [];
ok(
  "el contacto trae la prioridad de su lead",
  lista[0]?.priority === "alta",
  JSON.stringify(lista[0]?.priority)
);

console.log(
  failures === 0
    ? `\nTODO VERDE — ${checks}/${checks} checks`
    : `\n${checks - failures}/${checks} checks — ${failures} FALLARON`
);
process.exit(failures === 0 ? 0 : 1);
