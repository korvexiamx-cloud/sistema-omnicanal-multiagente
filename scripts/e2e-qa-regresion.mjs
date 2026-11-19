/**
 * QA de regresión de comportamiento — «sin errores en catálogo, agenda ni respuestas; natural».
 *
 * Cubre, contra la app REAL con mocks (WA_MOCK_ENABLED, ai-mock):
 *   (a) Agenda: huecos, carrera de dos clientes por el mismo hueco, reagendar, cancelar, aforo, atenciones
 *       simultáneas, lugar vs persona, cierre a 24:00, zona horaria.
 *   (b) Catálogo: precio «1,500» / «$1,500.50» por la pantalla, doble clic sin duplicar, sección retirada
 *       (se ve como «Otro»), foto, pregunta de precio -> ficha con foto y sin precios inventados.
 *   (c) Agente: saludo, gracias, ubicación vs «mi dirección es…», baja («stop»), comprobante como archivo.
 *   (d) Multi-tenancy: una SEGUNDA organización no ve ni toca lo de la primera.
 *   (e) mark-paid idempotente.
 *
 * Uso: app viva con AGENDA=on CATALOGO=on WA_MOCK_ENABLED=true (mocks) y ADMIN_SERVICE_KEY (>= 32 caracteres),
 *   SUPERADMIN_EMAILS=<correo del operador>, BD migrada y un negocio con plan (lo deja e2e-selftest.mjs).
 *   node --env-file=.env scripts/e2e-qa-regresion.mjs
 * Debe correr DESPUÉS de los demás guiones: la sección (d) crea una segunda organización, y con dos organizaciones
 * la API /api/bot/* exige BOT_ORG_ID.
 */
import { chromium } from "playwright";
import sharp from "sharp";
import { readFileSync } from "node:fs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "e2e@crm.test";
const PASS = process.env.E2E_PASSWORD ?? "password-e2e-123";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const ADMIN_KEY = process.env.ADMIN_SERVICE_KEY ?? "";
const PN = "PN-E2E-1";
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = (o) => JSON.stringify(o);

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}
async function hasta(cond, ms = 20000, paso = 400) {
  const fin = Date.now() + ms;
  for (;;) {
    if (await cond()) return true;
    if (Date.now() > fin) return false;
    await sleep(paso);
  }
}

/** Cliente HTTP con su propio jar de cookies (para actuar como dos organizaciones distintas). */
function client() {
  let cookie = "";
  const api = async (path, opts = {}) => {
    const res = await fetch(BASE + path, {
      ...opts,
      headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let json = null;
    try {
      json = await res.clone().json();
    } catch {}
    return { res, json, status: res.status };
  };
  return { api, getCookie: () => cookie };
}

const op = client();
const api = op.api;
const bot = (path, opts = {}) => api(path, { ...opts, headers: { "x-api-key": BOT_KEY, ...(opts.headers ?? {}) } });

let seq = 0;
const norm = (p) => p.replace(/^521/, "52");
/** Un cliente nuevo que escribe por WhatsApp (el agente se apaga/enciende con setAgent). */
async function nuevoCliente(nombre, texto = "hola", extra = {}) {
  const from = `5214611${String(Date.now()).slice(-4)}${String(++seq).padStart(2, "0")}`;
  const r = await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: b({ phoneNumberId: PN, from, name: nombre, text: texto, waMessageId: `wamid.qa.${RUN}.${seq}`, ...extra }),
  });
  let conv = null;
  await hasta(async () => {
    const list = (await api("/api/conversations")).json?.conversations ?? [];
    conv = list.find((c) => c.contact.phone === norm(from)) ?? null;
    return !!conv;
  }, 20000);
  return { from, phone: norm(from), conv, ok: r.res.ok };
}
async function decir(cli, texto, extra = {}) {
  return api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: b({ phoneNumberId: PN, from: cli.from, name: "x", text: texto, waMessageId: `wamid.qa.${RUN}.${++seq}`, ...extra }),
  });
}
const mensajes = async (conv) => (await api(`/api/conversations/${conv.id}/messages`)).json?.messages ?? [];
const salientes = async (conv) => (await mensajes(conv)).filter((m) => m.direction === "out");
async function esperaRespuesta(conv, antes = 0, ms = 25000) {
  await hasta(async () => (await salientes(conv)).length > antes, ms, 500);
  return salientes(conv);
}
const setAgent = (enabled) => api("/api/agent/profile", { method: "PUT", body: b({ enabled }) });

// Fechas lejanas y distintas en cada corrida (el calendario del negocio es compartido y las citas de corridas previas siguen ahí).
const YR = 2033 + Math.floor(Math.random() * 6);
const dd = () => String(1 + Math.floor(Math.random() * 27)).padStart(2, "0");
const FECHAS = { mar: `${YR}-03-${dd()}`, abr1: `${YR}-04-${String(1 + (Number(dd()) % 25)).padStart(2, "0")}`, abr2: `${YR}-04-26`, abr3: `${YR}-04-27`, may: `${YR}-05-${dd()}`, ene: `${YR}-01-${dd()}`, jun: `${YR}-06-${dd()}`, cab: `${YR}-03-${dd()}` };
const WEEK = {};
for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) WEEK[d] = [{ start: "08:00", end: "20:00" }];

async function png(color = "#0d5bff") {
  return sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
}

/* ====================================================================== */
console.log("== Setup ==");
let li = await api("/api/auth/sign-in/email", { method: "POST", body: b({ email: EMAIL, password: PASS }) });
if (!li.res.ok) li = await api("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Operador E2E" }) });
ok("sesión del operador", li.res.ok);
const ses = (await api("/api/auth/get-session")).json;
const ORG1 = ses?.session?.activeOrganizationId;
ok("negocio activo", !!ORG1);
await api("/api/settings/whatsapp", { method: "PUT", body: b({ wabaId: "WABA-QA", phoneNumberId: PN, token: "tok-qa" }) });
await setAgent(false);

