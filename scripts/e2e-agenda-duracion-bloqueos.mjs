/**
 * Self-test E2E de comportamiento — citas con hora de fin propia y bloqueos de días completos.
 *
 * Uso: node --env-file=.env scripts/e2e-agenda-duracion-bloqueos.mjs
 * Requiere: app corriendo con AGENDA=true, WA_MOCK_ENABLED=true, BD migrada y un negocio con plan.
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = "e2e@crm.test";
const PASS = "password-e2e-123";
let cookie = "";
let failures = 0;
const ok = (name, cond, extra = "") => {
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
};
const api = async (path, opts = {}) => {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { res, json };
};
const b = (o) => JSON.stringify(o);

let li = await api("/api/auth/sign-in/email", { method: "POST", body: b({ email: EMAIL, password: PASS }) });
if (!li.res.ok) li = await api("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Operador E2E" }) });
ok("sesión", li.res.ok);

// Un horario abierto toda la semana para poder agendar.
const team = (await api("/api/settings/team")).json;
const me = team.members.find((m) => m.userId === team.me);
const weekly = {};
for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) weekly[d] = [{ start: "08:00", end: "20:00" }];
const setHours = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: weekly, confirm: true }) });
ok("horario abierto de la persona", setHours.res.ok, JSON.stringify(setHours.json).slice(0, 160));
const proId = (await api(`/api/team/agenda/${me.userId}`)).json?.professional?.id;

// Días de prueba lejanos y únicos por corrida (el calendario del negocio es compartido).
const year = 2031 + Math.floor(Math.random() * 6);
const month = String(1 + Math.floor(Math.random() * 12)).padStart(2, "0");
const day = (n) => `${year}-${month}-${String(n).padStart(2, "0")}`;
const listAll = async () => (await api("/api/bookings")).json?.bookings ?? [];

console.log("== Cita con hora de fin propia ==");
// Un servicio de 45 min y una cita que dura 50 (inicio 10:00, fin 10:50) y otra de 20.
// Los servicios nacen de un artículo del Catálogo (de ahí sale la duración): ya no se crean sueltos.
const svcName = `Limpieza ${Math.random().toString(36).slice(2, 6)}`;
const art = await api("/api/catalog", { method: "POST", body: b({ name: svcName, kind: "servicio", attributes: { duracion: "45 min" } }) });
ok("artículo del Catálogo con duración de 45 min", art.res.status === 201, JSON.stringify(art.json));
const svc = await api("/api/calendar/services", { method: "POST", body: b({ name: svcName, catalogItemId: art.json?.item?.id }) });
ok("servicio de 45 min creado", svc.res.status === 201, JSON.stringify(svc.json));
const wa = await api("/api/settings/whatsapp", { method: "PUT", body: b({ wabaId: "WABA-AG", phoneNumberId: "PN-AG-1", token: "tok-ag" }) });
const S = Math.random().toString(36).slice(2, 6).toUpperCase();
await api("/api/dev/wa-mock/inbound", { method: "POST", body: b({ phoneNumberId: "PN-AG-1", from: `5215${Math.floor(Math.random() * 9e8) + 1e8}`, name: `AgendaTest${S}`, text: "hola", waMessageId: `wamid.ag.${S}` }) });
await new Promise((r) => setTimeout(r, 2000));
const contact = ((await api(`/api/contacts?q=AgendaTest${S}`)).json?.contacts ?? [])[0];
ok("contacto de prueba", !!contact);

const cita = await api("/api/bookings", {
  method: "POST",
  body: b({ kind: "session", contactId: contact.id, day: day(10), time: "10:00", professionalId: proId, serviceId: svc.json?.service?.id ?? null, durationMinutes: 50 }),
});
ok("cita 10:00–10:50 (duración propia sobre el servicio de 45) → 201", cita.res.status === 201, JSON.stringify(cita.json).slice(0, 200));
const created = (await listAll()).find((x) => x.id === cita.json?.booking?.id);
ok("la cita guarda 50 min, no los 45 del servicio", created?.durationMinutes === 50, JSON.stringify(created));
ok("conserva el nombre del servicio", /Limpieza/.test(created?.serviceName ?? ""), JSON.stringify(created?.serviceName));

const sin = await api("/api/bookings", {
  method: "POST",
  // Una sola cita activa por contacto: la segunda va a otro contacto (alta rápida por nombre).
  body: b({ kind: "session", newContact: { name: `AgendaTest2${S}` }, day: day(11), time: "10:00", professionalId: proId, serviceId: svc.json?.service?.id ?? null }),
});
const sinB = (await listAll()).find((x) => x.id === sin.json?.booking?.id);
ok("sin duración propia usa la del servicio (45)", sin.res.status === 201 && sinB?.durationMinutes === 45, JSON.stringify(sinB));

console.log("== Bloqueos de días completos ==");
const one = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(15), time: "00:00", allDay: true }) });
ok("un día completo → 201 con 1 creado", one.res.status === 201 && one.json?.blocks?.created === 1, JSON.stringify(one.json));
const range = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(16), time: "00:00", allDay: true, endDay: day(20), notes: "Vacaciones" }) });
ok("rango de 5 días → 5 creados", range.res.status === 201 && range.json?.blocks?.created === 5, JSON.stringify(range.json));
const blocks = (await listAll()).filter((x) => x.kind === "block" && x.dayKey >= day(15) && x.dayKey <= day(20));
ok("hay un bloqueo por día (6)", blocks.length === 6, `n=${blocks.length}`);
ok("cada uno ocupa el día entero (≥ 23 h) y empieza a las 00:00", blocks.every((x) => x.durationMinutes >= 1380 && x.time === "00:00"), JSON.stringify(blocks.slice(0, 2)));
const again = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(16), time: "00:00", allDay: true, endDay: day(18) }) });
ok("repetir un rango salta los días ya bloqueados (sin fallar)", again.res.status === 201 && again.json?.blocks?.created === 0 && again.json?.blocks?.skipped === 3, JSON.stringify(again.json));
const bad = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(20), time: "00:00", allDay: true, endDay: day(16) }) });
ok("rango al revés → error claro, no 500", bad.res.status >= 400 && bad.res.status < 500, `status=${bad.res.status}`);
const huge = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: `${year}-01-01`, time: "00:00", allDay: true, endDay: `${year + 3}-01-01` }) });
ok("más de un año → rechazado", huge.res.status >= 400 && huge.res.status < 500, `status=${huge.res.status}`);
const hours = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(22), time: "13:00", durationMinutes: 90 }) });
ok("bloqueo por horas (13:00, 90 min) sigue funcionando", hours.res.status === 201, JSON.stringify(hours.json));
const noDur = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: day(23), time: "13:00" }) });
ok("bloqueo por horas sin duración → 422", noDur.res.status === 422, `status=${noDur.res.status}`);

console.log("== Un día bloqueado ya no ofrece citas ==");
const onBlocked = await api("/api/bookings", {
  method: "POST",
  body: b({ kind: "session", newContact: { name: `AgendaTest3${S}` }, day: day(17), time: "11:00", professionalId: proId, durationMinutes: 30 }),
});
ok("agendar en un día bloqueado → rechazado", onBlocked.res.status >= 400, `status=${onBlocked.res.status} ${JSON.stringify(onBlocked.json).slice(0, 120)}`);

console.log(failures ? `\n${failures} FALLO(S)` : "\nTodo OK");
process.exit(failures ? 1 : 0);
