/**
 * Self-test E2E — chat de equipo mejorado (026). Dos modos:
 *   node scripts/e2e-chat-equipo.mjs            API (cualquier build)
 *   node scripts/e2e-chat-equipo.mjs --ui [dir] UI con Playwright (app de producción)
 * Requiere un negocio con plan. Reiniciar la app si el límite de login se agotó.
 */
import { chromium } from "playwright";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const UI = process.argv.includes("--ui");
const OUT = process.argv.find((a, i) => i > 1 && !a.startsWith("--")) ?? ".";
const RUN = Date.now().toString(36);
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
    const headers = { origin: BASE, ...(opts.form ? {} : { "content-type": "application/json" }), ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) };
    const res = await fetch(BASE + path, { redirect: "manual", method: opts.method, body: opts.form ?? opts.body, headers });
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

// Equipo con el propietario, una persona de rol «Agente» (sin Facturas) y una de Soporte.
const meId = (await owner("/api/settings/team")).json.me;
const mk = async (key) => {
  const email = `chat${key}.${RUN}@test.dev`;
  await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Chat ${key} ${RUN}`, email, password: "roles-12345678" }) });
  return email;
};
const emails = { legacy: await mk("agente"), support: await mk("soporte") };
const team0 = (await owner("/api/settings/team")).json;
const people = {};
for (const [k, e] of Object.entries(emails)) people[k] = { member: team0.members.find((m) => m.email === e) };
const roles = (await owner("/api/settings/roles")).json.roles;
await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: people.support.member.id, roleId: roles.find((r) => r.key === "support").id }) });
for (const k of Object.keys(people)) {
  people[k].api = session();
  await login(people[k].api, emails[k], "roles-12345678");
}
const created = await owner("/api/settings/teams", { method: "POST", body: b({ name: `Chat ${RUN}` }) });
const teamId = created.json.team.id;
await owner(`/api/settings/teams/${teamId}`, { method: "PUT", body: b({ userIds: [meId, people.legacy.member.userId, people.support.member.userId] }) });

if (UI) {
  console.log("== UI ==");
  // Datos para referenciar
  const tk = await owner("/api/tickets", { method: "POST", body: b({ title: `Falla UI ${RUN}` }) });
  const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
  const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
  await ctx.addCookies(owner.cookie().split("; ").filter(Boolean).map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE }; }));
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(BASE + "/team-chat", { waitUntil: "load" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.getByRole("button", { name: new RegExp(`Chat ${RUN}`) }).first().click();
  ok("estado vacío amable", await page.getByText("Aún no hay mensajes. Escribe el primero abajo.").isVisible());
  const panel = page.getByRole("list", { name: "Usuarios del sistema" });
  await panel.waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: new RegExp(`Mencionar a Chat soporte ${RUN}`) }).waitFor({ timeout: 20000 });
  const txt = await panel.innerText();
  ok("panel «Usuarios del sistema» con nombres y rol", txt.includes(`Chat agente ${RUN}`) && /Soporte/.test(txt) && /Agente/.test(txt), txt.replace(/\n/g, " | "));
  await page.getByRole("button", { name: `Mencionar a Chat soporte ${RUN}` }).click();
  const box = page.getByPlaceholder(/Escribe al equipo/);
  ok("tocar a una persona la menciona en el mensaje", (await box.inputValue()).startsWith("@Chat_soporte") || (await box.inputValue()).includes("@Chat"), await box.inputValue());
  await box.fill("");
  await box.fill("/ti");
  await page.getByRole("option", { name: /\/ticket/ }).waitFor({ timeout: 10000 });
  ok("«/» abre el menú de comandos", true);
  await page.getByRole("option", { name: /\/ticket/ }).click();
  await page.getByRole("dialog", { name: "Elegir ticket" }).waitFor();
  await page.getByRole("button", { name: new RegExp(`Falla UI ${RUN}`) }).click();
  await page.getByLabel("Quitar ticket").waitFor();
  ok("el selector agrega la referencia como etiqueta", true);
  const png = await sharp({ create: { width: 800, height: 400, channels: 3, background: "#aa5522" } }).png().toBuffer();
  await page.getByLabel("Adjuntar archivos").setInputFiles([
    { name: "foto.png", mimeType: "image/png", buffer: png },
    { name: "informe.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 prueba") },
  ]);
  await box.fill(`Revisen esto @Chat_soporte_${RUN}`);
  await page.getByRole("button", { name: "Enviar mensaje" }).click();
  await page.getByRole("link", { name: new RegExp(`Ticket: #\\d+ Falla UI ${RUN}`) }).waitFor({ timeout: 15000 });
  ok("el mensaje muestra la tarjeta del ticket con enlace", true);
  await page.getByRole("link", { name: "Imagen foto.png" }).waitFor({ timeout: 10000 });
  await page.getByText("informe.pdf").waitFor();
  ok("el mensaje muestra la imagen y el documento adjuntos", true);
  await page.screenshot({ path: `${OUT}/chat-equipo.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  ok("sin scroll horizontal en móvil", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: `${OUT}/chat-equipo-movil.png` });
  ok("errores de página: 0", errs.length === 0, errs.join("|"));
  await br.close();
  console.log(fails ? `FALLÓ (${fails})` : "OK");
  process.exit(fails ? 1 : 0);
}

console.log("== Usuarios del sistema / presencia ==");
let mem = (await owner(`/api/team-chat/${teamId}/members`)).json.members;
ok("lista miembros con foto, rol y estado", mem.length === 3 && mem.every((m) => "roleName" in m && "online" in m && "photoUrl" in m), JSON.stringify(mem));
ok("el rol se muestra por persona (Soporte / Agente / Propietario)", mem.some((m) => m.roleName === "Soporte") && mem.some((m) => m.roleName === "Agente") && mem.some((m) => m.roleName === "Propietario"), mem.map((m) => m.roleName).join(","));
ok("nadie está en línea todavía (salvo quien dio latido)", mem.filter((m) => m.online).length === 0);
await owner("/api/team-chat/presence", { method: "POST" });
await people.support.api("/api/team-chat/presence", { method: "POST" });
mem = (await owner(`/api/team-chat/${teamId}/members`)).json.members;
ok("el latido pone a la persona «en línea»", mem.find((m) => m.userId === meId).online === true && mem.find((m) => m.userId === people.support.member.userId).online === true && mem.find((m) => m.userId === people.legacy.member.userId).online === false);
const outsider = session();
const outEmail = `chatout.${RUN}@test.dev`;
await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Chat fuera ${RUN}`, email: outEmail, password: "roles-12345678" }) });
await login(outsider, outEmail, "roles-12345678");
ok("quien no es del equipo NO ve miembros ni mensajes (404)", (await outsider(`/api/team-chat/${teamId}/members`)).status === 404 && (await outsider(`/api/team-chat/${teamId}/messages`)).status === 404);

