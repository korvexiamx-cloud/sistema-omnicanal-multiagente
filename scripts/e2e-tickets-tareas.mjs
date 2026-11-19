/**
 * Self-test E2E — Tickets y Tareas (025). Dos modos:
 *   node scripts/e2e-tickets-tareas.mjs            API + agente de IA (app en dev con WA_MOCK_ENABLED=true y un proveedor de IA simulado)
 *   node scripts/e2e-tickets-tareas.mjs --ui [dir] UI con Playwright (app de producción)
 * Requiere un negocio con plan. Reiniciar la app si el límite de login se agotó.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const UI = process.argv.includes("--ui");
const OUT = process.argv.find((a, i) => i > 1 && !a.startsWith("--")) ?? ".";
const RUN = Date.now().toString(36);
const PN = "PN-TICKETS-1";
let fails = 0;
const ok = (n, c, x = "") => {
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : x);
  if (!c) fails++;
};
const H = { "content-type": "application/json", origin: BASE };
const b = (o) => JSON.stringify(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = () => {
  let cookie = "";
  const call = async (path, opts = {}) => {
    const res = await fetch(BASE + path, { redirect: "manual", ...opts, headers: { ...H, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) } });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let json = null;
    try { json = await res.clone().json(); } catch {}
    return { res, status: res.status, json };
  };
  call.cookie = () => cookie;
  return call;
};
async function login(jar, email, password) {
  for (let i = 0; i < 8; i++) {
    const r = await jar("/api/auth/sign-in/email", { method: "POST", body: b({ email, password }) });
    if (r.status !== 429) return r;
    await sleep(11_000);
  }
  return jar("/api/auth/sign-in/email", { method: "POST", body: b({ email, password }) });
}
// Las cuentas de equipo ya no las crea el cliente desde su CRM: las da de altal operador (súper-admin) por el administrador.
const orgIdOf = async (c) => (await c("/api/auth/get-session")).json?.session?.activeOrganizationId;
const owner = session();
let li = await login(owner, EMAIL, PASS);
if (!li.res.ok) li = await owner("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Paula Dueña" }) });
ok("sesión del propietario", li.res.ok);
const team = (await owner("/api/settings/team")).json;
const me = team.me;

if (UI) {
  console.log("== UI ==");
  const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
  const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
  await ctx.addCookies(owner.cookie().split("; ").filter(Boolean).map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE }; }));
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  // Seguimiento es una sección con pestañas (Contactos, Pipeline, Citas, Tareas, Tickets…): las rutas siguen siendo cada una la suya.
  await page.goto(BASE + "/comercial/tickets", { waitUntil: "load" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  const tabs = page.getByRole("navigation", { name: "Clientes" });
  await tabs.waitFor({ timeout: 30000 });
  const tabNames = (await tabs.getByRole("link").allInnerTexts()).map((t) => t.trim().toLowerCase());
  ok("pestañas de Seguimiento con Tickets y Tareas", tabNames.includes("tickets") && tabNames.includes("tareas"), tabNames.join("|"));
  await page.getByRole("button", { name: "Nuevo ticket" }).first().click();
  await page.getByLabel("Título").fill(`Ticket UI ${RUN}`);
  await page.getByLabel("Descripción (opcional)").fill("Descripción desde la interfaz");
  await page.getByRole("button", { name: "Crear ticket" }).click();
  await page.getByRole("dialog", { name: "Detalle del ticket" }).waitFor({ timeout: 15000 });
  ok("crear un ticket desde la UI abre su detalle", true);
  await page.getByLabel("Nuevo comentario").fill("Comentario interno de prueba");
  await page.getByRole("button", { name: "Comentar" }).click();
  await page.getByText("Comentario interno de prueba").waitFor({ timeout: 10000 });
  await page.getByLabel("Estado", { exact: true }).selectOption("resuelto");
  await page.getByText(/Estado: Abierto → Resuelto/).waitFor({ timeout: 10000 });
  ok("comentario interno y cambio de estado quedan en el historial", true);
  await page.screenshot({ path: `${OUT}/tickets-detalle.png` });
  await page.getByRole("button", { name: "Cerrar el detalle" }).click();
  await page.getByLabel("Filtrar por estado").selectOption("abierto");
  await page.waitForTimeout(800);
  ok("el filtro «Abierto» oculta el resuelto", (await page.getByText(`Ticket UI ${RUN}`).count()) === 0);
  await page.getByLabel("Filtrar por estado").selectOption("all");
  await tabs.getByRole("link", { name: "Tareas" }).first().click();
  await page.waitForURL(/\/comercial\/tareas/, { timeout: 30000 });
  await page.getByRole("heading", { level: 3, name: /canceladas/i }).waitFor({ timeout: 20000 }).catch(() => {});
  const cols = await page.getByRole("heading", { level: 3 }).allInnerTexts().catch(() => []);
  ok("Tareas: cuatro columnas (Pendientes, En proceso, Completadas, Canceladas)", ["Pendientes", "En proceso", "Completadas", "Canceladas"].every((c) => cols.some((x) => x.trim().toLowerCase() === c.toLowerCase())), cols.join("|"));
  await page.getByRole("button", { name: "Mis tareas" }).click();
  ok("vista «Mis tareas»", (await page.getByRole("button", { name: "Mis tareas" }).getAttribute("aria-pressed")) === "true");
  await page.screenshot({ path: `${OUT}/tareas-mis.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + "/comercial/tickets", { waitUntil: "load" });
  await page.getByRole("button", { name: "Nuevo ticket" }).first().waitFor({ timeout: 30000 });
  ok("sin scroll horizontal en móvil", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: `${OUT}/tickets-movil.png` });
  ok("errores de página: 0", errs.length === 0, errs.join("|"));
  await br.close();
  console.log(fails ? `FALLÓ (${fails})` : "OK");
  process.exit(fails ? 1 : 0);
}

console.log("== Tickets: API ==");
const t1 = await owner("/api/tickets", { method: "POST", body: b({ title: `No llegó ${RUN}`, description: "Pedido 123", priority: "alta" }) });
ok("crear ticket → 201 con consecutivo", t1.status === 201 && Number.isInteger(t1.json.ticket.number), JSON.stringify(t1.json));
const t2 = await owner("/api/tickets", { method: "POST", body: b({ title: `Factura ${RUN}`, assignedToUserId: me }) });
ok("el consecutivo avanza", t2.json.ticket.number === t1.json.ticket.number + 1);
const bad = await owner("/api/tickets", { method: "POST", body: b({ title: "x", priority: "critica" }) });
ok("prioridad inválida → 422", bad.status === 422);
const badLink = await owner("/api/tickets", { method: "POST", body: b({ title: "x", contactId: "ct_inexistente" }) });
ok("vínculo a un contacto inexistente → 404", badLink.status === 404);
const badAssignee = await owner("/api/tickets", { method: "POST", body: b({ title: "x", assignedToUserId: "usr_ajeno" }) });
ok("responsable que no es del equipo → 404", badAssignee.status === 404);

const f = async (qs) => (await owner(`/api/tickets?${qs}`)).json.tickets.map((t) => t.number);
ok("filtro por prioridad", (await f("priority=alta")).includes(t1.json.ticket.number) && !(await f("priority=alta")).includes(t2.json.ticket.number));
ok("filtro «míos»", (await f("assignee=me")).includes(t2.json.ticket.number) && !(await f("assignee=me")).includes(t1.json.ticket.number));
ok("filtro «sin asignar»", (await f("assignee=none")).includes(t1.json.ticket.number));
ok("búsqueda por texto", (await f(`q=${encodeURIComponent("Factura " + RUN)}`)).includes(t2.json.ticket.number));
ok("búsqueda por número (#n)", (await f(`q=%23${t1.json.ticket.number}`)).includes(t1.json.ticket.number));

const patch = await owner(`/api/tickets/${t1.json.ticket.id}`, { method: "PATCH", body: b({ status: "en_proceso", assignedToUserId: me }) });
ok("cambiar estado y responsable", patch.status === 200 && patch.json.ticket.status === "en_proceso");
const res = await owner(`/api/tickets/${t1.json.ticket.id}`, { method: "PATCH", body: b({ status: "resuelto" }) });
ok("resuelto marca la fecha de resolución", res.json.ticket.resolvedAt !== null);
const reopen = await owner(`/api/tickets/${t1.json.ticket.id}`, { method: "PATCH", body: b({ status: "abierto" }) });
ok("reabrir limpia la resolución", reopen.json.ticket.resolvedAt === null);
ok("filtro por estado", (await f("status=abierto")).includes(t1.json.ticket.number) && !(await f("status=cerrado")).includes(t1.json.ticket.number));
const cm = await owner(`/api/tickets/${t1.json.ticket.id}/comments`, { method: "POST", body: b({ body: "Llamé al cliente" }) });
ok("comentario interno", cm.status === 201);
const emptyCm = await owner(`/api/tickets/${t1.json.ticket.id}/comments`, { method: "POST", body: b({ body: "  " }) });
ok("comentario vacío → 422", emptyCm.status === 422);
const det = (await owner(`/api/tickets/${t1.json.ticket.id}`)).json;
ok("detalle con comentarios", det.comments.length === 1 && det.comments[0].body === "Llamé al cliente");
const kinds = det.events.map((e) => e.kind);
ok("historial: creado, estado, responsable", ["created", "status", "assignee"].every((k) => kinds.includes(k)), kinds.join(","));
ok("sin ticket → 404", (await owner("/api/tickets/tkt_nada")).status === 404);

console.log("== Tareas: API ==");
const k1 = await owner("/api/tasks", { method: "POST", body: b({ title: `Interna ${RUN}`, priority: "alta", assignedToUserId: me, dueDate: new Date(Date.now() - 86400000).toISOString() }) });
ok("tarea SIN contacto (interna) → 201", k1.status === 201 && k1.json.task.contactId === null, JSON.stringify(k1.json));
const k2 = await owner("/api/tasks", { method: "POST", body: b({ title: `Del ticket ${RUN}`, ticketId: t1.json.ticket.id }) });
ok("tarea ligada a un ticket", k2.status === 201 && k2.json.task.ticketNumber === t1.json.ticket.number);
ok("vínculo a ticket inexistente → 404", (await owner("/api/tasks", { method: "POST", body: b({ title: "x", ticketId: "tkt_nada" }) })).status === 404);
const tasks = (await owner("/api/tasks")).json.tasks;
ok("lista incluye las tareas nuevas", tasks.some((t) => t.id === k1.json.task.id));
const mine = (await owner("/api/tasks?assignee=me")).json.tasks;
ok("filtro «mis tareas»", mine.some((t) => t.id === k1.json.task.id) && !mine.some((t) => t.id === k2.json.task.id));
const od = (await owner("/api/tasks?overdue=1")).json.tasks;
ok("filtro de vencidas", od.some((t) => t.id === k1.json.task.id));
const sum = (await owner("/api/tasks/summary")).json;
ok("resumen: mis tareas vencidas", sum.overdueMine >= 1);
for (const st of ["en_proceso", "realizada", "cancelada"]) {
  const p = await owner(`/api/tasks/${k1.json.task.id}`, { method: "PATCH", body: b({ status: st }) });
  ok(`estado ${st}`, p.status === 200);
}
ok("una tarea cancelada ya no cuenta como vencida", !(await owner("/api/tasks?overdue=1")).json.tasks.some((t) => t.id === k1.json.task.id));
const byStatus = (await owner("/api/tasks?status=cancelada")).json.tasks;
ok("filtro por estado Cancelada", byStatus.some((t) => t.id === k1.json.task.id));

console.log("== Desde una conversación de la Bandeja ==");
const phone = `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
await owner("/api/settings/whatsapp", { method: "PUT", body: b({ wabaId: "WABA-TK", phoneNumberId: PN, token: "tok-tk" }) });
let seq = 0;
const inbound = (text, from = phone) => owner("/api/dev/wa-mock/inbound", { method: "POST", body: b({ phoneNumberId: PN, from, name: `Cliente Tk ${RUN}`, text, waMessageId: `wamid.tk.${RUN}.${++seq}` }) });
const mock = (await inbound("hola")).status;
if (mock === 404) {
  console.log("  (sin mocks: se omiten las pruebas de conversación y de agente de IA)");
} else {
  let conv = null;
  for (let i = 0; i < 40 && !conv; i++) {
    conv = (await owner("/api/conversations")).json.conversations?.find((c) => c.contact.name === `Cliente Tk ${RUN}`);
    if (!conv) await sleep(250);
  }
  ok("conversación creada", Boolean(conv));
  const fromConv = await owner("/api/tickets", { method: "POST", body: b({ title: `Desde chat ${RUN}`, conversationId: conv.id }) });
  ok("ticket desde la conversación: queda ligado al contacto y a la conversación", fromConv.status === 201 && fromConv.json.ticket.contactId === conv.contact.id && fromConv.json.ticket.conversationId === conv.id, JSON.stringify(fromConv.json));
  const byConv = (await owner(`/api/tickets?conversationId=${conv.id}`)).json.tickets;
  ok("los tickets de esa conversación se listan", byConv.length === 1);

  console.log("== Agente de IA registra tickets ==");
  await owner("/api/agent/profile", { method: "PUT", body: b({ enabled: true }) });
  const off = await owner("/api/tickets/settings");
  ok("apagado por defecto", off.json.aiTicketsEnabled === false, JSON.stringify(off.json));
  const clientOff = `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
  await inbound("TICKETPLS mi pedido no llegó", clientOff);
  await sleep(6000);
  const aiOffTickets = (await owner("/api/tickets")).json.tickets.filter((t) => t.source === "ai");
  ok("con el interruptor apagado el agente NO registra tickets", aiOffTickets.length === 0, JSON.stringify(aiOffTickets.map((t) => t.title)));
  ok("activar «el agente puede registrar tickets»", (await owner("/api/tickets/settings", { method: "PUT", body: b({ aiTicketsEnabled: true }) })).status === 200);
  const clientOn = `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
  await owner("/api/dev/wa-mock/outbox", { method: "DELETE" });
  await inbound("TICKETPLS mi pedido no llegó", clientOn);
  let aiTicket = null;
  for (let i = 0; i < 40 && !aiTicket; i++) {
    aiTicket = (await owner("/api/tickets")).json.tickets.find((t) => t.source === "ai");
    if (!aiTicket) await sleep(500);
  }
  ok("el agente registra el ticket", Boolean(aiTicket), "no apareció");
  ok("queda ligado a la conversación y al contacto", Boolean(aiTicket?.conversationId) && Boolean(aiTicket?.contactId));
  ok("prioridad y descripción salen de lo que dijo el cliente", aiTicket?.priority === "alta" && /pedido/i.test(aiTicket?.description ?? ""));
  ok("marcado como registrado por el agente (sin autor humano)", aiTicket?.createdByUserId === null);
  const outTxt = JSON.stringify((await owner("/api/dev/wa-mock/outbox")).json?.outbox ?? []);
  ok("el cliente recibe la confirmación", outTxt.includes("Registré tu caso"));
  const before = (await owner("/api/tickets")).json.tickets.filter((t) => t.source === "ai").length;
  await inbound("TICKETPLS otra vez lo mismo", clientOn);
  await sleep(6000);
  const after = (await owner("/api/tickets")).json.tickets.filter((t) => t.source === "ai").length;
  ok("no se duplica mientras el ticket siga abierto", after === before, `${before} → ${after}`);
  await owner("/api/tickets/settings", { method: "PUT", body: b({ aiTicketsEnabled: false }) });
  await owner("/api/agent/profile", { method: "PUT", body: b({ enabled: false }) });
}

console.log("== Permisos (rol Soporte / Usuario / Ventas) ==");
const roles = (await owner("/api/settings/roles")).json.roles;
const role = (k) => roles.find((r) => r.key === k);
const people = {};
for (const key of ["support", "user", "sales"]) {
  const email = `tk${key}.${RUN}@test.dev`;
  await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Tk ${key} ${RUN}`, email, password: "roles-12345678" }) });
  people[key] = { email };
}
const team2 = (await owner("/api/settings/team")).json;
for (const [key, p] of Object.entries(people)) {
  p.member = team2.members.find((m) => m.email === p.email);
  await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: p.member.id, roleId: role(key).id }) });
  p.api = session();
  await login(p.api, p.email, "roles-12345678");
}
const st = async (key, method, path, body) => (await people[key].api(path, { method, ...(body ? { body: b(body) } : {}) })).status;
ok("Soporte ve y crea tickets", (await st("support", "GET", "/api/tickets")) === 200 && (await st("support", "POST", "/api/tickets", { title: `Soporte ${RUN}` })) === 201);
ok("Usuario (solo consulta) VE los tickets", (await st("user", "GET", "/api/tickets")) === 200);
ok("Usuario NO crea ni comenta (403)", (await st("user", "POST", "/api/tickets", { title: "x" })) === 403 && (await st("user", "POST", `/api/tickets/${t1.json.ticket.id}/comments`, { body: "x" })) === 403);
ok("Usuario NO cambia un ticket (403)", (await st("user", "PATCH", `/api/tickets/${t1.json.ticket.id}`, { status: "cerrado" })) === 403);
ok("Ventas (sin la página Tickets) no los ve (403)", (await st("sales", "GET", "/api/tickets")) === 403);
ok("Soporte no cambia el interruptor del agente (403)", (await st("support", "PUT", "/api/tickets/settings", { aiTicketsEnabled: true })) === 403);
ok("Usuario NO crea tareas (403)", (await st("user", "POST", "/api/tasks", { title: "x" })) === 403);
ok("Soporte SÍ crea tareas", (await st("support", "POST", "/api/tasks", { title: `Soporte ${RUN}` })) === 201);
const ev = (await owner("/api/tickets")).json.tickets.length;
ok("los tickets son del negocio (hay varios)", ev >= 3);
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
