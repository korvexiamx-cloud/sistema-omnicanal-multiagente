#!/usr/bin/env node
/**
 * Alta de una instancia dedicada: genera sus secretos y su `.env`, y (con --apply) la crea en Coolify.
 *
 *   node scripts/fleet/provision-cliente.mjs "<Nombre del cliente>" <dominio> <giro> [opciones]
 *
 * Por defecto es un ENSAYO: no toca nada, solo imprime el plan y escribe `fleet/out/<slug>.env` (secretos reales, está
 * en .gitignore; guárdalo en tu gestor de contraseñas). Opciones:
 *   --imagen ghcr.io/<org>/sistema-omnicanal-multiagente   imagen (por defecto la de la variable FLEET_IMAGE)
 *   --version 3.1.0                     etiqueta de la imagen (por defecto «latest»)
 *   --admin-remoto                      deja PLATFORM_ADMIN_API=on (el operador administra a distancia)
 *   --canario                           marca la instancia como canario en el registro
 *   --apply                             crea la base y la app en Coolify y agrega el cliente a fleet/clientes.json
 *
 * Para --apply: COOLIFY_URL, COOLIFY_TOKEN, COOLIFY_PROJECT_UUID, COOLIFY_SERVER_UUID (y opcional COOLIFY_ENV_NAME,
 * por defecto «production»). OJO: las llamadas a la API de Coolify de este script NO se han probado contra un Coolify
 * real; prueba primero con un cliente de pruebas y revisa lo que cree antes de usarlo con un cliente real.
 * El dueño y la organización del cliente se crean después, al abrir la instancia por primera vez (el primer usuario
 * que se registra es el súper-admin de esa instancia).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildInstanceEnv, generateSecrets, normalizeDomain, renderEnv, slugify, validateRegistry } from "./lib.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const VALOR = new Set(["--imagen", "--version"]);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
// Posicionales: lo que no es opción ni el valor de una opción.
const [nombre, dominioRaw, giro] = args.filter((a, i) => !a.startsWith("--") && !VALOR.has(args[i - 1] ?? ""));

function fail(msg) {
  console.error(msg);
  process.exit(2);
}
if (!nombre || !dominioRaw || !giro) fail('Uso: provision-cliente.mjs "<Nombre>" <dominio> <giro> [--apply]');
const dominio = normalizeDomain(dominioRaw);
if (!dominio) fail(`Dominio inválido: ${dominioRaw}`);
const slug = slugify(nombre);
if (!slug) fail("El nombre no produce un identificador válido.");

const imagen = opt("imagen", process.env.FLEET_IMAGE ?? "");
const version = opt("version", "latest");
const apply = flags.has("--apply");
if (apply && !imagen) fail("Falta --imagen (o FLEET_IMAGE) para --apply.");

const registroPath = "fleet/clientes.json";
const registro = existsSync(registroPath) ? JSON.parse(readFileSync(registroPath, "utf8")) : { clientes: [] };
if (registro.clientes.some((c) => c.slug === slug || c.dominio === dominio)) fail(`Ya existe un cliente con ese nombre o dominio en ${registroPath}.`);

const secrets = generateSecrets();
const dbHost = `db-${slug}`;
const env = buildInstanceEnv({ domain: dominio, vertical: giro, secrets, dbHost, platformAdminApi: flags.has("--admin-remoto") });

mkdirSync("fleet/out", { recursive: true });
const envPath = `fleet/out/${slug}.env`;
writeFileSync(envPath, renderEnv(env), { mode: 0o600 });

console.log(`Plan para «${nombre}» (${slug})`);
console.log(` · dominio: https://${dominio}`);
console.log(` · giro: ${giro}`);
console.log(` · imagen: ${imagen || "(sin definir)"}:${version}`);
console.log(` · base de datos: postgres «${dbHost}» (contraseña propia)`);
console.log(` · variables escritas en ${envPath} (con secretos: guárdalo y no lo subas a git)`);
if (!apply) {
  console.log("\nENSAYO: no se creó nada en Coolify. Repite con --apply para crear la base y la app.");
  process.exit(0);
}

const base = (process.env.COOLIFY_URL ?? "").replace(/\/$/, "");
const token = process.env.COOLIFY_TOKEN;
const projectUuid = process.env.COOLIFY_PROJECT_UUID;
const serverUuid = process.env.COOLIFY_SERVER_UUID;
if (!base || !token || !projectUuid || !serverUuid) fail("Faltan COOLIFY_URL, COOLIFY_TOKEN, COOLIFY_PROJECT_UUID o COOLIFY_SERVER_UUID.");
const environment_name = process.env.COOLIFY_ENV_NAME ?? "production";

async function coolify(method, path, body) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Coolify ${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const db = await coolify("POST", "/databases/postgresql", {
  project_uuid: projectUuid, server_uuid: serverUuid, environment_name,
  name: dbHost, postgres_password: secrets.POSTGRES_PASSWORD, instant_deploy: true,
});
console.log(` ✓ base creada (${db.uuid ?? "sin uuid"})`);

const app = await coolify("POST", "/applications/dockerimage", {
  project_uuid: projectUuid, server_uuid: serverUuid, environment_name,
  name: `crm-${slug}`, docker_registry_image_name: imagen, docker_registry_image_tag: version,
  ports_exposes: "3000", domains: `https://${dominio}`, instant_deploy: false,
});
console.log(` ✓ app creada (${app.uuid})`);
for (const [key, value] of Object.entries(env)) {
  await coolify("POST", `/applications/${app.uuid}/envs`, { key, value, is_preview: false });
}
console.log(` ✓ ${Object.keys(env).length} variables cargadas`);
await coolify("GET", `/deploy?uuid=${app.uuid}&force=false`);
console.log(" ✓ despliegue pedido");

registro.clientes.push({ slug, nombre, dominio, giro, servidor: serverUuid, canario: flags.has("--canario"), coolifyAppUuid: app.uuid });
const problemas = validateRegistry(registro);
if (problemas.length) fail(`Registro inválido tras el alta:\n - ${problemas.join("\n - ")}`);
writeFileSync(registroPath, JSON.stringify(registro, null, 2) + "\n");
console.log(`\nListo. Apunta el DNS de ${dominio} al servidor y confirma con: node scripts/fleet/fleet-status.mjs`);