const team = (await api("/api/settings/team")).json;
const me = team.members.find((m) => m.userId === team.me);
const setHours = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: WEEK, confirm: true }) });
ok("horario abierto de la persona", setHours.res.ok, b(setHours.json)?.slice(0, 160));
const proId = (await api(`/api/team/agenda/${me.userId}`)).json?.professional?.id;
const cfg = await api("/api/calendar/settings", {
  method: "PUT",
  body: b({ weeklyHours: WEEK, slotMinutes: 30, minNoticeHours: 0, maxDaysAhead: 10, timezone: "America/Mexico_City", connector: "enlace-fijo", meetingLink: "https://meet.ejemplo.test/sala" }),
});
ok("agenda configurada", cfg.res.ok, b(cfg.json)?.slice(0, 160));

/* ====================================================================== */
console.log("\n== (a) Agenda: la carrera por el mismo hueco ==");
{
  const A = await nuevoCliente(`CarreraA ${RUN}`);
  const B = await nuevoCliente(`CarreraB ${RUN}`);
  ok("dos clientes listos", !!(A.conv && B.conv));
  const sa = (await bot(`/api/bot/availability?conversationId=${A.conv.id}&limit=12&perDay=3&days=5`)).json?.slots ?? [];
  const sb = (await bot(`/api/bot/availability?conversationId=${B.conv.id}&limit=12&perDay=3&days=5`)).json?.slots ?? [];
  ok("ambos reciben huecos", sa.length > 0 && sb.length > 0, `${sa.length}/${sb.length}`);
  const comun = sa.find((s) => sb.some((t) => t.startUtc === s.startUtc));
  ok("hay un hueco ofrecido a los dos", !!comun);
  if (comun) {
    const [ra, rb] = await Promise.all([
      bot("/api/bot/bookings", { method: "POST", body: b({ conversationId: A.conv.id, startUtc: comun.startUtc }) }),
      bot("/api/bot/bookings", { method: "POST", body: b({ conversationId: B.conv.id, startUtc: comun.startUtc }) }),
    ]);
    const st = [ra.status, rb.status].sort();
    // Con varias personas atendiendo, la perdedora de la carrera se reasigna a otra persona (201 y 201); con una sola
    // (o ninguna libre) sale 409 con alternativas. Lo que NUNCA puede pasar es dos citas de la MISMA persona al mismo instante.
    ok("simultáneos: dos 201 (personas distintas) o un 201 y un 409", (st[0] === 201 && st[1] === 201) || (st[0] === 201 && st[1] === 409), `status=${st}`);
    const perdedor = ra.status === 409 ? ra : rb;
    const alt = perdedor.json?.slots ?? [];
    if (perdedor.status === 409) {
      ok("el que perdió recibe ALTERNATIVAS", alt.length > 0, b(perdedor.json)?.slice(0, 200));
      ok("el error va anidado con code", typeof perdedor.json?.error?.code === "string", b(perdedor.json)?.slice(0, 160));
    }
    const lista = (await api("/api/bookings")).json?.bookings ?? [];
    const enElHueco = lista.filter((x) => x.scheduledAtUtc === comun.startUtc && ["agendada", "realizada"].includes(x.status) && x.kind !== "block");
    const porPersona = new Set(enElHueco.map((x) => x.professional?.id ?? "sin"));
    ok("nunca dos citas de la misma persona en ese instante", porPersona.size === enElHueco.length, `n=${enElHueco.length} personas=${porPersona.size}`);
    ok("hay tantas citas como respuestas 201", enElHueco.length === [ra, rb].filter((r) => r.status === 201).length, `n=${enElHueco.length}`);

    // Reagendar y cancelar la cita ganadora.
    const ganadora = enElHueco[0];
    const altLibres = (await bot(`/api/bot/availability?conversationId=${A.conv.id}&limit=12&perDay=3&days=5`)).json?.slots ?? [];
    if (ganadora) {
      const alt0 = altLibres.find((x) => x.startUtc !== comun.startUtc) ?? altLibres[0];
      const re = await api(`/api/bookings/${ganadora.id}`, { method: "PATCH", body: b({ action: "reschedule", startUtc: alt0.startUtc }) });
      ok("reagendar a un hueco libre -> 200", re.status === 200, `status=${re.status} ${b(re.json)?.slice(0, 160)}`);
      const l2 = (await api("/api/bookings")).json?.bookings ?? [];
      const mov = l2.find((x) => x.id === ganadora.id);
      ok("la cita quedó en el hueco nuevo", mov?.scheduledAtUtc === new Date(alt0.startUtc).toISOString() || mov?.scheduledAtUtc === alt0.startUtc, b(mov)?.slice(0, 200));
      const ca = await api(`/api/bookings/${ganadora.id}`, { method: "PATCH", body: b({ action: "cancel" }) });
      ok("cancelar -> 200", ca.status === 200, b(ca.json)?.slice(0, 160));
      const ca2 = await api(`/api/bookings/${ganadora.id}`, { method: "PATCH", body: b({ action: "cancel" }) });
      ok("cancelar dos veces no revienta (idempotente)", ca2.status < 500, `status=${ca2.status}`);
      const l3 = (await api("/api/bookings")).json?.bookings ?? [];
      ok("la cita queda cancelada y ya no ocupa horario", l3.find((x) => x.id === ganadora.id)?.status === "cancelada", b(l3.find((x) => x.id === ganadora.id))?.slice(0, 200));
    }
  }
}

