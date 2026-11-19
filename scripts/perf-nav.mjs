/**
 * Medición de navegación entre secciones (rendimiento). Mide, por ruta, el tiempo desde el clic en el
 * menú hasta que la URL cambia y hasta que aparece contenido, y la duración de cada petición.
 * Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/perf-nav.mjs [--cpu N] [rutas…]
 */
import { chromium } from "playwright";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL, PASS = process.env.E2E_PASSWORD;
const cpuI = process.argv.indexOf("--cpu");
const CPU = cpuI > 0 ? Number(process.argv[cpuI + 1]) : 1;
const latI = process.argv.indexOf("--lat");
const LAT = latI > 0 ? Number(process.argv[latI + 1]) : 0;
const routes = process.argv.slice(2).filter((a, i, arr) => a.startsWith("/") && arr[i - 1] !== "--cpu" && arr[i - 1] !== "--lat");
const targets = routes.length ? routes : ["/contacts", "/tasks", "/reports", "/agent", "/team-chat", "/inbox", "/pipeline", "/tickets", "/dashboard", "/bookings", "/atiendelo", "/ayudame"];
const br = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX" });
await ctx.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: EMAIL, password: PASS }, headers: { origin: BASE, "content-type": "application/json" } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
if (LAT > 0) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: LAT, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 });
await page.goto(BASE + "/dashboard", { waitUntil: "load" });
await page.getByRole("navigation", { name: "Menú principal" }).waitFor();
await page.waitForTimeout(2500);
const reqs = [];
page.on("requestfinished", async (r) => { const t = r.timing(); reqs.push({ u: new URL(r.url()).pathname + (r.url().includes("_rsc") ? "[rsc]" : ""), ms: Math.round(t.responseEnd) }); });
console.log(`CPU x${CPU}  latencia ${LAT}ms`);
for (const path of targets) {
  reqs.length = 0;
  const link = page.getByRole("navigation", { name: "Menú principal" }).locator(`a[href="${path}"]`).first();
  if (!(await link.count())) { console.log(path.padEnd(14), "sin enlace en el menú"); continue; }
  // abrir su sección si está plegada (panel inert) y esperar a que termine la animación
  const panel = link.locator("xpath=ancestor::div[starts-with(@id,'nav-sec-')]");
  if (await panel.count()) {
    const id = await panel.getAttribute("id");
    if ((await panel.getAttribute("inert")) !== null) { await page.locator(`button[aria-controls="${id}"]`).click(); await page.waitForTimeout(400); }
  }
  await page.evaluate(() => { window.__t0 = performance.now(); });
  const t0 = Date.now();
  await link.click();
  await page.waitForURL(new RegExp(path.replace("/", "\\/") + "$"), { timeout: 20000 });
  const tUrl = Date.now() - t0;
  // contenido: primer h2/h3 o texto de la página
  // «estructura»: lo primero que se pinta (esqueleto o página); «listo»: ya sin esqueleto (aria-busy).
  await page.waitForFunction(() => document.querySelector("main h2, main h1, main [role=heading], main [aria-busy=true]") !== null, null, { timeout: 20000 });
  const tStruct = Date.now() - t0;
  await page.waitForFunction(() => document.querySelector("main [aria-busy=true]") === null && document.querySelector("main h2, main h1, main [role=heading]") !== null, null, { timeout: 20000 });
  const tContent = Date.now() - t0;
  // (no hay «networkidle»: la conexión SSE /api/events siempre está abierta)
  await page.waitForTimeout(800);
  const tIdle = Date.now() - t0 - 800;
  const slow = reqs.filter((r) => r.ms > 0).sort((a, b) => b.ms - a.ms).slice(0, 3).map((r) => `${r.u} ${r.ms}ms`).join(" · ");
  console.log(path.padEnd(14), `URL ${String(tUrl).padStart(5)}ms  estructura ${String(tStruct).padStart(5)}ms  listo ${String(tContent).padStart(5)}ms  idle ${String(tIdle).padStart(5)}ms  | ${reqs.length} req | ${slow}`);
  await page.waitForTimeout(500);
}
const long = await page.evaluate(() => new Promise((res) => { const l = []; const o = new PerformanceObserver((list) => l.push(...list.getEntries().map((e) => Math.round(e.duration)))); try { o.observe({ type: "longtask", buffered: true }); } catch {} setTimeout(() => res(l), 3000); }));
console.log("tareas largas en reposo (3 s):", long.length, long.join(","));
const es = await page.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/events")).length);
console.log("conexiones /api/events vistas por el navegador:", es);
await br.close();
