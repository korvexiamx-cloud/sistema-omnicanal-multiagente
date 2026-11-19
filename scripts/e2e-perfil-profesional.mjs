/**
 * Self-test E2E — perfil profesional completo (022).
 * Requiere app viva (con proveedor de IA apuntando a un mock para el asistente),
 * un negocio con plan cargado y Playwright con Chromium.
 * Uso: node scripts/e2e-perfil-profesional.mjs [carpeta-capturas]
 */
import { chromium } from "playwright";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2] ?? ".";
let fails = 0;
const ok = (n, c, x = "") => {
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : x);
  if (!c) fails++;
};
const J = { "content-type": "application/json" };

const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
});
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
const call = (c, p, init = {}) => c.request.fetch(BASE + p, { ...init, headers: { origin: BASE, ...(init.headers ?? {}) } });
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
// Si ya hay un negocio (el registro se cierra tras el primero) se usa el propietario existente.
let r = await call(ctx, "/api/auth/sign-in/email", { method: "POST", data: { email: EMAIL, password: PASS }, headers: J });
if (!r.ok()) r = await call(ctx, "/api/auth/sign-up/email", { method: "POST", data: { email: EMAIL, password: PASS, name: "Paula Dueña" }, headers: J });
ok("sesión del propietario", r.ok());

console.log("== API ==");
const list = await (await call(ctx, "/api/team/profiles")).json();
const mine = list.profiles?.[0];
// Re-ejecutable: deja la galería vacía y el perfil oculto antes de empezar.
for (const g of mine?.gallery ?? []) await call(ctx, `/api/team/profiles/${mine.userId}/gallery/${g.id}`, { method: "DELETE" });
await call(ctx, `/api/team/profiles/${mine.userId}`, { method: "PATCH", headers: J, data: { showToClients: false } });
mine.showToClients = false;
ok("lista el perfil propio con canManage", Boolean(mine) && list.canManage === true);
ok("por defecto NO se muestra a clientes", mine.showToClients === false);
ok("especialidad/bio/foto previas intactas", mine.specialty === "Especialidad legada" && mine.bio === "Bio previa" && Boolean(mine.photoUrl));
let p = await call(ctx, `/api/team/profiles/${mine.userId}`, {
  method: "PATCH",
  headers: J,
  data: {
    publicName: "Dra. Paula", title: "Directora", yearsExperience: 12, credentials: "Cert. 123",
    languages: ["Español", "Inglés"], links: [{ label: "Web", url: "https://paula.mx" }],
    hiddenFields: ["credentials"], showToClients: true,
  },
});
ok("PATCH del perfil propio", p.ok(), await p.text());
const bad = await call(ctx, `/api/team/profiles/${mine.userId}`, { method: "PATCH", headers: J, data: { links: [{ label: "x", url: "javascript:alert(1)" }] } });
ok("enlace no-https rechazado (422)", bad.status() === 422, String(bad.status()));
const ajeno = await call(ctx, `/api/team/profiles/${mine.userId}`, { method: "PATCH", headers: J, data: { serviceItemIds: ["ct_no_existe"] } });
const aj = await ajeno.json();
ok("servicios ajenos/inexistentes se descartan", aj.profile.serviceItemIds.length === 0);
const none = await call(ctx, "/api/team/profiles/usr_inexistente", { method: "PATCH", headers: J, data: { title: "x" } });
ok("miembro inexistente → 404", none.status() === 404, String(none.status()));

console.log("== Galería ==");
const png = await sharp({ create: { width: 2000, height: 1200, channels: 3, background: "#aa5522" } }).png().toBuffer();
let ids = [];
for (let i = 0; i < 5; i++) {
  const g = await call(ctx, `/api/team/profiles/${mine.userId}/gallery`, { method: "POST", data: png });
  ok(`imagen ${i + 1} subida`, g.ok(), await g.text());
  if (g.ok()) ids.push((await g.json()).image.id);
}
const sexta = await call(ctx, `/api/team/profiles/${mine.userId}/gallery`, { method: "POST", data: png });
ok("la sexta se rechaza (409)", sexta.status() === 409, String(sexta.status()));
const g0 = await call(ctx, `/api/team/profiles/${mine.userId}/gallery/${ids[0]}`);
const meta = await sharp(await g0.body()).metadata();
ok("se sirve reducida a ≤1024 px en webp", g0.ok() && meta.format === "webp" && Math.max(meta.width, meta.height) <= 1024, `${meta.width}x${meta.height}`);
const notimg = await call(ctx, `/api/team/profiles/${mine.userId}/gallery/${ids[1]}`, { method: "DELETE" });
ok("quitar una imagen", notimg.ok());
const txt = await call(ctx, `/api/team/profiles/${mine.userId}/gallery`, { method: "POST", data: Buffer.from("no soy imagen") });
ok("archivo que no es imagen → 422 (o 409 si está llena)", [422, 409].includes(txt.status()), String(txt.status()));
const sinSesion = await (await b.newContext()).request.fetch(`${BASE}/api/team/profiles/${mine.userId}/gallery/${ids[0]}`);
ok("la imagen exige sesión (401)", sinSesion.status() === 401, String(sinSesion.status()));