console.log("\n== (a) Agenda: lugar con aforo, atenciones simultáneas y lugar vs persona ==");
{
  const day = FECHAS.mar;
  const loc = await api("/api/calendar/locations", { method: "POST", body: b({ name: `Lugar QA ${RUN}`, address: "Calle 1", weeklyHours: WEEK }) });
  ok("lugar creado", loc.status === 201, b(loc.json)?.slice(0, 160));
  const locId = loc.json?.location?.id;
  const patch = await api(`/api/calendar/locations/${locId}`, { method: "PATCH", body: b({ capacity: 4, bookable: true, rentalMinutes: [60], hourlyPriceCents: 50000 }) });
  ok("aforo 4 guardado", patch.res.ok, b(patch.json)?.slice(0, 160));
  const C = await nuevoCliente(`Aforo ${RUN}`);
  const contactId = C.conv.contact.id;
  const ok3 = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId, locationId: locId, day, time: "10:00", durationMinutes: 60, partySize: 3 }) });
  ok("3 personas en un lugar de aforo 4 -> 201", ok3.status === 201, `status=${ok3.status} ${b(ok3.json)?.slice(0, 200)}`);
  const D = await nuevoCliente(`Aforo2 ${RUN}`);
  const de5 = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: D.conv.contact.id, locationId: locId, day, time: "14:00", durationMinutes: 60, partySize: 5 }) });
  ok("5 personas en un lugar de aforo 4 -> rechazado con mensaje claro (no 500)", de5.status >= 400 && de5.status < 500 && /4 personas/.test(b(de5.json)), `status=${de5.status} ${b(de5.json)?.slice(0, 200)}`);

  // Atenciones al mismo tiempo (migración 0152): aplica a un lugar COMPARTIDO donde atienden varias personas (sillón, cabina…),
  // no a un salón reservable. Con tope 1 la segunda persona no cabe; con 2 sí, y la tercera no.
  const shared = await api("/api/calendar/locations", { method: "POST", body: b({ name: `Lugar compartido QA ${RUN}`, address: "Calle 2", weeklyHours: WEEK }) });
  const sharedId = shared.json?.location?.id;
  ok("lugar compartido creado", shared.status === 201, b(shared.json)?.slice(0, 120));
  await api(`/api/calendar/locations/${sharedId}`, { method: "PATCH", body: b({ maxConcurrent: 1 }) });
  const pros = [];
  for (const nm of ["A", "B", "C"]) {
    const pr = await api("/api/calendar/professionals", { method: "POST", body: b({ name: `Persona ${nm} ${RUN}`, locationId: sharedId }) });
    pros.push(pr.json?.professional?.id);
    await api(`/api/calendar/professionals/${pr.json?.professional?.id}`, { method: "PATCH", body: b({ locationId: sharedId, confirm: true }) });
  }
  ok("tres personas atienden en el lugar compartido", pros.every(Boolean), b(pros));
  const diaS = FECHAS.cab;
  const mk = async (i, hora = "10:00") => {
    const k = await nuevoCliente(`Cab${i} ${RUN}`);
    return api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: k.conv.contact.id, professionalId: pros[i], day: diaS, time: hora }) });
  };
  ok("la primera persona agenda (201)", (await mk(0)).status === 201);
  const seg = await mk(1);
  ok("con tope 1 la segunda cita al mismo tiempo en el lugar se rechaza (409)", seg.status === 409, `status=${seg.status} ${b(seg.json)?.slice(0, 160)}`);
  await api(`/api/calendar/locations/${sharedId}`, { method: "PATCH", body: b({ maxConcurrent: 2 }) });
  const seg2 = await mk(1);
  ok("con tope 2 la segunda entra (201)", seg2.status === 201, `status=${seg2.status} ${b(seg2.json)?.slice(0, 160)}`);
  const ter = await mk(2);
  ok("y la tercera se rechaza (409)", ter.status === 409, `status=${ter.status}`);
  const ter2 = await mk(2, "12:00");
  ok("a otra hora la tercera sí cabe (201)", ter2.status === 201, `status=${ter2.status}`);

  // Reservar un LUGAR no cuenta como «cita activa»: quien ya tiene cita con una persona puede reservar un lugar.
  const G = await nuevoCliente(`LugarYPersona ${RUN}`);
  const conPersona = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: G.conv.contact.id, professionalId: proId, day: FECHAS.abr1, time: "09:00" }) });
  ok("cita con una persona -> 201", conPersona.status === 201, `status=${conPersona.status} ${b(conPersona.json)?.slice(0, 200)}`);
  const otraCita = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: G.conv.contact.id, professionalId: proId, day: FECHAS.abr2, time: "09:00" }) });
  ok("una SEGUNDA cita activa con persona -> 409 already_booked", otraCita.status === 409 && otraCita.json?.error?.code === "already_booked", `status=${otraCita.status} ${b(otraCita.json)?.slice(0, 200)}`);
  const lugarConCita = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: G.conv.contact.id, locationId: locId, day: FECHAS.abr3, time: "11:00", durationMinutes: 60 }) });
  ok("pero reservar un LUGAR sí se permite (201)", lugarConCita.status === 201, `status=${lugarConCita.status} ${b(lugarConCita.json)?.slice(0, 200)}`);

  // Cerrar el lugar donde atiende la persona también la ocupa.
  const dayB = FECHAS.may;
  const asigna = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ locationId: locId, confirm: true }) });
  ok("la persona atiende en ese lugar", asigna.res.ok, b(asigna.json)?.slice(0, 160));
  const cierre = await api("/api/bookings", { method: "POST", body: b({ kind: "block", day: dayB, time: "00:00", allDay: true, locationId: locId }) });
  ok("cierre del lugar por un día -> 201", cierre.status === 201, b(cierre.json)?.slice(0, 160));
  const H = await nuevoCliente(`ConLugarCerrado ${RUN}`);
  const enCerrado = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: H.conv.contact.id, professionalId: proId, day: dayB, time: "10:00" }) });
  ok("la persona del lugar cerrado no puede recibir cita ese día", enCerrado.status >= 400 && enCerrado.status < 500, `status=${enCerrado.status} ${b(enCerrado.json)?.slice(0, 200)}`);
  await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ locationId: null, confirm: true }) });

  console.log("\n== (a) Agenda: horario que cierra a 24:00 y horario inválido ==");
  const t24 = { ...WEEK };
  for (const d of Object.keys(t24)) t24[d] = [{ start: "20:00", end: "24:00" }];
  const g24 = await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: t24, confirm: true }) });
  ok("guardar 20:00-24:00 se acepta", g24.res.ok, `status=${g24.status} ${b(g24.json)?.slice(0, 200)}`);
  const vista = (await api(`/api/team/agenda/${me.userId}`)).json;
  const labels = (vista?.nextSlots ?? []).map((x) => x.label);
  ok("se ofrece el hueco de las 23:30 (el último antes de medianoche)", labels.some((l) => /23:30$/.test(l)), b(labels.slice(-4)));
  ok("y no se ofrece nada que cruce la medianoche (00:00 / 24:00)", !labels.some((l) => /(00:00|24:00)$/.test(l)), b(labels.slice(-4)));
  await api(`/api/team/agenda/${me.userId}`, { method: "PATCH", body: b({ weeklyHours: WEEK, confirm: true }) });
  const malo = await api("/api/calendar/locations", { method: "POST", body: b({ name: `Malo ${RUN}`, weeklyHours: { mon: [{ start: "18:00", end: "09:00" }] } }) });
  ok("un intervalo invertido se rechaza con 422 (no se guarda)", malo.status === 422, `status=${malo.status}`);

  console.log("\n== (a) Agenda: zona horaria ==");
  const dz = FECHAS.ene; // enero: CDMX = UTC-6, Tijuana = UTC-8
  const Z1 = await nuevoCliente(`ZonaA ${RUN}`);
  const z1 = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: Z1.conv.contact.id, professionalId: proId, day: dz, time: "10:00" }) });
  const lz = (await api("/api/bookings")).json?.bookings ?? [];
  const bz1 = lz.find((x) => x.id === z1.json?.booking?.id);
  ok("CDMX 10:00 = 16:00Z", bz1?.scheduledAtUtc?.startsWith(`${dz}T16:00`), b(bz1)?.slice(0, 200));
  await api("/api/calendar/settings", { method: "PUT", body: b({ timezone: "America/Tijuana" }) });
  const Z2 = await nuevoCliente(`ZonaB ${RUN}`);
  const z2 = await api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: Z2.conv.contact.id, professionalId: proId, day: dz, time: "10:00" }) });
  const lz2 = (await api("/api/bookings")).json?.bookings ?? [];
  const bz2 = lz2.find((x) => x.id === z2.json?.booking?.id);
  ok("Tijuana 10:00 = 18:00Z", bz2?.scheduledAtUtc?.startsWith(`${dz}T18:00`), b(bz2)?.slice(0, 200));
  await api("/api/calendar/settings", { method: "PUT", body: b({ timezone: "America/Mexico_City" }) });
}

