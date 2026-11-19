#!/usr/bin/env node
/**
 * Estado de la flota: consulta `/api/health` de cada instancia del registro y dice quién está caído o desactualizado.
 * Sale con código 1 si hay algo mal, para colgarlo de un cron o del monitoreo.
 *
 *   node scripts/fleet/fleet-status.mjs [--registro fleet/clientes.json] [--esperada 3.0.0] [--json]
 */
import { readFileSync } from "node:fs";
import { interpretHealth, summarizeFleet, validateRegistry } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const asJson = args.includes("--json");
const registroPath = opt("registro", "fleet/clientes.json");
const esperada = opt("esperada", null);

const registro = JSON.parse(readFileSync(registroPath, "utf8"));
const problemas = validateRegistry(registro);
if (problemas.length) {
  console.error(`Registro inválido:\n - ${problemas.join("\n - ")}`);
  process.exit(2);
}

async function consultar(c) {
  try {
    const res = await fetch(`https://${c.dominio}/api/health`, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => null);
    return interpretHealth({ status: res.status, body });
  } catch (e) {
    return interpretHealth({ error: e instanceof Error ? e.message : String(e) });
  }
}

const results = await Promise.all(registro.clientes.map(async (c) => ({ cliente: c, health: await consultar(c) })));
const resumen = summarizeFleet(results, esperada);

if (asJson) {
  console.log(JSON.stringify({ ok: resumen.ok, total: resumen.total, results }, null, 2));
} else {
  for (const { cliente, health } of results) {
    const marca = health.ok ? (esperada && health.version !== esperada ? "ATRASADA" : "ok") : "CAÍDA";
    console.log(`${marca.padEnd(9)} ${cliente.slug.padEnd(24)} ${cliente.dominio.padEnd(34)} ${health.ok ? `v${health.version} ${health.commit ?? ""}` : health.reason}`);
  }
  console.log(`\n${resumen.total} instancias · ${resumen.caidos.length} caídas · ${resumen.atrasados.length} atrasadas`);
}
process.exit(resumen.ok ? 0 : 1);
