/**
 * Self-test — contadores del menú en una sola petición y una sola conexión SSE.
 *   node scripts/e2e-tiempo-real-y-llamadas.mjs            API: /api/nav/counters == los endpoints de siempre
 *   node scripts/e2e-tiempo-real-y-llamadas.mjs --ui [dir]  navegador: peticiones y conexiones al navegar (app de producción)
 */
import { chromium } from "playwright";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const UI = process.argv.includes("--ui");
const RUN = Date.now().toString(36);
let fails = 0;
const ok = (n, c, x = "") => { console.log(c ? "  ✓" : "  ✗", n, c ? "" : x); if (!c) fails++; };
const b = (o) => JSON.stringify(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = () => {
  let cookie = "";
  const call = async (path, opts = {}) => {
    const res = await fetch(BASE + path, { redirect: "manual", method: opts.method, body: opts.body, headers: { origin: BASE, "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let json = null; try { json = await res.clone().json(); } catch {}
    return { res, status: res.status, json };
  };
  call.cookie = () => cookie;
  return call;
};
async function login(jar, email, password) {
  for (let i = 0; i < 8; i++) { const r = await jar("/api/auth/sign-in/email", { method: "POST", body: b({ email, password }) }); if (r.status !== 429) return r; await sleep(11_000); }
  return jar("/api/auth/sign-in/email", { method: "POST", body: b({ email, password }) });
}
// Las cuentas de equipo ya no las crea el cliente desde su CRM: las da de altal operador (súper-admin) por el administrador.
const orgIdOf = async (c) => (await c("/api/auth/get-session")).json?.session?.activeOrganizationId;
const owner = session();
ok("sesión del propietario", (await login(owner, EMAIL, PASS)).res.ok);

if (UI) {
  const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
  const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX" });
  await ctx.addCookies(owner.cookie().split("; ").filter(Boolean).map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE }; }));
  const page = await ctx.newPage();
  const seen = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/")) seen.push(u.pathname + u.search); });
  await page.goto(BASE + "/dashboard", { waitUntil: "load" });
  await page.getByRole("navigation", { name: "Menú principal" }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const nav = () => page.getByRole("navigation", { name: "Menú principal" });
  const count = (p) => seen.filter((u) => u.startsWith(p)).length;
  console.log("== Al cargar ==");
  ok("los contadores salen de UNA petición (/api/nav/counters)", count("/api/nav/counters") === 1, `${count("/api/nav/counters")}`);
  const legacy = ["/api/conversations", "/api/comments", "/api/tickets?counts", "/api/tasks/summary"].filter((p) => count(p) > 0).concat(seen.filter((u) => u === "/api/team-chat"));
  ok("el menú ya no llama a los 7 endpoints de uno en uno", legacy.length === 0, legacy.join(", "));
  ok("una sola conexión /api/events", count("/api/events") === 1, `${count("/api/events")}`);
  console.log("== Al navegar por las secciones y sus pestañas ==");
  // El menú ahora es una lista plana de secciones y las pantallas de cada una van en pestañas: se entra a la sección por el
  // menú y se pasa de pestaña con su enlace. Cada ruta sigue siendo la suya.
  const go = async (path) => {
    let link = page.locator(`a[href="${path}"]`).first();
    if (!(await link.count())) {
      await nav().locator(`a[href="/${path.split("/")[1]}"]`).first().click();
      await page.waitForTimeout(900);
      link = page.locator(`a[href="${path}"]`).first();
    }
    await link.click();
    await page.waitForURL(new RegExp(path.replace(/\//g, "\\/") + "$"));
    await page.waitForTimeout(700);
  };
  for (const p of ["/comunicacion/bandeja", "/comercial/tareas", "/comercial/tickets", "/comercial/contactos", "/comercial/pipeline"]) await go(p);
  ok("seguimos con UNA sola conexión /api/events tras navegar", count("/api/events") === 1, `${count("/api/events")}`);
  ok("/api/settings/team se pidió una sola vez entre Bandeja, Tareas y Tickets (caché de 20 s)", seen.filter((u) => u === "/api/settings/team").length === 1, `${seen.filter((u) => u === "/api/settings/team").length}`);
  ok("navegar no vuelve a pedir los contadores (solo eventos en vivo)", count("/api/nav/counters") <= 2, `${count("/api/nav/counters")}`);
  ok("las etapas del pipeline se piden una vez (Contactos y Pipeline)", count("/api/pipeline/stages") <= 1, `${count("/api/pipeline/stages")}`);
  console.log("== Evento en vivo ==");
  const before = count("/api/nav/counters");
  await owner("/api/tickets", { method: "POST", body: b({ title: `Contador ${RUN}` }) });
  await page.waitForTimeout(1800);
  ok("un evento en vivo refresca los contadores con UNA petición", count("/api/nav/counters") - before === 1, `${count("/api/nav/counters") - before}`);
  ok("sin pedir la lista completa de conversaciones", count("/api/conversations") <= 1, `${count("/api/conversations")} (solo la de la Bandeja)`);
  await br.close();
  console.log(fails ? `FALLÓ (${fails})` : "OK");
  process.exit(fails ? 1 : 0);
}

console.log("== /api/nav/counters == endpoints de siempre ==");
// Datos: un ticket sin responsable, una tarea vencida mía.
await owner("/api/tickets", { method: "POST", body: b({ title: `Cnt ${RUN}` }) });
const me = (await owner("/api/settings/team")).json.me;
await owner("/api/tasks", { method: "POST", body: b({ title: `Vencida ${RUN}`, assignedToUserId: me, dueDate: new Date(Date.now() - 86400000).toISOString() }) });
const cmp = async (jar, who) => {
  const n = (await jar("/api/nav/counters")).json;
  ok(`${who}: trae todos los contadores`, n && ["unread", "handoffs", "newComments", "teamUnread", "teamMentions", "askOpen", "askPending", "waiting", "waitingOverdue", "ticketsMine", "ticketsUnassigned", "tasksOverdue"].every((k) => typeof n[k] === "number"), JSON.stringify(n));
  const convs = (await jar("/api/conversations")).json?.conversations ?? [];
  ok(`${who}: no leídos == suma de la lista de conversaciones`, n.unread === convs.reduce((a, c) => a + c.unreadCount, 0), `${n.unread} vs ${convs.reduce((a, c) => a + c.unreadCount, 0)}`);
  ok(`${who}: esperando a una persona == conversaciones awaitingHuman`, n.handoffs === convs.filter((c) => c.awaitingHuman).length, `${n.handoffs} vs ${convs.filter((c) => c.awaitingHuman).length}`);
  const t = await jar("/api/tickets?counts=1");
  if (t.status === 200) ok(`${who}: tickets == /api/tickets`, n.ticketsMine === t.json.counts.mine && n.ticketsUnassigned === t.json.counts.unassigned);
  else ok(`${who}: sin la página Tickets los contadores son 0`, n.ticketsMine === 0 && n.ticketsUnassigned === 0);
  const k = await jar("/api/tasks/summary");
  if (k.status === 200) ok(`${who}: tareas vencidas mías == /api/tasks/summary`, n.tasksOverdue === k.json.overdueMine, `${n.tasksOverdue} vs ${k.json.overdueMine}`);
  else ok(`${who}: sin la página Tareas el contador es 0`, n.tasksOverdue === 0);
  const r = await jar("/api/team-chat");
  if (r.status === 200) ok(`${who}: chat de equipo == /api/team-chat`, n.teamUnread === r.json.unread && n.teamMentions === (r.json.mentions ?? 0));
  else ok(`${who}: sin la página Chat el contador es 0`, n.teamUnread === 0);
  return n;
};
const nOwner = await cmp(owner, "propietario");
ok("el propietario ve los tickets sin responsable y su tarea vencida", nOwner.ticketsUnassigned >= 1 && nOwner.tasksOverdue >= 1);
for (const key of ["support", "user", "member"]) {
  const email = `cnt${key}.${RUN}@test.dev`;
  await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Cnt ${key} ${RUN}`, email, password: "roles-12345678" }) });
  const roles = (await owner("/api/settings/roles")).json.roles;
  const t = (await owner("/api/settings/team")).json;
  const m = t.members.find((x) => x.email === email);
  if (key !== "member") await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: m.id, roleId: roles.find((r) => r.key === key).id }) });
  const jar = session();
  await login(jar, email, "roles-12345678");
  await cmp(jar, key === "member" ? "agente (rol de siempre)" : key);
}
ok("sin sesión → 401", (await session()("/api/nav/counters")).status === 401);
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