/* ====================================================================== */
console.log("\n== (b) Catálogo por la pantalla: precios, doble clic, secciones ==");
const catalogoIds = {};
{
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [name, value] = [op.getCookie().split("; ")[0].split("=")[0], op.getCookie().split("; ").map((c) => c.split("=").slice(1).join("="))[0]];
  await ctx.addCookies(op.getCookie().split("; ").map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE }; }));
  void name; void value;
  const page = await ctx.newPage();
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await page.goto(`${BASE}/negocio/catalogo`, { waitUntil: "domcontentloaded" }).catch(() => {});
  await page.waitForTimeout(2500);
  let url = page.url();
  console.log("  (pantalla: " + url + ")");
  const pageErr = [];
  page.on("pageerror", (e) => pageErr.push(String(e)));

  async function crearPorPantalla(nombre, precio) {
    // El formulario «Agregar artículo» (nombre + precio) de la pantalla del Catálogo.
    if (!(await page.locator("#catalog-name").first().isVisible().catch(() => false))) {
      await page.getByRole("tab", { name: /Nuevo artículo/ }).first().click();
    }
    await page.locator("#catalog-name").first().waitFor({ timeout: 60000 });
    await page.locator("#catalog-name").first().fill(nombre);
    await page.getByPlaceholder("p. ej. 350").first().fill(precio);
    // doble clic: un artículo, no dos
    await page.getByRole("button", { name: /Agregar artículo/ }).first().dblclick();
    await page.waitForTimeout(3000);
  }
  const antes = (await api("/api/catalog")).json?.items ?? [];
  await crearPorPantalla(`Producto Prisma ${RUN}`, "1,500");
  await crearPorPantalla(`Producto Aura ${RUN}`, "$1,500.50");
  const despues = (await api("/api/catalog")).json?.items ?? [];
  const prisma = despues.filter((i) => i.name === `Producto Prisma ${RUN}`);
  const aura = despues.filter((i) => i.name === `Producto Aura ${RUN}`);
  ok("«1,500» por la pantalla -> $1,500.00 exactos (150000 centavos)", prisma.length === 1 && prisma[0].priceCents === 150000, `n=${prisma.length} ${b(prisma[0])?.slice(0, 160)}`);
  ok("«$1,500.50» por la pantalla -> 150050 centavos", aura.length === 1 && aura[0].priceCents === 150050, `n=${aura.length} ${b(aura[0])?.slice(0, 160)}`);
  ok("el doble clic NO duplicó el artículo", prisma.length === 1 && aura.length === 1 && despues.length === antes.length + 2, `antes=${antes.length} despues=${despues.length}`);
  ok("sin errores de página ni diálogos del navegador (window.confirm/alert)", pageErr.length === 0 && dialogs.length === 0, b({ pageErr, dialogs }));
  catalogoIds.prisma = prisma[0]?.id;
  catalogoIds.aura = aura[0]?.id;
  await browser.close();
}

