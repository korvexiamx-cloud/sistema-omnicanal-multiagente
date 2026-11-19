/**
 * ¿Esta conversación está ESPERANDO a una persona? Es lo que enciende el punto
 * rojo de la Bandeja.
 *
 * `handoffAt` (la etiqueta "Atención humana") sigue puesto hasta que alguien
 * reactiva la IA, aunque ya le hayan respondido al cliente. Para el aviso lo
 * que importa es si falta que un humano conteste:
 *  - hay atención humana y NADIE (una persona, no la IA) ha escrito desde que se
 *    pidió → esperando;
 *  - ya contestó una persona → deja de esperar;
 *  - pero si el cliente vuelve a escribir DESPUÉS de esa respuesta → otra vez esperando.
 */
export function isAwaitingHuman(c: {
  handoffAt: Date | null;
  lastInboundAt: Date | null;
  /** Último mensaje que escribió una persona del equipo (no la IA). */
  lastHumanReplyAt: Date | null;
}): boolean {
  if (!c.handoffAt) return false;
  const reply = c.lastHumanReplyAt;
  if (!reply) return true;
  if (reply.getTime() < c.handoffAt.getTime()) return true;
  return !!c.lastInboundAt && c.lastInboundAt.getTime() > reply.getTime();
}