console.log("== Mensajes y menciones ==");
const post = (jar, body, extra = {}) => jar(`/api/team-chat/${teamId}/messages`, { method: "POST", body: b({ body, ...extra }) });
const m1 = await post(owner, `Hola @Chat_soporte_${RUN} revisa`);
ok("mensaje con @mención", m1.status === 201 && m1.json.message.mentionedUserIds.includes(people.support.member.userId), JSON.stringify(m1.json));
ok("mensaje vacío → 400", (await post(owner, "   ")).status === 400);

console.log("== Referencias (Tarea, Ticket, Factura, Recibo) ==");
const tk = (await owner("/api/tickets", { method: "POST", body: b({ title: `Ticket chat ${RUN}` }) })).json.ticket;
const task = (await owner("/api/tasks", { method: "POST", body: b({ title: `Tarea chat ${RUN}` }) })).json.task;
const inv = async (docType) => (await owner("/api/invoices", { method: "POST", body: b({ docType, clientName: `Cliente ${docType} ${RUN}`, issueDate: new Date().toISOString(), currency: "MXN", items: [{ description: "Servicio", quantity: 1, unitCents: 150000 }], taxRateBp: 1600 }) })).json?.invoice;
const factura = await inv("factura");
const recibo = await inv("recibo");
ok("datos de prueba creados", Boolean(tk && task && factura && recibo), JSON.stringify({ tk: !!tk, task: !!task, f: !!factura, r: !!recibo }));
const search = async (jar, type, q = "") => (await jar(`/api/team-chat/refs?type=${type}&q=${encodeURIComponent(q)}`)).json?.items ?? [];
ok("el selector busca tareas, tickets, facturas y recibos", (await search(owner, "task", `Tarea chat ${RUN}`)).length === 1 && (await search(owner, "ticket", `Ticket chat ${RUN}`)).length === 1 && (await search(owner, "invoice", `factura ${RUN}`)).length >= 1 && (await search(owner, "receipt", `recibo ${RUN}`)).length >= 1);
ok("una factura NO aparece como recibo", !(await search(owner, "receipt", `factura ${RUN}`)).length);
ok("el rol sin la sección de Facturas no puede buscarlas", (await search(people.legacy.api, "invoice")).length === 0);
const withRefs = await post(owner, "Adjunto todo", { refs: [{ type: "task", id: task.id }, { type: "ticket", id: tk.id }, { type: "invoice", id: factura.id }, { type: "receipt", id: recibo.id }] });
ok("mensaje con 4 referencias", withRefs.status === 201 && withRefs.json.message.refs.length === 4, JSON.stringify(withRefs.json).slice(0, 300));
const onlyRef = await post(owner, "", { refs: [{ type: "task", id: task.id }] });
ok("un mensaje puede ser solo una referencia", onlyRef.status === 201);
ok("referencia inexistente → 422", (await post(owner, "x", { refs: [{ type: "task", id: "tsk_nada" }] })).status === 422);
ok("quien no ve Facturas no puede adjuntarlas (422)", (await post(people.legacy.api, "x", { refs: [{ type: "invoice", id: factura.id }] })).status === 422);
const asOwner = (await owner(`/api/team-chat/${teamId}/messages`)).json.messages.find((m) => m.id === withRefs.json.message.id);
ok("el propietario ve las tarjetas completas con enlace", asOwner.refs.every((c) => !c.restricted && c.href) && asOwner.refs.find((c) => c.type === "invoice").title.includes(factura.number));
const asLegacy = (await people.legacy.api(`/api/team-chat/${teamId}/messages`)).json.messages.find((m) => m.id === withRefs.json.message.id);
const legInv = asLegacy.refs.find((c) => c.type === "invoice");
ok("quien no ve Facturas recibe una tarjeta RESTRINGIDA (sin contenido)", legInv.restricted === true && !JSON.stringify(legInv).includes(factura.number) && !JSON.stringify(legInv).includes("Cliente factura"), JSON.stringify(legInv));
ok("…pero sí ve la tarea y el ticket (tiene esas secciones)", asLegacy.refs.filter((c) => c.type === "task" || c.type === "ticket").every((c) => !c.restricted));
const asSupport = (await people.support.api(`/api/team-chat/${teamId}/messages`)).json.messages.find((m) => m.id === withRefs.json.message.id);
ok("Soporte (con Facturas) ve la factura completa", asSupport.refs.find((c) => c.type === "invoice").restricted !== true);