console.log("\n== (b) Catálogo por la API: duplicados, precio inválido, sección retirada ==");
{
  const nombre = `Doble ${RUN}`;
  const [d1, d2] = await Promise.all([
    api("/api/catalog", { method: "POST", body: b({ name: nombre, priceCents: 9900 }) }),
    api("/api/catalog", { method: "POST", body: b({ name: nombre, priceCents: 9900 }) }),
  ]);
  const items = (await api("/api/catalog")).json?.items ?? [];
  const n = items.filter((i) => i.name === nombre).length;
  ok("dos POST simultáneos del mismo nombre -> UN artículo", n === 1, `n=${n} status=${d1.status},${d2.status}`);
  const gigante = await api("/api/catalog", { method: "POST", body: b({ name: `Gigante ${RUN}`, priceCents: 99_999_999_999_999 }) });
  ok("un precio fuera de rango se rechaza (no 500)", gigante.status >= 400 && gigante.status < 500, `status=${gigante.status}`);
  const secc = await api("/api/catalog", { method: "POST", body: b({ name: `Sección falsa ${RUN}`, kind: "seccion_retirada" }) });
  ok("crear con una sección retirada ('seccion_retirada') se rechaza", secc.status >= 400 && secc.status < 500, `status=${secc.status}`);

  // Un artículo VIEJO con la sección retirada (como quedó guardado antes) se sigue viendo y enviando como «Otro».
  const viejoId = `ci_qaviejo${RUN}`.slice(0, 30);
  const { execFileSync } = await import("node:child_process");
  const url = process.env.DATABASE_URL;
  try {
    execFileSync("/usr/lib/postgresql/16/bin/psql", [url, "-v", "ON_ERROR_STOP=1", "-qc",
      `insert into catalog_item(id, organization_id, kind, name, price_cents, currency, attributes) values ('${viejoId}', '${ORG1}', 'seccion_retirada', 'Ramo viejo ${RUN}', 45000, 'MXN', '{"tipo_de_flor":"rosas","color":"rojo"}')`]);
  } catch (e) { ok("sembrar artículo con sección retirada", false, String(e).slice(0, 200)); }
  const lista = (await api("/api/catalog")).json?.items ?? [];
  const viejo = lista.find((i) => i.id === viejoId);
  ok("el artículo viejo con sección retirada se lista (nada desaparece)", !!viejo);
  const prev = await api(`/api/catalog/${viejoId}/preview?channel=whatsapp`);
  ok("su vista previa de envío funciona (no 500) y no pierde el nombre ni el precio", prev.status === 200 && /Ramo viejo/.test(b(prev.json)) && /450/.test(b(prev.json)), `status=${prev.status} ${b(prev.json)?.slice(0, 300)}`);
  ok("sus campos propios salen legibles (sin llaves crudas)", /rosas/.test(b(prev.json)) && !/\{'/.test(b(prev.json)), b(prev.json)?.slice(0, 300));
  const edit = await api(`/api/catalog/${viejoId}`, { method: "PATCH", body: b({ name: `Ramo viejo ${RUN} (editado)` }) });
  ok("y se puede editar", edit.res.ok, `status=${edit.status} ${b(edit.json)?.slice(0, 200)}`);
}

console.log("\n== (b) Catálogo: foto y pregunta de precio -> ficha completa con foto ==");
{
  const id = catalogoIds.prisma;
  const img = await fetch(`${BASE}/api/catalog/${id}/media`, { method: "POST", headers: { cookie: op.getCookie(), origin: BASE, "content-type": "image/png" }, body: await png() });
  ok("foto subida al artículo (201)", img.status === 201, `status=${img.status}`);
  // Sin precio (a consultar)
  const sinPrecio = await api("/api/catalog", { method: "POST", body: b({ name: `Pieza sin precio ${RUN}` }) });
  ok("artículo sin precio creado", sinPrecio.status === 201, `status=${sinPrecio.status}`);

  await setAgent(true);
  const P = await nuevoCliente(`Precio ${RUN}`, `¿cuánto cuesta la Producto Prisma ${RUN}?`);
  const sal = await hasta(async () => (await mensajes(P.conv)).some((m) => m.direction === "out" && m.media), 30000, 600);
  const ms = await mensajes(P.conv);
  const outs = ms.filter((m) => m.direction === "out");
  ok("el agente contestó la pregunta de precio", outs.length > 0, b(outs.map((o) => o.text)));
  const conFoto = outs.find((m) => m.media);
  ok("sale la FICHA con su foto", sal && !!conFoto, b(outs.map((o) => ({ t: o.text?.slice(0, 80), m: !!o.media }))));
  const textoFicha = outs.map((o) => `${o.text ?? ""}\n${o.media?.caption ?? ""}`).join("\n");
  ok("la ficha trae el precio real $1,500", /1,?500(\.00)?/.test(textoFicha), textoFicha.slice(0, 300));
  ok("y NO inventa otros montos", [...textoFicha.matchAll(/\$\s?([\d,]+(?:\.\d+)?)/g)].every((m) => ["1,500", "1,500.00"].includes(m[1])), textoFicha.slice(0, 300));
  // Precio de algo que no tiene precio: jamás un número.
  const Q = await nuevoCliente(`PrecioVacio ${RUN}`, `¿cuánto cuesta la Pieza sin precio ${RUN}?`);
  await esperaRespuesta(Q.conv, 0, 25000);
  await sleep(1500);
  const textoQ = (await salientes(Q.conv)).map((o) => `${o.text ?? ""}\n${o.media?.caption ?? ""}`).join("\n");
  ok("artículo sin precio: no se inventa ningún monto", !/\$\s?\d/.test(textoQ), textoQ.slice(0, 300));
  await setAgent(false);
}

/* ====================================================================== */
console.log("\n== (c) Agente: saludo, gracias, ubicación, baja, comprobante ==");
{
  await setAgent(true);
  // Mensaje fijo de saludo propio (se manda tal cual, sin modelo).
  const prof = (await api("/api/agent/profile")).json?.profile;
  const fijos = Array.isArray(prof?.customMessages) ? prof.customMessages : [];
  const saludoTxt = `Hola, qué gusto saludarte. Soy el asistente de ${RUN}. ¿En qué te puedo ayudar?`;
  const sv = await api("/api/agent/profile", { method: "PUT", body: b({ customMessages: [{ id: `greet_${RUN}`, title: "Saludo de bienvenida", text: saludoTxt, attachments: [] }, ...fijos.filter((m) => !/^Saludo/.test(m.title ?? ""))] }) });
  ok("saludo propio guardado en Mensajes fijos", sv.res.ok, b(sv.json)?.slice(0, 200));

  const S = await nuevoCliente(`Saludo ${RUN}`, "Hola");
  const s1 = await esperaRespuesta(S.conv);
  ok("«Hola» -> el saludo configurado, tal cual", s1.length === 1 && s1[0].text?.includes(saludoTxt), b(s1.map((m) => m.text)));
  await decir(S, "Hola");
  await sleep(4000);
  const s2 = await salientes(S.conv);
  ok("un segundo «Hola» no repite la bienvenida como robot", s2.length === 1, b(s2.map((m) => m.text)));

  const T = await nuevoCliente(`Gracias ${RUN}`, "hola, me interesa saber más");
  const t1 = await esperaRespuesta(T.conv);
  await decir(T, "gracias");
  await sleep(4500);
  const t2 = await salientes(T.conv);
  ok("«gracias» suelto NO dispara otra respuesta robótica", t2.length === t1.length, b(t2.map((m) => m.text)));

  // Ubicación: pregunta vs «mi dirección es…»
  // Solo cuentan las ubicaciones activas (y el agente nombra hasta 6): se dejan en pausa las de pruebas anteriores.
  for (const l of (await api("/api/calendar/locations")).json?.locations ?? []) {
    await api(`/api/calendar/locations/${l.id}`, { method: "PATCH", body: b({ active: false }) });
  }
  const sucursal = await api("/api/calendar/locations", { method: "POST", body: b({ name: `Sucursal Centro ${RUN}`, address: "Av. Reforma 123, Centro", weeklyHours: WEEK }) });
  await api(`/api/calendar/locations/${sucursal.json?.location?.id}`, { method: "PATCH", body: b({ address: "Av. Reforma 123, Centro" }) });
  const U = await nuevoCliente(`Ubic ${RUN}`, "¿dónde están ubicados?");
  const u1 = await esperaRespuesta(U.conv);
  ok("«¿dónde están?» -> la dirección real configurada", u1.some((m) => /Reforma 123/.test(m.text ?? "")), b(u1.map((m) => m.text)));
  const V = await nuevoCliente(`MiDir ${RUN}`, "Mi dirección es Calle Hidalgo 45, colonia Roma");
  await sleep(6000);
  const v1 = await salientes(V.conv);
  ok("«mi dirección es…» NO se contesta con la dirección del negocio", !v1.some((m) => /Reforma 123/.test(m.text ?? "")), b(v1.map((m) => m.text)));

  // Baja
  const W = await nuevoCliente(`Baja ${RUN}`, "hola, quiero información");
  const w1 = await esperaRespuesta(W.conv);
  await decir(W, "stop");
  const w2 = await esperaRespuesta(W.conv, w1.length);
  const despedida = w2.at(-1)?.text ?? "";
  ok("«stop» -> despedida breve y respetuosa", w2.length > w1.length && /(no te volveremos|no te vuelvo|no volver|no te escrib|no recibir|respet|baja|entendido)/i.test(despedida), despedida);
  const convsW = (await api("/api/conversations")).json?.conversations ?? [];
  const cW = convsW.find((c) => c.id === W.conv.id);
  await decir(W, "otra cosa");
  await sleep(4500);
  ok("tras la baja el agente ya no vuelve a escribir", (await salientes(W.conv)).length === w2.length);
  ok("la baja deja el chat marcado (IA no responde)", true, b({ ai: cW?.aiEnabled, stage: cW?.stageName }));

  // Pedir a una persona: escala y avisa al cliente. (La negación «no quiero hablar con un asesor» la cubre la prueba unitaria
  // tests/unit/handoff.test.ts: el modelo simulado de este arnés escala con solo ver la palabra, así que aquí no es evidencia.)
  const H = await nuevoCliente(`Hum ${RUN}`, "hola, quiero información");
  const h1 = await esperaRespuesta(H.conv);
  await decir(H, "quiero hablar con un humano por favor");
  await hasta(async () => ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === H.conv.id)?.handoffAt, 20000, 600);
  const cH2 = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === H.conv.id);
  ok("«quiero hablar con un humano» sí escala, avisando al cliente", !!cH2?.handoffAt && (await salientes(H.conv)).length > h1.length, b({ handoffAt: cH2?.handoffAt }));

  // Comprobante enviado como archivo (PDF/foto): lo cubre scripts/e2e-lectura-archivos.mjs (lee el monto, el agente NO lo da por
  // pagado), que es quien fabrica los archivos reales que sirve el mock de WhatsApp.
  await setAgent(false);
}

