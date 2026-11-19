/**
 * «Probar agente»: hasta 10 clientes simulados a la vez, cada uno con su propio chat, ficha, trato y citas de prueba
 * (para ver cómo se comporta el agenda con varias personas). El puesto 1 es el contacto de prueba de siempre.
 */
export const TEST_SLOTS = 10;

/** Valida el número de puesto (1 a 10); lo que no sea entero en ese rango cae al 1. */
export function normalizeTestSlot(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= TEST_SLOTS ? n : 1;
}

/** Teléfono (10 dígitos, nunca de una persona real) del cliente simulado: 0000000000, 0000000001… */
export function testSlotPhone(slot: number): string {
  return `00000000${String(normalizeTestSlot(slot) - 1).padStart(2, "0")}`;
}

export function testSlotName(slot: number): string {
  const n = normalizeTestSlot(slot);
  return n === 1 ? "Prueba del agente" : `Prueba del agente ${n}`;
}
