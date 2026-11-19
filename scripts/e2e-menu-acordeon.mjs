/**
 * Self-test E2E — menú lateral. App con un negocio con plan.
 *
 * El menú YA NO es un acordeón (#528): es una lista PLANA de secciones, sin encabezados desplegables; cada sección es UN
 * ítem y sus pantallas viven como pestañas (`/comunicacion/*`, `/comercial/*`…). El nombre del archivo se conserva por
 * historia; lo que se vigila hoy es esa lista plana: nada plegable, solo el ítem de la ruta queda activo, atrás/adelante
 * y recargar lo siguen, y el cajón móvil abre con la hamburguesa.
 *
 * Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-menu-acordeon.mjs [carpeta-capturas]
 */
import { chromium } from "playwright";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const OUT = process.argv[2] ?? ".";
let fails = 0;
const ok = (n, c, x = "") => { console.log(c ? "  ✓" : "  ✗", n, c ? "" : x); if (!c) fails++; };
const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
const r = await ctx.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: EMAIL, password: PASS }, headers: { origin: BASE, "content-type": "application/json" } });
ok("sesión", r.ok());
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
const nav = () => page.getByRole("navigation", { name: "Menú principal" });
const activos = async () => (await nav().locator("a[aria-current=page]").all()).length
  ? await Promise.all((await nav().locator("a[aria-current=page]").all()).map(async (a) => (await a.innerText()).split("\n")[0].trim()))
  : [];
const go = async (p) => { await page.goto(BASE + p, { waitUntil: "load" }); await nav().waitFor({ timeout: 30000 }); await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }); };

console.log("== Lista plana ==");
await go("/comunicacion/bandeja");
ok("sin encabezados desplegables (nada con aria-expanded)", (await nav().locator("button[aria-expanded]").count()) === 0);
const items = (await nav().getByRole("link").allInnerTexts()).map((t) => t.split("\n")[0].trim().toLowerCase());
for (const esperado of ["dashboard", "conversaciones", "seguimiento", "recibos", "asistente", "conexiones", "ajustes", "usuarios", "mi perfil"]) {
  ok(`el menú trae «${esperado}»`, items.some((t) => t.startsWith(esperado)), items.join("|"));
}
let a = await activos();
ok("en la Bandeja solo queda activo «Conversaciones»", a.length === 1 && /^conversaciones/i.test(a[0]), JSON.stringify(a));

console.log("== Seguir la ruta ==");
await nav().getByRole("link", { name: /Seguimiento/ }).first().click();
await page.waitForURL(/\/comercial/);
a = await activos();
ok("al entrar a Seguimiento solo ese ítem queda activo", a.length === 1 && /^seguimiento/i.test(a[0]), JSON.stringify(a));
await go("/comercial/tareas");
a = await activos();
ok("una pestaña de la sección (Tareas) mantiene activa a Seguimiento", a.length === 1 && /^seguimiento/i.test(a[0]), JSON.stringify(a));
await go("/comunicacion/bandeja");
await nav().getByRole("link", { name: /Seguimiento/ }).first().click();
await page.waitForURL(/\/comercial/);
await page.goBack();
await page.waitForURL(/\/comunicacion/);
a = await activos();
ok("botón atrás: el menú vuelve a seguir la ruta (Conversaciones)", a.length === 1 && /^conversaciones/i.test(a[0]), JSON.stringify(a));
await page.goForward();
await page.waitForURL(/\/comercial/);
a = await activos();
ok("botón adelante: sigue la ruta (Seguimiento)", a.length === 1 && /^seguimiento/i.test(a[0]), JSON.stringify(a));
await page.reload({ waitUntil: "load" });
await nav().waitFor();
a = await activos();
ok("recargar: sigue activo solo Seguimiento", a.length === 1 && /^seguimiento/i.test(a[0]), JSON.stringify(a));
await go("/comercial");
ok("Dashboard sigue suelto arriba", (await nav().getByRole("link", { name: "Dashboard" }).count()) === 1);
const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^nav/i.test(k)));
ok("el menú no guarda estado en localStorage", keys.length === 0, keys.join(","));

console.log("== Móvil (cajón) ==");
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(BASE + "/comercial/tareas", { waitUntil: "load" });
await page.getByRole("button", { name: "Abrir el menú" }).click();
await nav().waitFor();
await page.waitForTimeout(800); // el cajón se desliza al abrir
a = await activos();
ok("cajón móvil: queda activa la sección de la ruta", a.length === 1 && /^seguimiento/i.test(a[0]), JSON.stringify(a));
await page.screenshot({ path: `${OUT}/menu-plano-movil.png` });
ok("errores de página: 0", errs.length === 0, errs.join("|"));
await br.close();
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