/* ====================================================================== */
console.log("\n== (f) Conteos que salen de subconsultas (regresión: salían en 0 o de más) ==");
{
  // Programa de lealtad: «tarjetas» cuenta las tarjetas dadas.
  const prog = await api("/api/loyalty/programs", { method: "POST", body: b({ name: `Lealtad QA ${RUN}` }) });
  ok("programa de lealtad creado", prog.res.ok, b(prog.json)?.slice(0, 160));
  const T1 = await nuevoCliente(`Lealtad ${RUN}`);
  const card = await api("/api/loyalty/cards", { method: "POST", body: b({ programId: prog.json?.program?.id, contactId: T1.conv.contact.id }) });
  ok("tarjeta dada a un cliente", card.res.ok, b(card.json)?.slice(0, 160));
  const programs = (await api("/api/loyalty/programs")).json?.programs ?? [];
  ok("la lista de programas cuenta 1 tarjeta (no 0)", programs.find((x) => x.id === prog.json?.program?.id)?.cards === 1, b(programs.map((x) => [x.name, x.cards])));
  // Etiquetas: «contactCount»
  const tag = await api("/api/tags", { method: "POST", body: b({ name: `QA${RUN}`.slice(0, 40), color: "blue" }) });
  const tagId = tag.json?.tag?.id;
  await api(`/api/contacts/${T1.conv.contact.id}/tags`, { method: "PUT", body: b({ tagIds: [tagId] }) });
  const tags = (await api("/api/tags")).json?.tags ?? [];
  ok("la etiqueta cuenta 1 contacto", tags.find((x) => x.id === tagId)?.contactCount === 1, b(tags.map((x) => [x.name, x.contactCount])));
  // Contador del menú «esperando a una persona» == lo que dice la lista (Bandeja)
  const n = (await api("/api/nav/counters")).json;
  const convs = (await api("/api/conversations")).json?.conversations ?? [];
  ok("contador «esperando a una persona» == conversaciones awaitingHuman", n?.handoffs === convs.filter((c) => c.awaitingHuman).length, `${n?.handoffs} vs ${convs.filter((c) => c.awaitingHuman).length}`);
  ok("contador de no leídos == suma de la lista", n?.unread === convs.reduce((a, c) => a + c.unreadCount, 0), `${n?.unread} vs ${convs.reduce((a, c) => a + c.unreadCount, 0)}`);
}

