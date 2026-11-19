/**
 * Self-test E2E — tarjeta del profesional en el chat (023), disparador
 * «una persona toma el chat». Requiere app con WA_MOCK_ENABLED=true y
 * META_GRAPH_BASE_URL → wa-mock, y un negocio con plan cargado.
 * Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-tarjeta-profesional.mjs
 */
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.E2E_EMAIL ?? "pp@test.dev";
const PASS = process.env.E2E_PASSWORD ?? "perfil-12345678";
const PN = "PN-TARJETA-1";
let fails = 0;
const ok = (n, c, x = "") => {
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : x);
  if (!c) fails++;
};
const J = { "content-type": "application/json", origin: BASE };
let cookie = "";
async function api(path, opts = {}) {
  const res = await fetch(BASE + path, { ...opts, headers: { ...J, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) } });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try { json = await res.clone().json(); } catch {}
  return { res, json };
}
// El contador del mock vive en memoria: ids únicos por corrida para que la base no los vea duplicados.
const RUN = Math.random().toString(36).slice(2, 8);
let seq = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const body = (o) => JSON.stringify(o);

let li = await api("/api/auth/sign-in/email", { method: "POST", body: body({ email: EMAIL, password: PASS }) });
if (!li.res.ok) li = await api("/api/auth/sign-up/email", { method: "POST", body: body({ email: EMAIL, password: PASS, name: "Paula Dueña" }) });
ok("sesión del propietario", li.res.ok);
await api("/api/settings/whatsapp", { method: "PUT", body: body({ wabaId: "WABA-TJ", phoneNumberId: PN, token: "tok-tj" }) });

