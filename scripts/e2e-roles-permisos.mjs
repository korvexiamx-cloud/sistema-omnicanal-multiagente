/**
 * Self-test E2E — roles y permisos configurables (024).
 * Requiere app corriendo (build de producción, sin mocks) y un negocio con plan.
 * Crea una persona por rol base + un rol personalizado y comprueba, EN EL
 * SERVIDOR, qué puede ver y hacer cada una. Reiniciar la app antes si el
 * límite de intentos de login se agotó.
 * Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-roles-permisos.mjs [carpeta-capturas]
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const OUT = process.argv[2] ?? ".";
const RUN = Date.now().toString(36);
const PW = "roles-12345678";
let fails = 0;
const ok = (n, c, x = "") => {
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : x);
  if (!c) fails++;
};
const H = { "content-type": "application/json", origin: BASE };
const session = () => {
  let cookie = "";
  const call = async (path, opts = {}) => {
    const res = await fetch(BASE + path, { redirect: "manual", ...opts, headers: { ...H, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) } });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let json = null;
    try { json = await res.clone().json(); } catch {}
    return { res, status: res.status, json, loc: res.headers.get("location") };
  };
  call.cookie = () => cookie;
  return call;
};
const b = (o) => JSON.stringify(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// El login tiene límite de intentos: ante un 429 se espera y se reintenta.
async function login(jar, email, password) {
  for (let i = 0; i < 8; i++) {
    const r = await jar("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
    if (r.status !== 429) return r;
    await sleep(11_000);
  }
  return await jar("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
}

// Las cuentas de equipo ya no las crea el cliente desde su CRM: las da de altal operador (súper-admin) por el administrador.
const orgIdOf = async (c) => (await c("/api/auth/get-session")).json?.session?.activeOrganizationId;
const owner = session();
let li = await login(owner, EMAIL, PASS);
if (!li.res.ok) li = await owner("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Paula Dueña" }) });
ok("sesión del propietario", li.res.ok);

console.log("== Catálogo de roles ==");
const rl = await owner("/api/settings/roles");
ok("el propietario ve Roles y permisos", rl.status === 200);
const roles = rl.json.roles;
const byKey = (k) => roles.find((r) => r.key === k);
for (const k of ["owner", "admin", "manager", "support", "sales", "user", "member"]) ok(`existe el rol base «${k}»`, Boolean(byKey(k)));
ok("hay capacidades y páginas en el catálogo", rl.json.capabilities.length >= 15 && rl.json.pages.length >= 25);
ok("Manager NO puede Configurar empresa / Invitaciones / Ajustes de IA", !["company_config", "invitations", "ai_settings"].some((c) => byKey("manager").capabilities.includes(c)));
ok("Usuario es de solo consulta (sin acciones)", byKey("user").capabilities.length === 0);

console.log("== Personas por rol ==");
const people = {};
for (const key of ["manager", "support", "sales", "user"]) {
  const email = `${key}.${RUN}@test.dev`;
  const created = await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Rol ${key} ${RUN}`, email, password: PW }) });
  ok(`crear cuenta ${key}`, created.status === 200 || created.status === 201, JSON.stringify(created.json));
  people[key] = { email };
}
// El rol de siempre: una cuenta nueva SIN asignar rol = el acceso de los agentes de antes.
{
  const email = `legacy.${RUN}@test.dev`;
  const created = await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Rol legacy ${RUN}`, email, password: PW }) });
  ok("crear cuenta del rol de siempre", created.status === 200 || created.status === 201);
  people.legacy = { email };
}
const custom = await owner("/api/settings/roles", { method: "POST", body: b({ name: `Recepción ${RUN}`, capabilities: ["messages"], pages: ["inbox", "profile"] }) });
ok("crear un rol personalizado", custom.status === 201);
{
  const email = `custom.${RUN}@test.dev`;
  const created = await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Rol custom ${RUN}`, email, password: PW }) });
  ok("crear cuenta del rol personalizado", created.status === 200 || created.status === 201);
  people.custom = { email };
}
const team = (await owner("/api/settings/team")).json;
for (const [key, p] of Object.entries(people)) p.member = team.members.find((m) => m.email === p.email);
const assign = (key, roleId) => owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: people[key].member.id, roleId }) });
for (const key of ["manager", "support", "sales", "user"]) {
  const a = await assign(key, byKey(key).id);
  ok(`asignar rol ${key}`, a.status === 200, JSON.stringify(a.json));
}
ok("asignar el rol personalizado", (await assign("custom", custom.json.role.id)).status === 200);
// legacy: sin asignar nada (role member, role_id nulo)
for (const [key, p] of Object.entries(people)) {
  p.api = session();
  const r = await login(p.api, p.email, PW);
  ok(`inicia sesión ${key}`, r.status === 200, String(r.status));
}

console.log("== Matriz de permisos en el SERVIDOR (true = permitido, 403 = rechazado) ==");
// [descripción, método, ruta, cuerpo, {rol: permitido}]
const M = [
  ["Roles y permisos (reservado)", "GET", "/api/settings/roles", null, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Asignar roles (reservado)", "POST", "/api/settings/roles/assign", {}, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Ajustes de IA", "PUT", "/api/settings/audio", {}, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Ver auditoría", "GET", "/api/settings/audit-log", null, { manager: true, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Configurar empresa (marca)", "PUT", "/api/settings/branding", {}, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Crear cuenta de equipo (solo el operador, administrador)", "POST", "/api/admin/clients/x/members", {}, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Manejar equipo (crear equipo)", "POST", "/api/settings/teams", { name: `Eq ${RUN}` }, { manager: true, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Manejar tareas", "POST", "/api/tasks", {}, { manager: true, support: true, sales: true, user: false, legacy: true, custom: false }],
  ["Editar contactos", "POST", "/api/contacts", {}, { manager: true, support: true, sales: true, user: false, legacy: true, custom: false }],
  ["Ver Pipeline (página)", "GET", "/api/pipeline/board", null, { manager: true, support: false, sales: true, user: true, legacy: true, custom: false }],
  ["Editar pipeline", "PATCH", "/api/pipeline/leads/x", {}, { manager: true, support: false, sales: true, user: false, legacy: true, custom: false }],
  ["Ver Pagos (página)", "GET", "/api/payments", null, { manager: true, support: true, sales: true, user: true, legacy: false, custom: false }],
  ["Cobrar (acción)", "POST", "/api/payments/x/cancel", {}, { manager: true, support: false, sales: true, user: false, legacy: false, custom: false }],
  ["Mensajería masiva", "POST", "/api/bulk-messages", {}, { manager: true, support: false, sales: true, user: false, legacy: false, custom: false }],
  ["Ver reportes", "GET", "/api/reports", null, { manager: true, support: true, sales: true, user: true, legacy: false, custom: false }],
  ["Emitir facturas", "POST", "/api/invoices", {}, { manager: true, support: false, sales: true, user: false, legacy: false, custom: false }],
  ["Escribir mensajes", "POST", "/api/conversations/x/messages", { text: "hola" }, { manager: true, support: true, sales: false, user: false, legacy: true, custom: true }],
  ["Catálogo (página oculta)", "GET", "/api/catalog", null, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Agente de IA y su Catálogo (acción)", "PUT", "/api/agent/profile", {}, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Conexión de canales", "GET", "/api/settings/whatsapp", null, { manager: false, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Editar la agenda de otros (servicios)", "POST", "/api/calendar/services", {}, { manager: true, support: false, sales: false, user: false, legacy: false, custom: false }],
  ["Dashboard", "GET", "/api/dashboard", null, { manager: true, support: true, sales: true, user: true, legacy: false, custom: false }],
];
for (const [label, method, path, body, expect] of M) {
  const got = {};
  for (const key of Object.keys(expect)) {
    const r = await people[key].api(path, { method, ...(body === null ? {} : { body: b(body) }) });
    got[key] = r.status !== 403 && r.status !== 401;
  }
  const bad = Object.keys(expect).filter((k) => got[k] !== expect[k]);
  ok(label, bad.length === 0, bad.map((k) => `${k}: esperaba ${expect[k] ? "permitido" : "403"}`).join(", "));
}
const ownerCan = await owner("/api/settings/ai", { method: "PUT", body: b({}) });
ok("el propietario SÍ puede lo que a otros se les niega", ownerCan.status !== 403);

console.log("== Editar un rol surte efecto de inmediato ==");
const sup = byKey("support");
const noTasks = await owner(`/api/settings/roles/${sup.id}`, { method: "PATCH", body: b({ capabilities: sup.capabilities.filter((c) => c !== "tasks") }) });
ok("quitar «Manejar tareas» a Soporte", noTasks.status === 200);
ok("Soporte ya no puede crear tareas (403)", (await people.support.api("/api/tasks", { method: "POST", body: b({}) })).status === 403);
await owner(`/api/settings/roles/${sup.id}`, { method: "PATCH", body: b({ capabilities: sup.capabilities }) });
ok("al devolverlo vuelve a poder", (await people.support.api("/api/tasks", { method: "POST", body: b({}) })).status !== 403);
const hidePage = await owner(`/api/settings/roles/${byKey("sales").id}`, { method: "PATCH", body: b({ pages: byKey("sales").pages.filter((p) => p !== "pipeline") }) });
ok("ocultar Pipeline a Ventas", hidePage.status === 200);
ok("Ventas ya no recibe el tablero (403)", (await people.sales.api("/api/pipeline/board")).status === 403);
await owner(`/api/settings/roles/${byKey("sales").id}`, { method: "PATCH", body: b({ pages: byKey("sales").pages }) });

console.log("== Páginas: lo oculto no se abre por URL ==");
const pg = async (who, path) => (await people[who].api(path, { headers: { accept: "text/html" } }));
const redirected = async (r) => [302, 307, 308].includes(r.status) || /NEXT_REDIRECT|http-equiv="refresh"/.test(await r.res.clone().text());
const r1 = await pg("support", "/equipo/roles");
ok("Soporte abre /equipo/roles → redirige", (await redirected(r1)), `${r1.status} ${r1.loc}`);
const r2 = await pg("support", "/pipeline");
ok("Soporte abre /pipeline (oculta) → redirige", (await redirected(r2)), `${r2.status}`);
const r3 = await pg("sales", "/agent");
ok("Ventas abre /agent (oculta) → redirige", (await redirected(r3)), `${r3.status}`);
const r4 = await pg("manager", "/inteligencia/proveedor-ia");
ok("Manager abre /inteligencia/proveedor-ia (oculta) → redirige", (await redirected(r4)), `${r4.status}`);
const r5 = await pg("manager", "/equipo/bitacora");
ok("Manager abre /equipo/bitacora (permitida) → 200", r5.status === 200, `${r5.status}`);
const r6 = await pg("user", "/profile");
ok("Usuario abre /profile → 200", r6.status === 200, `${r6.status}`);
const r7 = await owner("/equipo/roles", { headers: { accept: "text/html" } });
ok("el propietario abre /equipo/roles → 200", r7.status === 200, `${r7.status}`);

console.log("== Protecciones ==");
const ownerRole = byKey("owner");
ok("el rol de Propietario no se edita (403)", (await owner(`/api/settings/roles/${ownerRole.id}`, { method: "PATCH", body: b({ name: "X" }) })).status === 403);
ok("el rol de Propietario no se asigna (403)", (await assign("user", ownerRole.id)).status === 403);
const meMember = team.members.find((m) => m.userId === team.me);
ok("el propietario no puede cambiar su propio rol (403)", (await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: meMember.id, roleId: byKey("user").id }) })).status === 403);
ok("un rol base no se elimina (403)", (await owner(`/api/settings/roles/${byKey("manager").id}`, { method: "DELETE" })).status === 403);
ok("un rol con personas no se elimina (409)", (await owner(`/api/settings/roles/${custom.json.role.id}`, { method: "DELETE" })).status === 409);
const dup = await owner("/api/settings/roles", { method: "POST", body: b({ name: "x", duplicateOf: byKey("support").id }) });
ok("duplicar un rol", dup.status === 201 && dup.json.role.capabilities.length === byKey("support").capabilities.length);
ok("eliminar el rol duplicado (sin personas)", (await owner(`/api/settings/roles/${dup.json.role.id}`, { method: "DELETE" })).status === 200);
// un administrador no nombra administradores ni cambia a otro admin
const admEmail = `adm.${RUN}@test.dev`;
await owner(`/api/admin/clients/${await orgIdOf(owner)}/members`, { method: "POST", body: b({ name: `Rol admin ${RUN}`, email: admEmail, password: PW }) });
const team2 = (await owner("/api/settings/team")).json;
const admMember = team2.members.find((m) => m.email === admEmail);
ok("el propietario nombra administrador", (await owner("/api/settings/roles/assign", { method: "POST", body: b({ memberId: admMember.id, roleId: byKey("admin").id }) })).status === 200);
const adm = session();
await login(adm, admEmail, PW);
ok("el administrador SÍ ve Roles y permisos", (await adm("/api/settings/roles")).status === 200);
ok("el administrador NO nombra administradores (403)", (await adm("/api/settings/roles/assign", { method: "POST", body: b({ memberId: people.user.member.id, roleId: byKey("admin").id }) })).status === 403);
const admSelf = team2.members.find((m) => m.email === admEmail);
ok("el administrador no se quita su propio acceso a Roles (409)", (await adm("/api/settings/roles/assign", { method: "POST", body: b({ memberId: admSelf.id, roleId: byKey("user").id }) })).status === 409);

console.log("== Auditoría ==");
const audit = (await owner("/api/settings/audit-log")).json;
const actions = JSON.stringify(audit);
ok("quedan registrados los cambios de rol y de permisos", ["role.updated", "role.created", "team_member.role_changed", "role.deleted"].every((a) => actions.includes(a)));

console.log("== UI ==");
const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const addCookies = (ctx, jar) =>
  ctx.addCookies(jar.cookie().split("; ").filter(Boolean).map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE }; }));
const octx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
await addCookies(octx, owner);
const op = await octx.newPage();
const errs = [];
op.on("pageerror", (e) => errs.push(e.message));
await op.goto(BASE + "/settings/roles", { waitUntil: "load" });
await op.addStyleTag({ content: "nextjs-portal{display:none!important}" });
// La tarjeta «Roles y permisos» es plegable: si aún no se ven los roles se abre.
await op.getByRole("heading", { name: /Roles y permisos/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
if (!(await op.getByRole("tab", { name: /Manager/ }).isVisible().catch(() => false))) {
  await op.getByText("Roles y permisos", { exact: true }).first().click().catch(() => {});
}
await op.getByRole("tab", { name: /Manager/ }).waitFor({ timeout: 30000 });
await op.getByRole("tab", { name: /Manager/ }).click();
ok("Roles: se ve el resumen «Puede hacer» del Manager", (await op.getByLabel("Resumen de lo que puede hacer").getByText("Emitir facturas").count()) > 0);
await op.getByRole("tab", { name: /Usuario/ }).click();
ok("Roles: Usuario muestra «Solo consulta»", (await op.getByLabel("Resumen de lo que puede hacer").getByText("Solo consulta").count()) > 0);
await op.getByRole("tab", { name: /Soporte/ }).click();
await op.screenshot({ path: `${OUT}/roles-permisos.png`, fullPage: true });
await op.getByRole("tab", { name: /Propietario/ }).click();
ok("Roles: el Propietario aparece bloqueado (no editable)", await op.getByLabel("Nombre del rol").isDisabled());
await op.goto(BASE + "/equipo/miembros", { waitUntil: "load" });
await op.getByLabel(`Rol de Rol support ${RUN}`).waitFor({ timeout: 30000 }).catch(() => {});
ok("Miembros: el rol se asigna con un selector", (await op.getByLabel(`Rol de Rol support ${RUN}`).count()) > 0);

const sctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
await addCookies(sctx, people.support.api);
const sp = await sctx.newPage();
await sp.goto(BASE + "/inbox", { waitUntil: "load" });
await sp.getByRole("navigation", { name: "Menú principal" }).waitFor({ timeout: 30000 });
const nav = await sp.getByRole("navigation", { name: "Menú principal" }).innerText();
ok("Soporte ve Conversaciones y Seguimiento (Tareas) en el menú", /Conversaciones/i.test(nav) && /Seguimiento/i.test(nav));
ok("Soporte NO ve Pipeline, Agente ni Ajustes en el menú", !/Pipeline/i.test(nav) && !/Agente/i.test(nav) && !/Ajustes/i.test(nav), nav.replace(/\n/g, " | "));
await sp.screenshot({ path: `${OUT}/roles-menu-soporte.png` });
const uctx = await br.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX", reducedMotion: "reduce" });
await addCookies(uctx, people.user.api);
const up = await uctx.newPage();
await up.goto(BASE + "/pipeline", { waitUntil: "load" });
await up.getByRole("heading", { name: /Pipeline|Embudo/i }).first().waitFor({ timeout: 30000 }).catch(() => {});
ok("Usuario (solo consulta) abre el Pipeline", /pipeline/.test(up.url()));
ok("sin scroll horizontal en móvil", await up.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
ok("errores de página: 0", errs.length === 0, errs.join("|"));
await br.close();
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
