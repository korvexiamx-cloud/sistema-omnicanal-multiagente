/**
 * Capa de PLATAFORMA: lo que existe solo porque el operador corre un hub multi-negocio (alta autoservicio, cobros y bloqueo
 * por plan, chat de Soporte con el operador y la API de administración de clientes).
 *
 * Una instancia dedicada (un cliente, su propio servidor) no la necesita. `PLATFORM_MODE=off` la apaga en bloque y
 * cada interruptor suelto (`PLATFORM_SIGNUP`, `PLATFORM_BILLING`, `PLATFORM_SUPPORT`, `PLATFORM_ADMIN_API`) la
 * sobreescribe: p. ej. `PLATFORM_MODE=off` + `PLATFORM_ADMIN_API=on` deja al operador administrar la instancia a
 * distancia. Sin variables todo queda ENCENDIDO (comportamiento de siempre).
 *
 * Puro: `resolvePlatform(env)` no lee `process.env` (se prueba con cualquier env). El servidor usa `getPlatform()`.
 */

export type Platform = {
  /** Alta autoservicio: `/activar` y `/api/public/signup/*`. */
  signup: boolean;
  /** Plan, prueba y pago: con `false` nadie queda bloqueado por falta de plan o pago vencido. */
  billing: boolean;
  /** Chat de Soporte con el operador: `/soporte` y `/api/support/*`. */
  support: boolean;
  /** API de administración de clientes: `/api/admin/*` (llave de servicio o súper-admin). */
  adminApi: boolean;
};

type Env = Readonly<Record<string, string | undefined>>;

const SWITCHES = [
  ["signup", "PLATFORM_SIGNUP"],
  ["billing", "PLATFORM_BILLING"],
  ["support", "PLATFORM_SUPPORT"],
  ["adminApi", "PLATFORM_ADMIN_API"],
] as const;

/** `on|true|1|yes|si|sí` → true; `off|false|0|no` → false; cualquier otra cosa (o vacío) → null (no opina). */
function parseSwitch(v: string | undefined): boolean | null {
  const t = v?.trim().toLowerCase();
  if (!t) return null;
  if (["on", "true", "1", "yes", "si", "sí"].includes(t)) return true;
  if (["off", "false", "0", "no"].includes(t)) return false;
  return null;
}

export function resolvePlatform(env: Env): Platform {
  const preset = parseSwitch(env.PLATFORM_MODE) ?? true;
  const out = { signup: preset, billing: preset, support: preset, adminApi: preset };
  for (const [key, name] of SWITCHES) {
    const own = parseSwitch(env[name]);
    if (own !== null) out[key] = own;
  }
  return out;
}

export function getPlatform(): Platform {
  return resolvePlatform(process.env);
}

/** Respuesta 404 uniforme para lo apagado (no delata que existe). */
export function platformOff404(): Response {
  return Response.json({ error: { code: "not_found", message: "No encontrado" } }, { status: 404 });
}