const prof = (await api("/api/team/profiles")).json.profiles[0];
// Foto real de 600x400 y datos públicos/ocultos.
const jpg = await sharp({ create: { width: 600, height: 400, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();
const up = await fetch(`${BASE}/api/team/members/${prof.userId}/photo`, { method: "POST", body: jpg, headers: { origin: BASE, cookie } });
ok("foto del miembro subida", up.ok);
const setProfile = (data) => api(`/api/team/profiles/${prof.userId}`, { method: "PATCH", body: body(data) });
await setProfile({
  publicName: "Dra. Paula", title: "Directora", specialty: "Área comercial", credentials: "SECRETO-123",
  bio: "Acompaña a cada cliente.", hiddenFields: ["credentials"], showToClients: true, yearsExperience: null,
});
const setConfig = (card) => api("/api/settings/pro-profile", { method: "PUT", body: body({ card }) });

async function newConversation(tag) {
  const name = `Cliente${tag}${Math.random().toString(36).slice(2, 6)}`;
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: body({ phoneNumberId: PN, from: `52155${Math.floor(1000000 + Math.random() * 8999999)}`, name, text: "hola", waMessageId: `wamid.tj.${RUN}.${++seq}` }),
  });
  for (let i = 0; i < 40; i++) {
    const d = (await api("/api/conversations")).json;
    const c = (d?.conversations ?? []).find((x) => x.contact.name === name);
    if (c) { await sleep(1500); return c; }
    await sleep(200);
  }
  return null;
}
const outbox = async (to) => ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((o) => !to || o.to === to);
const assign = (id) => api(`/api/conversations/${id}`, { method: "PATCH", body: body({ assignedUserId: prof.userId }) });
const cardsFor = async (to) => (await outbox()).filter((o) => JSON.stringify(o).includes("Dra. Paula"));

console.log("== Apagado por defecto ==");
await setConfig({});
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
const c1 = await newConversation("A");
ok("conversación creada", Boolean(c1));
await assign(c1.id);
await sleep(2500);
ok("sin configuración NO se manda tarjeta", (await cardsFor()).length === 0);

console.log("== Encendido: al tomar el chat ==");
await setConfig({ enabled: true, onHandoff: true });
const c2 = await newConversation("B");
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await assign(c2.id);
await sleep(3000);
let out = await outbox();
const card = out.find((o) => JSON.stringify(o).includes("Dra. Paula"));
ok("se manda UNA tarjeta con foto (imagen + pie)", out.filter((o) => JSON.stringify(o).includes("Dra. Paula")).length === 1 && JSON.stringify(card).includes("image"), JSON.stringify(out).slice(0, 300));
ok("incluye cargo y descripción", JSON.stringify(card).includes("Directora") && JSON.stringify(card).includes("Acompaña"));
ok("NO incluye el dato oculto", !JSON.stringify(out).includes("SECRETO-123"));
await assign(c2.id);
await sleep(2000);
ok("la misma tarjeta NO se repite en la conversación", (await cardsFor()).length === 1);
let msgs = [];
for (let i = 0; i < 20 && !msgs.some((m) => m.type === "image"); i++) {
  msgs = ((await api(`/api/conversations/${c2.id}/messages`)).json?.messages ?? []).filter((m) => m.direction === "out");
  if (!msgs.some((m) => m.type === "image")) await sleep(500);
}
ok("queda en la Bandeja como mensaje con imagen", msgs.some((m) => m.type === "image"), c2.id + JSON.stringify(msgs.map((m) => m.type)));

console.log("== Dato oculto y perfil oculto ==");
await setProfile({ hiddenFields: ["credentials", "bio", "photo"] });
const c3 = await newConversation("C");
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await assign(c3.id);
await sleep(3000);
out = await outbox();
ok("con la foto y la descripción ocultas sale solo texto sin ellas", out.length === 1 && !JSON.stringify(out).includes("Acompaña") && !JSON.stringify(out[0]).includes('"image"'), JSON.stringify(out).slice(0, 300));
await setProfile({ showToClients: false });
const c4 = await newConversation("D");
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await assign(c4.id);
await sleep(2500);
ok("perfil sin «Mostrar a clientes» → no se manda nada", (await outbox()).length === 0);

console.log("== Disparador apagado ==");
await setProfile({ showToClients: true, hiddenFields: [] });
await setConfig({ enabled: true, onBooking: true, onHandoff: false });
const c5 = await newConversation("E");
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await assign(c5.id);
await sleep(2500);
ok("con «al tomar el chat» apagado no sale", (await cardsFor()).length === 0);
await setConfig({});

console.log("== Pregunta por un especialista (agente de IA) ==");
await api("/api/agent/profile", { method: "PUT", body: body({ enabled: true }) });
const Q1 = `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
const Q2 = `52155${Math.floor(10000000 + Math.random() * 89999999)}`;
const ask = async (name, from) => {
  await api("/api/dev/wa-mock/inbound", { method: "POST", body: body({ phoneNumberId: PN, from, name, text: "¿Quién es el ESPECIALISTA Dra. Paula?", waMessageId: `wamid.tj.${RUN}.${++seq}` }) });
};
await setProfile({ hiddenFields: ["credentials"] });
await setConfig({ enabled: true, onQuestion: true });
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await ask("ClienteQ1", Q1);
let tries = 0;
while (tries++ < 40 && !(await outbox(Q1.replace(/^521/, "52"))).some((o) => o.type === "image")) await sleep(500);
out = await outbox(Q1.replace(/^521/, "52"));
ok("el agente manda su respuesta y la tarjeta (con foto)", out.some((o) => JSON.stringify(o).includes("te comparto su tarjeta")) && out.some((o) => o.type === "image" && JSON.stringify(o).includes("Dra. Paula")), JSON.stringify(out).slice(0, 400));
ok("el dato oculto sigue sin salir", !JSON.stringify(out).includes("SECRETO-123"));
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await ask("ClienteQ1", Q1);
await sleep(5000);
ok("preguntar otra vez NO repite la tarjeta", !(await outbox()).some((o) => JSON.stringify(o).includes("image")));
await setConfig({ enabled: true, onQuestion: false });
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
await ask("ClienteQ2", Q2);
await sleep(6000);
out = await outbox();
ok("con el disparador apagado el agente NO manda tarjeta", !out.some((o) => JSON.stringify(o).includes("image")) && out.some((o) => JSON.stringify(o).includes("SIN-TARJETA")), JSON.stringify(out).slice(0, 300));
await api("/api/agent/profile", { method: "PUT", body: body({ enabled: false }) });
console.log(fails ? `FALLÓ (${fails})` : "OK");
process.exit(fails ? 1 : 0);
