/**
 * E2E de los CAMPOS TIPADOS del Catálogo (fechas con calendario, montos, medidas, listas, sí/no).
 *
 * Contra la app REAL con mocks (CATALOGO=on, WA_MOCK_ENABLED=true): crea artículos por la pantalla «Nuevo artículo»
 * con Playwright (calendario nativo), por la API (validación 422 y moneda), comprueba la ficha/vista previa con las
 * fechas formateadas y que un artículo guardado con texto libre antiguo se abre con «Valor anterior» y no pierde nada.
 *
 * Uso: app viva (next dev) y BD migrada:
 *   node --env-file=.env scripts/e2e-catalogo-campos.mjs            # headless
 *   SHOTS=/ruta/capturas node --env-file=.env scripts/e2e-catalogo-campos.mjs   # además guarda capturas
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "e2e@crm.test";
const PASS = process.env.E2E_PASSWORD ?? "password-e2e-123";
const SHOTS = process.env.SHOTS ?? "";
const RUN = Date.now().toString(36);
const b = (o) => JSON.stringify(o);

let failures = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

let cookie = "";
async function api(path, opts = {}) {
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
}
const psql = (sql) => execFileSync("psql", [process.env.DATABASE_URL, "-At", "-c", sql], { encoding: "utf8" }).trim();

if (SHOTS) mkdirSync(SHOTS, { recursive: true });

console.log("== Setup ==");
let li = await api("/api/auth/sign-in/email", { method: "POST", body: b({ email: EMAIL, password: PASS }) });
if (!li.res.ok) li = await api("/api/auth/sign-up/email", { method: "POST", body: b({ email: EMAIL, password: PASS, name: "Operador E2E" }) });
ok("sesión del operador", li.res.ok);
const list = async () => (await api("/api/catalog")).json?.items ?? [];

console.log("\n== API: validación por tipo (422 en español) y formato canónico ==");
const create = (o) => api("/api/catalog", { method: "POST", body: b({ name: `E2E ${RUN} ${Math.random().toString(36).slice(2, 7)}`, ...o }) });
const bad1 = await create({ kind: "viaje", attributes: { fecha_salida: "15 de diciembre" } });
ok("fecha en texto libre sin año -> 422 con mensaje", bad1.status === 422 && /Fecha de salida/.test(bad1.json?.error?.message ?? ""), b(bad1.json));
const bad2 = await create({ kind: "viaje", attributes: { fecha_salida: "2027-12-20", fecha_regreso: "2027-12-15" } });
ok("regreso antes de la salida -> 422", bad2.status === 422 && /anterior/.test(bad2.json?.error?.message ?? ""), b(bad2.json));
const bad3 = await create({ kind: "viaje", attributes: { fecha_salida: "2027-02-30" } });
ok("30 de febrero -> 422", bad3.status === 422);
const bad4 = await create({ kind: "vehiculo", attributes: { kilometraje: "-5 km", anio: "1700" } });
ok("kilometraje negativo y año fuera de rango -> 422", bad4.status === 422, b(bad4.json));
const bad5 = await create({ kind: "inmueble", attributes: { mantenimiento: "1200 XYZ" } });
ok("moneda no soportada -> 422", bad5.status === 422);
const good = await create({
  kind: "viaje",
  priceCents: 1500000,
  currency: "USD",
  attributes: { destino: "Cancún", fecha_salida: "15/12/2027", fecha_regreso: "2027-12-20", duracion: "5 días: 4 noches", transporte: "avión; autobús", incluye: "Vuelo, hotel y traslados" },
});
ok("viaje válido -> 201", good.status === 201, b(good.json));
const gAttr = good.json?.item?.attributes ?? {};
ok("fecha normalizada a ISO", gAttr.fecha_salida === "2027-12-15" && gAttr.fecha_regreso === "2027-12-20", b(gAttr));
ok("listas con «; » y opciones canónicas", gAttr.transporte === "Avión; Autobús" && gAttr.incluye === "Vuelo; hotel y traslados", b(gAttr));
ok("moneda USD (no solo MXN/USD: COP también)", (await create({ kind: "producto", priceCents: 5000000, currency: "COP" })).status === 201);
const veh = await create({ kind: "vehiculo", attributes: { marca: "Marca A", anio: "2022", kilometraje: "45,000 km", transmision: "automatica", financiamiento: "Sí, hasta 60 meses" } });
ok("vehículo con año, km, select y sí/no", veh.status === 201 && veh.json?.item?.attributes?.kilometraje === "45000 km" && veh.json.item.attributes.transmision === "Automática" && veh.json.item.attributes.financiamiento === "Sí: hasta 60 meses", b(veh.json?.item?.attributes));
const agenda = await create({ kind: "servicio", bookable: false, attributes: { duracion: "45 min" } });
ok("duración «45 min» (agenda) se guarda como «45 minutos»", agenda.json?.item?.attributes?.duracion === "45 minutos", b(agenda.json?.item?.attributes));

console.log("\n== Ficha (vista previa) con valores formateados ==");
const prev = await api(`/api/catalog/${good.json.item.id}/preview?channel=whatsapp`);
const txt = b(prev.json);
ok("«Fecha de salida: 15 de diciembre de 2027» en la ficha", txt.includes("Fecha de salida: 15 de diciembre de 2027"), txt.slice(0, 300));
ok("regreso, transporte y duración legibles", txt.includes("20 de diciembre de 2027") && txt.includes("Avión, Autobús") && txt.includes("5 días (4 noches)"));
ok("precio en la moneda del artículo", /USD/.test(txt), txt.slice(0, 200));
const old = await create({ kind: "evento", attributes: { fecha: "2025-01-10" } });
const prevOld = b((await api(`/api/catalog/${old.json.item.id}/preview?channel=whatsapp`)).json);
ok("un evento con fecha pasada lo dice en la ficha", prevOld.includes("ya pasó") && prevOld.includes("(fecha pasada)"), prevOld.slice(0, 300));

console.log("\n== Artículo guardado con texto libre antiguo ==");
const ORG = good.json.item.organizationId;
const legacyId = `cat_e2e_${RUN}`;
psql(
  `insert into catalog_item(id, organization_id, kind, name, price_cents, currency, attributes) values ('${legacyId}', '${ORG}', 'viaje', 'Viaje antiguo ${RUN}', 900000, 'MXN', '{"destino":"Cancún","fecha_salida":"15 de diciembre","duracion":"5 días / 4 noches","transporte":"avión / autobús"}')`
);
const resave = await api(`/api/catalog/${legacyId}`, {
  method: "PATCH",
  body: b({ attributes: { destino: "Cancún", fecha_salida: "15 de diciembre", duracion: "5 días / 4 noches", transporte: "avión / autobús", incluye: "Hotel" } }),
});
ok("guardar sin tocar lo antiguo -> 200 y se conserva tal cual", resave.status === 200 && resave.json?.item?.attributes?.fecha_salida === "15 de diciembre" && resave.json.item.attributes.transporte === "avión / autobús", b(resave.json));
const retouch = await api(`/api/catalog/${legacyId}`, { method: "PATCH", body: b({ attributes: { fecha_salida: "mañana" } }) });
ok("cambiar el campo a otro texto libre -> 422", retouch.status === 422);

console.log("\n== Pantalla «Nuevo artículo» (Playwright, calendario nativo) ==");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 2600 }, locale: "es-MX" });
await ctx.addCookies(
  cookie.split("; ").filter(Boolean).map((c) => {
    const i = c.indexOf("=");
    return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE };
  })
);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${BASE}/negocio/catalogo`, { waitUntil: "domcontentloaded" });
await page.getByRole("tab", { name: /Nuevo artículo/ }).click();
ok("formulario «Nuevo artículo» abierto", await page.getByRole("heading", { name: "Nuevo artículo" }).isVisible());

// La pantalla scrollea dentro de un contenedor: se captura la caja «Detalles de …» (los campos tipados) completa.
const shot = async (name) => {
  if (!SHOTS) return;
  const box = page.getByText(/^Detalles de /).first().locator("xpath=ancestor::div[contains(@class,'bg-subtle')][1]");
  await box.scrollIntoViewIfNeeded();
  await box.screenshot({ path: `${SHOTS}/${name}.png` });
};

for (const [label, key] of [["Vehículos", "vehiculo"], ["Inmuebles", "inmueble"], ["Eventos", "evento"], ["Hospedaje", "hospedaje"]]) {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  await page.waitForTimeout(250);
  const dates = await page.locator('input[type="date"]').count();
  const times = await page.locator('input[type="time"]').count();
  const selects = await page.locator("select").count();
  if (key === "vehiculo") ok("vehículo: selects de transmisión/combustible y unidad km/mi", (await page.locator('select[aria-label="Unidad de Kilometraje"]').count()) === 1 && selects >= 4);
  if (key === "inmueble") ok("inmueble: unidad m²/ft²/ha y moneda en el mantenimiento", (await page.locator('select[aria-label="Unidad de Área construida"]').count()) === 1 && (await page.locator('select[aria-label="Moneda de Cuota de mantenimiento"]').count()) === 1);
  if (key === "evento") ok("evento: 2 calendarios y hora", dates === 2 && times >= 1, `dates=${dates} times=${times}`);
  if (key === "hospedaje") ok("hospedaje: 2 calendarios y horas de entrada/salida", dates === 2 && times >= 2, `dates=${dates} times=${times}`);
  await shot(key);
}

await page.getByRole("button", { name: "Viajes", exact: true }).first().click();
await page.waitForTimeout(250);
await shot("viaje");
const name = `Viaje UI ${RUN}`;
await page.getByLabel("Nombre", { exact: false }).first().fill(name);
const salida = page.locator("#catalog-attr-fecha_salida");
const regreso = page.locator("#catalog-attr-fecha_regreso");
ok("las fechas son calendarios nativos", (await salida.getAttribute("type")) === "date" && (await regreso.getAttribute("type")) === "date");
// Calendario nativo: se teclea por segmentos día/mes/año (es-MX) como lo haría una persona.
// (El Chromium sin interfaz usa el orden mes/día/año; en un navegador normal el orden es el del idioma de la persona.)
await salida.click({ position: { x: 6, y: 8 } });
await page.keyboard.type("12152027");
ok("calendario nativo: 15 de diciembre de 2027 queda como 2027-12-15", (await salida.inputValue()) === "2027-12-15", await salida.inputValue());
ok("«regreso» no admite fechas anteriores a la salida (min)", (await regreso.getAttribute("min")) === "2027-12-15");
await regreso.fill("2027-12-10");
ok("regreso anterior -> error en línea", await page.getByText(/no puede ser anterior/).first().isVisible());
await shot("viaje-error");
await regreso.fill("2027-12-20");
await page.locator("#catalog-attr-destino").fill("Cancún");
await page.getByRole("button", { name: "Avión", exact: true }).click();
await page.locator("#catalog-attr-duracion").fill("5");
await page.locator('select[aria-label="Unidad de Duración"]').selectOption({ label: "noches" });
await page.locator("#catalog-attr-incluye").fill("Vuelo");
await page.keyboard.press("Enter");
await page.locator("#catalog-price").fill("15000");
await shot("viaje-lleno");
await page.getByRole("button", { name: /Agregar artículo/ }).click();
await page.waitForTimeout(1500);
const created = (await list()).find((i) => i.name === name);
ok("artículo creado por la pantalla", !!created);
const ca = created?.attributes ?? {};
ok("guardó ISO, opción, duración con unidad y lista", ca.fecha_salida === "2027-12-15" && ca.fecha_regreso === "2027-12-20" && ca.transporte === "Avión" && ca.duracion === "5 noches" && ca.incluye === "Vuelo", b(ca));

console.log("\n== Editar un artículo antiguo: «Valor anterior» y nada se pierde ==");
await page.goto(`${BASE}/negocio/catalogo`, { waitUntil: "domcontentloaded" });
const row = page.locator(`#catalog-item-${legacyId}`);
await row.waitFor({ timeout: 30000 });
await row.getByRole("button", { name: "Editar" }).click();
ok("se muestra «Valor anterior: 15 de diciembre»", await row.getByText("Valor anterior:").first().isVisible() && (await row.innerText()).includes("15 de diciembre"));
ok("el calendario queda vacío para elegir la nueva", (await row.locator("#edit-" + legacyId + "-fecha_salida").inputValue()) === "");
if (SHOTS) await row.screenshot({ path: `${SHOTS}/viaje-antiguo-editar.png` });
await row.getByRole("button", { name: "Guardar cambios" }).click();
await page.waitForTimeout(1200);
ok("guardar sin tocar conserva el texto libre", (await list()).find((i) => i.id === legacyId)?.attributes?.fecha_salida === "15 de diciembre");
await row.getByRole("button", { name: "Editar" }).click();
await row.locator("#edit-" + legacyId + "-fecha_salida").fill("2027-12-15");
await row.getByRole("button", { name: "Guardar cambios" }).click();
await page.waitForTimeout(1200);
ok("al elegir la fecha en el calendario se guarda ISO", (await list()).find((i) => i.id === legacyId)?.attributes?.fecha_salida === "2027-12-15");

ok("sin errores de JavaScript en la página", errors.length === 0, errors.join(" | ").slice(0, 300));
await browser.close();
psql(`delete from catalog_item where name like 'E2E ${RUN}%' or name like 'Viaje UI ${RUN}%' or name like 'Viaje antiguo ${RUN}%'`);

console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en verde");
process.exit(failures ? 1 : 0);
