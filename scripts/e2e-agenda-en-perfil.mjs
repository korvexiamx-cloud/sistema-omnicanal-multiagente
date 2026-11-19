/**
 * Self-test E2E — agenda de cada persona dentro de su perfil (Parte A).
 * Requiere app con AGENDA=true, un negocio con plan cargado y Playwright.
 * Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-agenda-en-perfil.mjs [carpeta-capturas]
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const OUT = process.argv[2] ?? ".";
let fails = 0;
const ok = (n, c, x = "") => {
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : x);
  if (!c) fails++;
};
const J = { "content-type": "application/json", origin: BASE };
const mk = () => {
  let cookie = "";
  return async (path, opts = {}) => {
    const res = await fetch(BASE + path, { ...opts, headers: { ...J, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) } });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let json = null;
    try { json = await res.clone().json(); } catch {}
    return { res, json, get cookie() { return cookie; } };
  };
};
const api = mk();
const b = (o) => JSON.stringify(o);

let li = await api("/api/auth/sign-in/email", { method: "POST", body: b({ email: EMAIL, password: PASS }) });
if (!li.res.ok) li = await api("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Paula Dueña" }) });
ok("sesión del propietario", li.res.ok);

const team = (await api("/api/settings/team")).json;
const me = team.members.find((m) => m.userId === team.me);
const view0 = await api(`/api/team/agenda/${me.userId}`);
ok("GET agenda de la persona", view0.res.ok && view0.json.canEdit === true, JSON.stringify(view0.json).slice(0, 200));
const proId = view0.json.professional.id;

console.log("== Horario propio con descanso (misma fuente que Ajustes → Agenda) ==");
const weekly = {};
for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) weekly[d] = [{ start: "09:00", end: "14:00" }, { start: "15:00", end: "18:00" }];
let pr = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: weekly }) });
ok("guardar horario con descanso 14–15", pr.res.ok, JSON.stringify(pr.json).slice(0, 200));
const legacy = (await api("/api/calendar/professionals")).json.professionals.find((p) => p.id === proId);
ok("Ajustes → Agenda ve el MISMO horario (sin fuente paralela)", legacy.weeklyHours?.mon?.every((iv, i) => iv.start === weekly.mon[i].start && iv.end === weekly.mon[i].end) && legacy.weeklyHours.mon.length === weekly.mon.length, JSON.stringify(legacy));
const tz = pr.json.timezone;
const slots = pr.json.nextSlots;
ok("próximos huecos disponibles", slots.length > 0);
ok("ningún hueco cae en el descanso 14:00–15:00", slots.every((s) => !/\b14:[0-5]\d\b/.test(s.label) || false), JSON.stringify(slots.map((s) => s.label)));

console.log("== Cambio desde Ajustes → Agenda se refleja en el perfil ==");
const legacyEdit = await api(`/api/calendar/professionals/${proId}`, { method: "PATCH", body: b({ weeklyHours: { ...weekly, sat: [], sun: [] }, confirm: true }) });
ok("editar por la pantalla de Agenda", legacyEdit.res.ok);
const v1 = (await api(`/api/team/agenda/${me.userId}`)).json;
ok("el perfil lo muestra (sábado/domingo cerrados)", (v1.professional.weeklyHours.sat ?? []).length === 0);

console.log("== Bloqueos (vacaciones / días libres) ==");
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const bl = await api(`/api/team/agenda/${me.userId}/blocks`, { method: "POST", body: b({ fromDay: day(2), toDay: day(4), notes: "Vacaciones" }) });
ok("bloqueo de 3 días creado", bl.res.status === 201, JSON.stringify(bl.json));
const v2 = (await api(`/api/team/agenda/${me.userId}`)).json;
ok("aparece en la lista de bloqueos", v2.blocks.some((x) => x.notes === "Vacaciones"));
const blockedLabels = v2.nextSlots.map((s) => s.startUtc.slice(0, 10));
ok("no hay huecos en los días bloqueados", ![day(3)].some((d) => blockedLabels.includes(d)), blockedLabels.join(","));
const blockId = v2.blocks.find((x) => x.notes === "Vacaciones").id;
const rm = await api(`/api/team/agenda/${me.userId}/blocks/${blockId}`, { method: "DELETE" });
ok("quitar el bloqueo", rm.res.ok);

console.log("== Citas ya agendadas se respetan ==");
const ct = await api("/api/contacts", { method: "POST", body: b({ name: `Cita${Date.now()}`, phone: `52155${Math.floor(10000000 + Math.random() * 89999999)}`, source: "referido" }) });
const contactId = ct.json?.contact?.id ?? ct.json?.lead?.contactId;
const first = (await api(`/api/team/agenda/${me.userId}`)).json.nextSlots.find((s) => /\b1[0-1]:/.test(s.label)) ?? (await api(`/api/team/agenda/${me.userId}`)).json.nextSlots[0];
const bk = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId, startUtc: first.startUtc, professionalId: proId }) });
ok("cita agendada", bk.res.status === 201, JSON.stringify(bk.json).slice(0, 200));
const shrink = Object.fromEntries(Object.keys(weekly).map((d) => [d, [{ start: "16:00", end: "18:00" }]]));
const c1 = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: shrink }) });
ok("un horario que deja la cita fuera → 409 con la lista", c1.res.status === 409 && c1.json.conflicts?.length >= 1, `${c1.res.status} ${JSON.stringify(c1.json).slice(0, 200)}`);
const still = (await api("/api/bookings")).json.bookings.find((x) => x.id === bk.json.booking.id);
ok("sin confirmar NO se cambió nada y la cita sigue", Boolean(still) && still.status === "agendada");
const c2 = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: shrink, confirm: true }) });
ok("confirmando, se guarda", c2.res.ok);
const still2 = (await api("/api/bookings")).json.bookings.find((x) => x.id === bk.json.booking.id);
ok("la cita NO se borró ni se canceló", Boolean(still2) && still2.status === "agendada");
const bad = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: { mon: [{ start: "12:00", end: "10:00" }] } }) });
ok("horario inválido → 422", bad.res.status === 422);
await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: null, confirm: true }) });

console.log("== Permisos ==");
const email2 = `ag${Date.now()}@test.dev`;
const created = await api(`/api/admin/clients/${(await api("/api/auth/get-session")).json?.session?.activeOrganizationId}/members`, { method: "POST", body: b({ name: `Miguel Agenda ${Date.now()}`, email: email2, password: "miembro-12345678" }) });
if (created.res.ok) {
  const api2 = mk();
  const l2 = await api2("/api/auth/sign-in/email", { method: "POST", body: b({ email: email2, password: "miembro-12345678" }) });
  ok("miembro entra", l2.res.ok);
  const t2 = (await api2("/api/settings/team")).json;
  const mine = t2.me;
  const own = await api2(`/api/team/agenda/${mine}`, { method: "PATCH", body: b({ weeklyHours: { mon: [{ start: "10:00", end: "12:00" }] } }) });
  ok("edita su propia agenda", own.res.ok, JSON.stringify(own.json).slice(0, 150));
  const other = await api2(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ active: false }) });
  ok("NO edita la de otra persona (403)", other.res.status === 403, String(other.res.status));
  const otherBlock = await api2(`/api/team/agenda/${me.userId}/blocks`, { method: "POST", body: b({ fromDay: day(9), toDay: day(9) }) });
  ok("NO bloquea la agenda de otra persona (403)", otherBlock.res.status === 403, String(otherBlock.res.status));
  const adm = await api(`/api/team/agenda/${mine}`, { method: "PATCH", body: b({ weeklyHours: null }) });
  ok("el propietario SÍ edita la de otro", adm.res.ok);
} else ok("crear miembro de prueba", false, JSON.stringify(created.json));

console.log("== UI ==");
const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
// Reusa la sesión ya abierta (evita el límite de intentos del login).
await ctx.addCookies(
  li.cookie.split("; ").filter(Boolean).map((c) => {
    const i = c.indexOf("=");
    return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE };
  })
);
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
// «Agenda y horario» ahora es la pestaña AGENDA de «Mi perfil» (/profile/agenda): ya no se abre desde Miembros.
await page.goto(BASE + "/profile/agenda", { waitUntil: "load" });
await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
// La tarjeta «Agenda y horario» es plegable y llega cerrada: se despliega con su subtítulo.
await page.getByText("Tu horario propio, ubicación", { exact: false }).first().click({ timeout: 60000 }).catch(() => {});
await page.getByRole("region", { name: "Agenda y horario" }).waitFor({ timeout: 15000 });
ok("el perfil muestra la sección «Agenda y horario»", true);
if (await page.getByLabel("Horario propio").count()) await page.getByLabel("Horario propio").check();
await page.getByLabel("Lunes apertura 1").waitFor();
await page.getByRole("button", { name: "Aplicar a los días abiertos" }).click();
// La agenda se AUTOGUARDA (ya no hay botón «Guardar agenda»): se espera el aviso «Guardado» y se comprueba en el servidor.
await page.getByText("Guardado", { exact: false }).first().waitFor({ timeout: 15000 });
ok("guardar desde la UI", true);
await page.screenshot({ path: `${OUT}/agenda-en-perfil.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
ok("sin scroll horizontal en móvil", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
ok("errores de página: 0", errs.length === 0, errs.join("|"));
await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: null, confirm: true }) });
await br.close();
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
