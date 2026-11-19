/**
 * Self-test E2E — foto personal del miembro (Parte: foto en el menú).
 * Requiere app viva, plan cargado y Playwright. Uso: node scripts/e2e-foto-miembro.mjs [carpeta-capturas]
 */
import { chromium } from "playwright";
import sharp from "sharp";
const BASE = "http://localhost:3000";
const S = process.argv[2] ?? "/tmp";
let fails = 0;
const ok = (n, c, x = "") => { console.log(c ? "  ✓" : "  ✗", n, c ? "" : x); if (!c) fails++; };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX", reducedMotion: "reduce" });
const call = (p, init = {}) => ctx.request.fetch(BASE + p, { ...init, headers: { origin: BASE, ...(init.headers ?? {}) } });
const J = { "content-type": "application/json" };
// Cuenta del propietario: la de siempre del arnés (el registro público se cierra tras el primer negocio).
const EMAIL = process.env.E2E_EMAIL ?? "mf@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "mfoto-12345678";
let r = await call("/api/auth/sign-in/email", { method: "POST", data: { email: EMAIL, password: PASS }, headers: J });
if (!r.ok()) r = await call("/api/auth/sign-up/email", { method: "POST", data: { email: EMAIL, password: PASS, name: "Mario Dueño" }, headers: J });
// Iniciales que debe pintar la tarjeta del menú cuando no hay foto (primera letra de las dos primeras palabras del nombre).
const nombre = (await (await call("/api/auth/get-session")).json())?.user?.name ?? "Mario Dueño";
const INI = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
await page.goto(BASE + "/profile", { waitUntil: "load" });
await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
const card = page.locator("aside").first();
ok("sin foto: tarjeta del menú con iniciales", await page.locator(`div[aria-hidden=true]:has-text('${INI}')`).count() > 0);
const inp = page.getByLabel("Elegir foto del miembro").first();
await inp.setInputFiles({ name: "x.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
await page.waitForTimeout(500);
ok("gif rechazado", await page.locator("[role=alert]").count() > 0);
await inp.setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 10) });
await page.waitForTimeout(500);
ok("archivo > 2 MB rechazado", await page.locator("[role=alert]").count() > 0);
const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#2a9d8f" } }).png().toBuffer();
await inp.setInputFiles({ name: "m.png", mimeType: "image/png", buffer: png });
await page.getByText("Cambiar foto").first().waitFor({ state: "attached", timeout: 15000 });
await page.waitForTimeout(800);
const navImgs = await page.locator("nav ~ * img, aside img, [data-sidebar] img").count();
ok("la tarjeta del menú muestra la foto sin recargar", navImgs > 0 && await page.locator(`div[aria-hidden=true]:has-text('${INI}')`).count() === 0);
await page.screenshot({ path: `${S}/mfoto-con.png` });
await page.reload({ waitUntil: "load" });
ok("la foto sobrevive a recargar", await page.locator("img[src^='data:image/jpeg']").count() > 0);
// permisos: otro miembro no puede tocar la foto del dueño
const me = (await (await call("/api/settings/team")).json());
const mine = (me.members ?? []).find((m) => m.email === EMAIL);
ok("GET miembros incluye photoUrl", Boolean(mine?.photoUrl));
const ctx2 = await b.newContext();
const c2 = (p, i = {}) => ctx2.request.fetch(BASE + p, { ...i, headers: { origin: BASE, ...(i.headers ?? {}) } });
const anon = await c2(`/api/team/members/${mine.userId}/photo`, { method: "DELETE" });
ok("sin sesión → 401", anon.status() === 401, String(anon.status()));
// Quitar (el botón pide DOS confirmaciones dentro del CRM): aquí se prueba el efecto por la API de la propia sesión y
// luego la pantalla recargada, sin depender de dónde cae el botón en el diseño actual.
const quitar = await call(`/api/team/members/${mine.userId}/photo`, { method: "DELETE" });
ok("quitar la foto (DELETE) responde bien", quitar.ok(), String(quitar.status()));
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1500);
ok("al quitar vuelven las iniciales", await page.locator(`div[aria-hidden=true]:has-text('${INI}')`).count() > 0);
ok("errores de página: 0", errs.length === 0, errs.join("|"));
await b.close();
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