console.log("== Archivos e imágenes ==");
const png = await sharp({ create: { width: 3200, height: 1200, channels: 3, background: "#336699" } }).png().toBuffer();
const upload = (files, body = "") => {
  const form = new FormData();
  form.set("body", body);
  form.set("refs", "[]");
  for (const f of files) form.append("files", new Blob([f.data], { type: f.type }), f.name);
  return owner(`/api/team-chat/${teamId}/messages`, { method: "POST", form });
};
const up = await upload([{ name: "foto.png", type: "image/png", data: png }, { name: "informe.pdf", type: "application/pdf", data: Buffer.from("%PDF-1.4 prueba") }], "con archivos");
ok("mensaje con imagen y documento", up.status === 201 && up.json.message.attachments.length === 2, JSON.stringify(up.json).slice(0, 300));
const [img, doc] = up.json.message.attachments;
const gi = await fetch(BASE + img.url, { headers: { cookie: owner.cookie() } });
const imgMeta = await sharp(Buffer.from(await gi.arrayBuffer())).metadata();
ok("la imagen se sirve reducida (webp ≤1600 px)", gi.ok && imgMeta.format === "webp" && Math.max(imgMeta.width, imgMeta.height) <= 1600, `${imgMeta.format} ${imgMeta.width}x${imgMeta.height}`);
const gd = await fetch(BASE + doc.url, { headers: { cookie: owner.cookie() } });
ok("el documento sale como descarga (nunca se interpreta)", gd.ok && /attachment/.test(gd.headers.get("content-disposition") ?? "") && gd.headers.get("x-content-type-options") === "nosniff");
const gm = await fetch(BASE + doc.url, { headers: { cookie: people.legacy.api.cookie() } });
ok("otro miembro del equipo SÍ lo descarga", gm.ok);
const go = await fetch(BASE + doc.url, { headers: { cookie: outsider.cookie() } });
ok("quien no es del equipo NO descarga (404)", go.status === 404);
const gn = await fetch(BASE + doc.url, { headers: {} });
ok("sin sesión NO descarga (401)", gn.status === 401);
ok("un .exe se rechaza (422)", (await upload([{ name: "malo.exe", type: "application/octet-stream", data: Buffer.from("MZ") }])).status === 422);
ok("un .html se rechaza (422)", (await upload([{ name: "x.html", type: "text/html", data: Buffer.from("<script>alert(1)</script>") }])).status === 422);
ok("un «.png» falso se rechaza (422)", (await upload([{ name: "x.png", type: "image/png", data: Buffer.from("no soy imagen") }])).status === 422);
ok("más de 4 archivos → 422", (await upload(Array.from({ length: 5 }, (_, i) => ({ name: `a${i}.txt`, type: "text/plain", data: Buffer.from("x") })))).status === 422);
ok("un archivo malo no deja el mensaje a medias", !(await owner(`/api/team-chat/${teamId}/messages`)).json.messages.some((m) => m.attachments?.some((a) => a.name === "malo.exe")));