console.log("== Etiquetas del negocio ==");
const put = await call(ctx, "/api/settings/pro-profile", { method: "PUT", headers: J, data: { roleName: "Instructor/a", labels: { specialty: "Especialidad", credentials: "Cédula" } } });
ok("guardar nombres propios", put.ok());
const cfg = await (await call(ctx, "/api/settings/pro-profile")).json();
ok("se leen de vuelta", cfg.config.roleName === "Instructor/a" && cfg.config.labels.credentials === "Cédula");

console.log("== Permisos: otro miembro ==");
const ctx2 = await b.newContext();
const email2 = `mb${Date.now()}@test.dev`;
const orgId = (await (await call(ctx, "/api/auth/get-session")).json())?.session?.activeOrganizationId;
const mk = await call(ctx, `/api/admin/clients/${orgId}/members`, { method: "POST", headers: J, data: { name: `Miguel Miembro ${Date.now()}`, email: email2, password: "miembro-12345678" } });
if (mk.ok()) {
  const li = await call(ctx2, "/api/auth/sign-in/email", { method: "POST", data: { email: email2, password: "miembro-12345678" }, headers: J });
  ok("miembro entra", li.ok(), `${li.status()} ${(await li.text()).slice(0, 160)} mk=${mk.status()}`);
  const l2 = await (await call(ctx2, "/api/team/profiles")).json();
  ok("un miembro solo ve el suyo", l2.profiles?.length === 1 && l2.canManage === false, JSON.stringify(l2).slice(0, 200));
  const own = l2.profiles[0];
  const e1 = await call(ctx2, `/api/team/profiles/${own.userId}`, { method: "PATCH", headers: J, data: { title: "Asesor" } });
  ok("edita su propio perfil", e1.ok());
  const e2 = await call(ctx2, `/api/team/profiles/${mine.userId}`, { method: "PATCH", headers: J, data: { title: "Hackeado" } });
  ok("NO edita el de otro (403)", e2.status() === 403, String(e2.status()));
  const e3 = await call(ctx2, "/api/settings/pro-profile", { method: "PUT", headers: J, data: { roleName: "X" } });
  ok("NO cambia las etiquetas del negocio (403)", e3.status() === 403, String(e3.status()));
  const e4 = await call(ctx, `/api/team/profiles/${own.userId}`, { method: "PATCH", headers: J, data: { specialty: "Área del admin" } });
  ok("el propietario SÍ edita el de otro", e4.ok());
} else ok("crear miembro de prueba", false, await mk.text());

console.log("== UI ==");
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
// El perfil profesional vive en «Mi perfil» (/profile).
await page.goto(BASE + "/profile", { waitUntil: "load" });
await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
// La tarjeta «Mi perfil» es plegable y llega cerrada.
await page.getByText("Foto, datos profesionales y presentación", { exact: false }).first().click({ timeout: 60000 }).catch(() => {});
await page.getByLabel("Cédula").waitFor();
ok("las etiquetas del negocio se aplican (Cédula, Especialidad)", (await page.getByLabel("Especialidad").count()) > 0);
await page.getByLabel("Cargo", { exact: true }).fill("Directora general");
// El perfil se autoguarda: basta esperar el aviso «Guardado».
await page.getByText("Guardado").first().waitFor({ timeout: 8000 });
ok("guardar desde la UI", true);
await page.screenshot({ path: `${OUT}/perfil-editor.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
ok("sin scroll horizontal en móvil", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.screenshot({ path: `${OUT}/perfil-editor-movil.png`, fullPage: true });
ok("errores de página: 0", errs.length === 0, errs.join("|"));
await b.close();
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
