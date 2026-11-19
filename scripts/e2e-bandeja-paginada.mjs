/**
 * Self-test E2E de comportamiento — Bandeja paginada (filtros, búsqueda,
 * contadores y permisos resueltos en el servidor). Compara el modo paginado
 * de /api/conversations contra el modo clásico (sin `limit`), que devuelve todo.
 *
 * Uso: node --env-file=.env scripts/e2e-bandeja-paginada.mjs
 * Requiere: app corriendo (pnpm dev) con WA_MOCK_ENABLED=true y la BD migrada.
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
let cookie = "";
let failures = 0;
const ok = (name, cond, extra = "") => {
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
};

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
  });
  const sc = res.headers.getSetCookie?.() ?? [];
  if (sc.length) cookie = sc.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { res, json };
}

const creds = { email: "e2e@crm.test", password: "password-e2e-123", name: "Operador E2E" };
let r = await api("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify(creds) });
if (!r.res.ok) r = await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify(creds) });
ok("login", r.res.ok);

console.log("== Datos de prueba ==");
const S = Math.random().toString(36).slice(2, 6).toUpperCase();
await api("/api/settings/whatsapp", { method: "PUT", body: JSON.stringify({ wabaId: "WABA-PAG", phoneNumberId: "PN-PAG-1", token: "tok-pag" }) });
const SUF = String(Math.floor(Math.random() * 9e6) + 1e6);
for (let i = 0; i < 4; i++) {
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({ phoneNumberId: "PN-PAG-1", from: `52155${i}${SUF}`, name: `Paginada${S} ${i}`, text: `hola ${i}`, waMessageId: `wamid.pag.${S}.${i}` }),
  });
}
await new Promise((res) => setTimeout(res, 2500));

const all = (await api("/api/conversations")).json?.conversations ?? [];
const live = all.filter((c) => !c.blocked);
ok("hay conversaciones para comparar", live.length >= 3, `n=${live.length}`);

console.log("== Paginación ==");
const p1 = (await api("/api/conversations?limit=2&offset=0")).json;
ok("página 1 trae 2", p1?.conversations?.length === 2);
ok("hasMore verdadero cuando hay más", p1?.hasMore === (live.length > 2));
const p2 = (await api("/api/conversations?limit=2&offset=2")).json;
const ids = new Set([...(p1?.conversations ?? []), ...(p2?.conversations ?? [])].map((c) => c.id));
ok("las páginas no se repiten", ids.size === (p1?.conversations?.length ?? 0) + (p2?.conversations?.length ?? 0));
const full = (await api("/api/conversations?limit=300")).json;
ok("orden: la primera página es el inicio del listado completo",
  p1?.conversations?.[0]?.id === full?.conversations?.[0]?.id && p1?.conversations?.[1]?.id === full?.conversations?.[1]?.id);
ok("el listado completo coincide con el modo clásico (sin bloqueados)", full?.conversations?.length === live.length,
  `paginado=${full?.conversations?.length} clásico=${live.length}`);

console.log("== Contadores y filtros (contra el cálculo en cliente) ==");
const win = (c) => c.channel === "telegram" || c.windowOpen;
const expect = {
  all: live.length,
  unread: live.filter((c) => c.unreadCount > 0).length,
  unassigned: live.filter((c) => !c.assignedUserId).length,
  window: live.filter(win).length,
};
ok("contador Todas", full?.counts?.all === expect.all, `${full?.counts?.all} vs ${expect.all}`);
ok("contador No leídas", full?.counts?.unread === expect.unread, `${full?.counts?.unread} vs ${expect.unread}`);
ok("contador Sin asignar", full?.counts?.unassigned === expect.unassigned, `${full?.counts?.unassigned} vs ${expect.unassigned}`);
ok("contador En ventana 24 h", full?.counts?.window === expect.window, `${full?.counts?.window} vs ${expect.window}`);
for (const f of ["unread", "unassigned", "window", "overdue", "mine"]) {
  const body = (await api(`/api/conversations?limit=300&filter=${f}`)).json;
  ok(`filtro ${f}: la lista coincide con su contador`, body?.conversations?.length === body?.counts?.[f],
    `${body?.conversations?.length} vs ${body?.counts?.[f]}`);
}
const win24 = (await api("/api/conversations?limit=300&filter=window")).json?.conversations ?? [];
ok("filtro ventana: todas cumplen la regla", win24.every(win));
const un = (await api("/api/conversations?limit=300&filter=unread")).json?.conversations ?? [];
ok("filtro no leídas: todas tienen no leídos", un.every((c) => c.unreadCount > 0));

console.log("== Búsqueda y selectores ==");
const q1 = (await api(`/api/conversations?limit=300&q=${encodeURIComponent(`paginada${S}`)}`)).json;
ok("búsqueda por nombre (sin mayúsculas)", (q1?.conversations?.length ?? 0) >= 4);
ok("el contador Todas respeta la búsqueda", q1?.counts?.all === q1?.conversations?.length);
const q0 = (await api(`/api/conversations?limit=300&q=zzz-no-existe-${S}`)).json;
ok("sin coincidencias → vacío y contadores en 0", q0?.conversations?.length === 0 && q0?.counts?.all === 0);
ok("la respuesta trae etapas y etiquetas para los selectores", Array.isArray(full?.stages) && Array.isArray(full?.tags));
const withStage = full?.stages?.[0];
if (withStage) {
  const st = (await api(`/api/conversations?limit=300&stage=${encodeURIComponent(withStage)}`)).json;
  ok("filtro de etapa: todas pertenecen a la etapa", (st?.conversations ?? []).every((c) => c.stageName === withStage));
}
const wa = (await api("/api/conversations?limit=300&inbox=whatsapp")).json;
ok("filtro de canal", (wa?.conversations ?? []).every((c) => c.channel === "whatsapp"));

console.log("== Enlaces directos (focus) ==");
const target = full?.conversations?.[full.conversations.length - 1];
const f1 = (await api(`/api/conversations?limit=1&focusConversation=${target.id}`)).json;
ok("focusConversation devuelve esa conversación", f1?.conversations?.[0]?.id === target.id);
const f2 = (await api(`/api/conversations?limit=1&focusContact=${target.contact.id}`)).json;
ok("focusContact devuelve la conversación del contacto", f2?.conversations?.[0]?.id === target.id);
const f3 = (await api("/api/conversations?limit=1&focusConversation=cv_no_existe")).json;
ok("focus inexistente → vacío", f3?.conversations?.length === 0);

console.log(failures ? `\n${failures} FALLO(S)` : "\nTodo OK");
process.exit(failures ? 1 : 0);