console.log("== Historial paginado ==");
for (let i = 0; i < 55; i++) await post(owner, `relleno ${i}`);
const page1 = (await owner(`/api/team-chat/${teamId}/messages`)).json;
ok("la primera página trae 50 y avisa que hay más", page1.messages.length === 50 && page1.hasMore === true);
const page2 = (await owner(`/api/team-chat/${teamId}/messages?before=${encodeURIComponent(page1.messages[0].createdAt)}`)).json;
ok("la siguiente trae lo anterior sin repetir", page2.messages.length > 0 && !page2.messages.some((m) => page1.messages.some((p) => p.id === m.id)));
ok("el orden es cronológico", [...page2.messages, ...page1.messages].every((m, i, a) => i === 0 || a[i - 1].createdAt <= m.createdAt));

console.log("== Permisos ==");
const rolesNoChat = roles.find((r) => r.key === "sales");
const salesEmail = `chatsales.${RUN}@test.dev`;
await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Chat ventas ${RUN}`, email: salesEmail, password: "roles-12345678" }) });
const t3 = (await owner("/api/settings/team")).json;
await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: t3.members.find((m) => m.email === salesEmail).id, roleId: rolesNoChat.id }) });
await owner("/api/settings/roles", { method: "GET" });
const sales = session();
await login(sales, salesEmail, "roles-12345678");
ok("Ventas tiene la página «Chat de equipo» (no es de los roles reservados)", (await sales("/api/team-chat")).status === 200);
const hide = await owner(`/api/settings/roles/${rolesNoChat.id}`, { method: "PATCH", body: b({ pages: rolesNoChat.pages.filter((p) => p !== "team-chat") }) });
ok("ocultar «Chat de equipo» a un rol", hide.status === 200);
ok("ese rol ya no recibe el chat (403)", (await sales("/api/team-chat")).status === 403);
await owner(`/api/settings/roles/${rolesNoChat.id}`, { method: "PATCH", body: b({ pages: rolesNoChat.pages }) });
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