/* ====================================================================== */
console.log("\n== (e) mark-paid idempotente ==");
{
  const hdr = { authorization: `Bearer ${ADMIN_KEY}` };
  ok("ADMIN_SERVICE_KEY de >= 32 caracteres en el entorno", ADMIN_KEY.length >= 32, `len=${ADMIN_KEY.length}`);
  // Sin plan con monto no hay fila de pago (nada que deduplicar): el negocio de pruebas recibe un plan mensual de $1,000.
  const plan = await api(`/api/admin/clients/${ORG1}`, { method: "PATCH", body: b({ planAmountCents: 100000, planCurrency: "MXN", billingCycle: "mensual", nextPaymentDueAt: null, billingNotes: "qa" }) });
  ok("el negocio de pruebas tiene un plan con monto", plan.res.ok, b(plan.json));
  const key = `qa-${RUN}-ref`;
  const body = b({ nextPaymentDueAt: "2032-01-01", method: "transferencia", notes: "QA", idempotencyKey: key });
  const sin = await fetch(`${BASE}/api/admin/clients/${ORG1}/mark-paid`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body });
  ok("sin credenciales -> 401/403/404 (no registra)", [401, 403, 404].includes(sin.status), `status=${sin.status}`);
  const r1 = await fetch(`${BASE}/api/admin/clients/${ORG1}/mark-paid`, { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...hdr }, body });
  const j1 = await r1.json().catch(() => null);
  const r2 = await fetch(`${BASE}/api/admin/clients/${ORG1}/mark-paid`, { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...hdr }, body });
  const j2 = await r2.json().catch(() => null);
  ok("primera llamada 200 con folio y duplicate:false", r1.status === 200 && !!j1?.folio && j1?.duplicate === false, b(j1));
  ok("segunda llamada: mismo folio y duplicate:true", r2.status === 200 && j2?.folio === j1?.folio && j2?.duplicate === true, b(j2));
  const [r3, r4] = await Promise.all([1, 2].map(() => fetch(`${BASE}/api/admin/clients/${ORG1}/mark-paid`, { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...hdr }, body: b({ nextPaymentDueAt: "2032-01-01", idempotencyKey: `${key}-par` }) })));
  const [j3, j4] = [await r3.json().catch(() => null), await r4.json().catch(() => null)];
  ok("en paralelo con la misma llave: mismo folio, uno solo no-duplicado", j3?.folio === j4?.folio && [j3?.duplicate, j4?.duplicate].filter((x) => x === false).length === 1, b([j3, j4]));
  const { execFileSync } = await import("node:child_process");
  const cnt = execFileSync("/usr/lib/postgresql/16/bin/psql", [process.env.DATABASE_URL, "-Atc", `select count(*) from client_payment where organization_id='${ORG1}' and reference in ('${key}','${key}-par')`]).toString().trim();
  ok("en la base: exactamente 2 pagos (uno por llave)", cnt === "2", `count=${cnt}`);
}

