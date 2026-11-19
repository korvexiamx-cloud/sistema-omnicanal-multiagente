/**
 * Flota de instancias (fase 6 del plan «una instancia por cliente»). Parte PURA: nada aquí toca la red, el disco ni
 * `process.env` (se prueba en `tests/unit/flota.test.ts`). Los scripts `provision-cliente.mjs` y `fleet-status.mjs`
 * la usan.
 */
import { randomBytes } from "node:crypto";

/** «Clínica Sol & Luna» → «clinica-sol-luna» (para nombres de app/base y subdominios). */
export function slugify(name) {
  return String(name)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Dominio válido (sin protocolo ni ruta), en minúsculas. Devuelve null si no lo es. */
export function normalizeDomain(input) {
  const d = String(input).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d) ? d : null;
}

/** Secretos propios de UNA instancia: nunca se reutilizan entre clientes. `rand` se inyecta para probar. */
export function generateSecrets(rand = randomBytes) {
  return {
    BETTER_AUTH_SECRET: rand(32).toString("hex"),
    ENCRYPTION_KEY: rand(32).toString("base64"),
    META_WEBHOOK_VERIFY_TOKEN: rand(16).toString("hex"),
    POSTGRES_PASSWORD: rand(24).toString("hex"),
  };
}

/**
 * Variables de entorno de una instancia dedicada. `PLATFORM_MODE=off` (fase 4) y, si se pide, el giro principal
 * (`VERTICALS_ENABLED`, fase 3) y el operador (fase 2). `dbHost` es el host interno de la base (Coolify).
 */
export function buildInstanceEnv({ domain, vertical, secrets, dbHost, operator = {}, platformAdminApi = false }) {
  /** @type {Record<string, string>} */
  const env = {
    APP_BASE_URL: `https://${domain}`,
    DATABASE_URL: `postgresql://postgres:${secrets.POSTGRES_PASSWORD}@${dbHost}:5432/postgres`,
    BETTER_AUTH_SECRET: secrets.BETTER_AUTH_SECRET,
    ENCRYPTION_KEY: secrets.ENCRYPTION_KEY,
    META_WEBHOOK_VERIFY_TOKEN: secrets.META_WEBHOOK_VERIFY_TOKEN,
    PLATFORM_MODE: "off",
    ALLOW_SIGNUP: "false",
  };
  if (platformAdminApi) env.PLATFORM_ADMIN_API = "on";
  if (vertical) env.VERTICALS_ENABLED = vertical;
  for (const [k, v] of Object.entries(operator)) if (v) env[k] = v;
  return env;
}

/** Texto `.env` (una línea por variable; los valores con espacios o `#` van entre comillas). */
export function renderEnv(env) {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${/[\s#"']/.test(v) ? JSON.stringify(v) : v}`)
    .join("\n") + "\n";
}

/** Valida el registro de clientes (`fleet/clientes.json`). Devuelve la lista de problemas (vacía = bien). */
export function validateRegistry(reg) {
  const problems = [];
  if (!reg || !Array.isArray(reg.clientes)) return ["Falta la lista «clientes»."];
  const slugs = new Set();
  const domains = new Set();
  for (const [i, c] of reg.clientes.entries()) {
    const at = `clientes[${i}]`;
    if (!c.slug || slugify(c.slug) !== c.slug) problems.push(`${at}: «slug» inválido.`);
    else if (slugs.has(c.slug)) problems.push(`${at}: «slug» repetido (${c.slug}).`);
    else slugs.add(c.slug);
    if (!c.dominio || normalizeDomain(c.dominio) !== c.dominio) problems.push(`${at}: «dominio» inválido.`);
    else if (domains.has(c.dominio)) problems.push(`${at}: «dominio» repetido (${c.dominio}).`);
    else domains.add(c.dominio);
    if (!c.nombre) problems.push(`${at}: falta «nombre».`);
  }
  return problems;
}

/** Interpreta la respuesta de `/api/health` de una instancia.
 * @param {{ status?: number, body?: any, error?: string }} r */
export function interpretHealth({ status, body, error }) {
  if (error) return { ok: false, reason: `sin respuesta (${error})` };
  if (status !== 200 || !body || body.ok !== true) return { ok: false, reason: `HTTP ${status}` };
  if (body.dbTimezoneOk === false) return { ok: false, reason: "la base no está en UTC", version: body.version, commit: body.commit };
  return { ok: true, version: body.version ?? null, commit: body.commit ?? null };
}

/** Resumen de la flota: qué versión corre cada quien y quién está caído o desactualizado respecto a `esperada`. */
/** @param {any[]} results @param {string | null} [esperada] */
export function summarizeFleet(results, esperada = null) {
  const caidos = results.filter((r) => !r.health.ok);
  const atrasados = esperada ? results.filter((r) => r.health.ok && r.health.version !== esperada) : [];
  return { total: results.length, caidos, atrasados, ok: caidos.length === 0 && atrasados.length === 0 };
}
