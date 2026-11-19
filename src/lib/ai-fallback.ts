/**
 * Texto fijo (no depende del proveedor de IA) que se le manda al cliente
 * cuando el turno del agente falla del todo: el proveedor no respondió, o su
 * salida nunca cumplió el esquema tras los reintentos de `chatJson`. Antes de
 * esto, ese camino terminaba en `applyHandoff(..., "error")` SIN avisarle
 * nada al cliente — la conversación quedaba asignada a un humano pero el
 * cliente se quedaba viendo el doble check sin ninguna señal de que alguien
 * ya se iba a hacer cargo. Mejor un mensaje fijo que silencio total.
 */
export const DEFAULT_ERROR_FALLBACK_TEXT =
  "Disculpa, tuve un problema técnico para responderte. Ya avisé a alguien del equipo para que te ayude en un momento. 🙏";

/**
 * Texto fijo para cuando el modelo SÍ respondió (no hubo fallo del
 * proveedor) pero su acción no traía ningún texto visible ni siquiera
 * después del reintento de la guardia "nunca quedarse en silencio" —
 * visto en vivo: preguntas fuera de lo que el agente sabe (p. ej. "¿puedo
 * llevar a mi perro?") a veces producen `action: "none"` dos veces
 * seguidas. Sin este respaldo, el cliente se queda sin NADA para siempre.
 */
export const DEFAULT_UNKNOWN_FALLBACK_TEXT =
  "No tengo esa información a la mano ahora mismo. Ya le aviso a alguien del equipo para que te confirme. 🙏";

/**
 * Despedida cuando el modelo escala a una persona (handoff) sin escribir su
 * propio texto: el cliente siempre debe enterarse de que lo atenderán.
 */
export const DEFAULT_HANDOFF_FAREWELL_TEXT =
  "Claro, te paso con una persona del equipo que te atenderá por este mismo chat. 🙏";
