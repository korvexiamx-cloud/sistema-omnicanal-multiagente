/**
 * Self-test E2E de comportamiento — icono de la pestaña (fijo de la plataforma)
 * y logo del menú lateral (por organización).
 *
 * Se prueba que el icono de la pestaña sea el mismo con o sin sesión y no
 * dependa de la marca, y que el logo del menú no deje colar un documento
 * haciéndolo pasar por imagen — esto se sirve desde el mismo dominio que la app.
 *
 * Uso: node --env-file=.env scripts/e2e-favicon.mjs
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";

let cookie = "";
let failures = 0;
let checks = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
};

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  return res;
}

const json = (path, opts = {}) =>
  api(path, {
    ...opts,
    headers: { "content-type": "application/json", ...(opts.headers ?? {}) },
  });

/** PNG de 1×1 real: sirve para probar el camino feliz de la carga. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

console.log("== Setup ==");
const email = "e2e@crm.test";
const password = "password-e2e-123";
let su = await json("/api/auth/sign-up/email", {
  method: "POST",
  body: JSON.stringify({ email, password, name: "Operador E2E" }),
});
if (!su.ok) {
  su = await json("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}
ok("registro o login del propietario", su.ok);

// Se parte de una marca conocida.
await json("/api/settings/branding", {
  method: "PUT",
  body: JSON.stringify({ name: "Acme", accent: "#3f6b66", currency: "MXN" }),
});

console.log("\n== El icono de la pestaña es fijo de la plataforma ==");
let res = await api("/api/branding/favicon");
const icono = Buffer.from(await res.arrayBuffer());
ok("la ruta pública responde 200 con un PNG", res.status === 200 && res.headers.get("content-type") === "image/png");
ok(
  "se sirve sin permitir que ejecute nada",
  res.headers.get("content-security-policy")?.includes("default-src 'none'") &&
    res.headers.get("x-content-type-options") === "nosniff"
);
const sinSesion = await fetch(`${BASE}/api/branding/favicon`);
ok("se sirve sin sesión y es el mismo icono", sinSesion.status === 200 && Buffer.from(await sinSesion.arrayBuffer()).equals(icono));

console.log("\n== El dueño sube el logo del menú ==");
const subida = await api("/api/settings/branding/logo", {
  method: "PUT",
  headers: { "content-type": "image/png" },
  body: PNG_1X1,
});
const subidaJson = await subida.json().catch(() => null);
ok("PUT con un PNG real → 200", subida.ok, JSON.stringify(subidaJson));
ok(
  "queda registrado con su tipo y una versión",
  subidaJson?.sidebarLogo?.mime === "image/png" && subidaJson.sidebarLogo.version > 0,
  JSON.stringify(subidaJson)
);
res = await api("/api/branding/logo");
ok(
  "la ruta sirve el PNG subido, byte por byte",
  res.headers.get("content-type") === "image/png" && Buffer.from(await res.arrayBuffer()).equals(PNG_1X1)
);
res = await api("/api/branding/favicon");
ok("y el icono de la pestaña NO cambia", Buffer.from(await res.arrayBuffer()).equals(icono));

console.log("\n== No se cuela un documento disfrazado de imagen ==");
const htmlComoPng = await api("/api/settings/branding/logo", {
  method: "PUT",
  headers: { "content-type": "image/png" }, // MIENTE
  body: Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
});
ok("declarar image/png y mandar HTML → 422", htmlComoPng.status === 422, String(htmlComoPng.status));
res = await api("/api/branding/logo");
ok("y el logo bueno sigue intacto", Buffer.from(await res.arrayBuffer()).equals(PNG_1X1));
const gigante = await api("/api/settings/branding/logo", {
  method: "PUT",
  headers: { "content-type": "image/png" },
  body: Buffer.alloc(300 * 1024, 1),
});
ok("un archivo de 300 KB → 413", gigante.status === 413, String(gigante.status));
const vacio = await api("/api/settings/branding/logo", {
  method: "PUT",
  headers: { "content-type": "image/png" },
  body: Buffer.alloc(0),
});
ok("un cuerpo vacío → 422", vacio.status === 422, String(vacio.status));

console.log("\n== Guardar la marca NO borra el logo ==");
await json("/api/settings/branding", {
  method: "PUT",
  body: JSON.stringify({ name: "Acme Dos", accent: "#3f6b66", currency: "MXN" }),
});
res = await api("/api/branding/logo");
ok("cambiar el nombre deja el logo donde estaba", Buffer.from(await res.arrayBuffer()).equals(PNG_1X1));

console.log("\n== Se puede quitar el logo ==");
const quitado = await api("/api/settings/branding/logo", { method: "DELETE" });
ok("DELETE → 200", quitado.ok);
res = await api("/api/branding/logo");
ok("sin logo la ruta responde 404", res.status === 404);

console.log("\n== Quitar y volver a subir NO repite la versión ==");
await new Promise((r) => setTimeout(r, 5));
const otra = await api("/api/settings/branding/logo", {
  method: "PUT",
  headers: { "content-type": "image/png" },
  body: PNG_1X1,
});
const otraJson = await otra.json();
ok(
  "la versión avanza en vez de reiniciar",
  otraJson?.sidebarLogo?.version > subidaJson?.sidebarLogo?.version,
  `${subidaJson?.sidebarLogo?.version} → ${otraJson?.sidebarLogo?.version}`
);
const marca = await (await json("/api/settings/branding")).json();
ok(
  "la marca expone el logo nuevo",
  marca?.branding?.sidebarLogo?.version === otraJson.sidebarLogo.version,
  JSON.stringify(marca?.branding?.sidebarLogo)
);

console.log(
  failures === 0
    ? `\nTODO VERDE — ${checks}/${checks} checks`
    : `\n${checks - failures}/${checks} checks — ${failures} FALLARON`
);
process.exit(failures === 0 ? 0 : 1);
