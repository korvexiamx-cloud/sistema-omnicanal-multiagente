/**
 * Si esta instancia tiene Laboratorio (pestaña PRUEBAS) o no.
 *
 * Misma decisión que la agenda y el catálogo (ADR-001): el código viaja siempre en main y lo que decide si EXISTE para
 * el usuario es una variable de despliegue. Apagado por defecto: sin `LAB=on` ninguna superficie lo muestra (ni pestaña
 * en el menú, ni página, ni rutas `/api/lab/*`, que responden 404). Cada corrida gasta tokens de la API de IA (12
 * conversaciones simuladas más el juez), por eso no corre salvo que el despliegue lo pida.
 *
 * Encima de esta bandera global sigue el interruptor por negocio que decide el súper-admin
 * (`organization.lab_enabled`, `isLabEnabled` en `server/org-features.ts`): ambos tienen que estar encendidos.
 *
 * Las tablas y la migración se aplican siempre; los datos de corridas anteriores se conservan.
 */

/** Valores que cuentan como "encendida". Cualquier otra cosa, apagada. */
const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseLabFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/** Se lee de `process.env` directo (igual que `agendaEnabled`): preguntar si existe no depende de validar todo el entorno. */
export function labGloballyEnabled(): boolean {
  return parseLabFlag(process.env.LAB);
}