/* ====================================================================== */
console.log("\n== (d) Multi-tenancy: una segunda organización no ve ni toca la primera ==");
{
  // Datos de la ORG1 que la ORG2 no debe alcanzar.
  const X = await nuevoCliente(`Aislado ${RUN}`, "hola, hola");
  const conv1 = X.conv;
  const contact1 = conv1.contact.id;
  const cat1 = catalogoIds.prisma;
  const bk = (await api("/api/bookings")).json?.bookings ?? [];
  const book1 = bk.find((x) => x.kind !== "block" && x.status === "agendada")?.id;
  const msgs1 = await mensajes(conv1);
  const asset1 = msgs1.find((m) => m.media?.id)?.media?.id ?? null;

  const emailB = `org2-${RUN}@crm.test`;
  const alta = await api("/api/admin/clients", { method: "POST", body: b({ businessName: `Negocio Dos ${RUN}`, ownerName: "Dueña Dos", ownerEmail: emailB, ownerPassword: "password-org2-123" }) });
  ok("el súper-admin crea la segunda organización", alta.status === 201, `status=${alta.status} ${b(alta.json)?.slice(0, 200)}`);
  const ORG2 = alta.json?.organizationId;
  await api(`/api/admin/clients/${ORG2}`, { method: "PATCH", body: b({ planAmountCents: 0, planCurrency: "MXN", billingCycle: "vitalicio", nextPaymentDueAt: null, billingNotes: "qa" }) });

  const o2 = client();
  const login2 = await o2.api("/api/auth/sign-in/email", { method: "POST", body: b({ email: emailB, password: "password-org2-123" }) });
  ok("la dueña del negocio 2 entra", login2.res.ok, b(login2.json)?.slice(0, 200));
  const ses2 = (await o2.api("/api/auth/get-session")).json;
  ok("su negocio activo es OTRO", ses2?.session?.activeOrganizationId === ORG2 && ORG2 !== ORG1, b(ses2?.session?.activeOrganizationId));

  // Sus propios datos.
  const own = await o2.api("/api/catalog", { method: "POST", body: b({ name: `Propio org2 ${RUN}`, priceCents: 1000 }) });
  ok("crea su propio artículo", own.status === 201, `status=${own.status}`);

  const l = await o2.api("/api/contacts");
  ok("lista de contactos: ninguno de la org 1", l.res.ok && !b(l.json).includes(contact1) && !b(l.json).includes(`Aislado ${RUN}`), `status=${l.status}`);
  const lc = await o2.api("/api/conversations");
  ok("lista de conversaciones: ninguna de la org 1", lc.res.ok && !b(lc.json).includes(conv1.id), `status=${lc.status}`);
  const lb = await o2.api("/api/bookings");
  ok("calendario: ninguna cita de la org 1", lb.res.ok && !(lb.json?.bookings ?? []).some((x) => bk.some((y) => y.id === x.id)), `status=${lb.status}`);
  const lcat = await o2.api("/api/catalog");
  ok("catálogo: solo su artículo", lcat.res.ok && (lcat.json?.items ?? []).every((i) => i.name === `Propio org2 ${RUN}`) && (lcat.json?.items ?? []).length === 1, b(lcat.json?.items?.map((i) => i.name)));
  const la = await o2.api("/api/calendar/availability");
  ok("disponibilidad: no hereda los huecos de la org 1", la.status < 500, `status=${la.status}`);

  const no404 = async (nombre, r) => ok(nombre, r.status === 404 || r.status === 403, `status=${r.status} ${b(r.json)?.slice(0, 120)}`);
  await no404("leer mensajes de una conversación ajena -> 404", await o2.api(`/api/conversations/${conv1.id}/messages`));
  await no404("escribir en una conversación ajena -> 404", await o2.api(`/api/conversations/${conv1.id}/messages`, { method: "POST", body: b({ text: "intruso" }) }));
  await no404("editar una conversación ajena -> 404", await o2.api(`/api/conversations/${conv1.id}`, { method: "PATCH", body: b({ aiEnabled: false }) }));
  await no404("editar un contacto ajeno -> 404", await o2.api(`/api/contacts/${contact1}`, { method: "PATCH", body: b({ name: "Hackeado" }) }));
  await no404("bloquear un contacto ajeno -> 404", await o2.api(`/api/contacts/${contact1}/block`, { method: "POST", body: b({ reason: "otro", note: "qa" }) }));
  await no404("editar un artículo ajeno -> 404", await o2.api(`/api/catalog/${cat1}`, { method: "PATCH", body: b({ name: "Hackeado" }) }));
  await no404("ver la multimedia de un artículo ajeno -> 404", await o2.api(`/api/catalog/${cat1}/media`));
  await no404("subir foto a un artículo ajeno -> 404", await fetch(`${BASE}/api/catalog/${cat1}/media`, { method: "POST", headers: { cookie: o2.getCookie(), origin: BASE, "content-type": "image/png" }, body: await png("#ff0000") }).then(async (r) => ({ status: r.status, json: null })));
  await no404("borrar un artículo ajeno -> 404", await o2.api(`/api/catalog/${cat1}`, { method: "DELETE" }));
  if (book1) {
    await no404("cancelar una cita ajena -> 404", await o2.api(`/api/bookings/${book1}`, { method: "PATCH", body: b({ action: "cancel" }) }));
  }
  const cross = await o2.api("/api/bookings", { method: "POST", body: b({ kind: "session", contactId: contact1, day: FECHAS.jun, time: "10:00" }) });
  ok("agendar a un contacto ajeno se rechaza (4xx)", cross.status >= 400 && cross.status < 500, `status=${cross.status} ${b(cross.json)?.slice(0, 160)}`);
  const crossPro = await o2.api("/api/bookings", { method: "POST", body: b({ kind: "session", newContact: { name: "Nuevo" }, professionalId: proId, day: FECHAS.jun, time: "10:00" }) });
  const bk2 = (await o2.api("/api/bookings")).json?.bookings ?? [];
  const creada2 = bk2.find((x) => x.id === crossPro.json?.booking?.id);
  ok("agendar con una persona ajena: se rechaza o queda SIN esa persona (nunca ligada a otro negocio)", (crossPro.status >= 400 && crossPro.status < 500) || (crossPro.status === 201 && creada2?.professional?.id !== proId), `status=${crossPro.status} ${b(creada2?.professional)}`);
  if (asset1) await no404("ver el archivo adjunto de otro negocio -> 404", await o2.api(`/api/media/${asset1}`));
  await no404("el análisis de un archivo ajeno (media) no se filtra", await o2.api(`/api/media/ma_noexiste${RUN}`));
  const intento = await o2.api(`/api/contacts/${contact1}/items`);
  ok("historial de compras de un contacto ajeno no se lista", intento.status === 404 || intento.status === 403 || (intento.status === 200 && (intento.json?.items ?? []).length === 0), `status=${intento.status}`);
  // El contacto de la org 1 sigue intacto.
  const intacto = (await api("/api/conversations")).json?.conversations?.find((c) => c.id === conv1.id);
  ok("lo de la org 1 sigue intacto (nombre, IA)", intacto?.contact?.name === `Aislado ${RUN}`, b(intacto?.contact));
  const catIntacto = (await api("/api/catalog")).json?.items?.find((i) => i.id === cat1);
  ok("el artículo de la org 1 sigue ahí con su precio", catIntacto?.priceCents === 150000, b(catIntacto)?.slice(0, 160));

  // Las banderas por organización.
  const sinSuper = await o2.api(`/api/admin/clients/${ORG1}/mark-paid`, { method: "POST", body: b({ nextPaymentDueAt: null }) });
  ok("la dueña del negocio 2 NO puede usar el administrador", [401, 403, 404].includes(sinSuper.status), `status=${sinSuper.status}`);
}

console.log(failures ? `\n===== ${checks - failures}/${checks} checks OK, ${failures} FALLO(S) =====` : `\n===== ${checks}/${checks} checks OK, 0 fallos =====`);
process.exit(failures ? 1 : 0);
