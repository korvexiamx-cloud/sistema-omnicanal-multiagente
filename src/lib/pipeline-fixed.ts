/**
 * Etapas FIJAS del pipeline: las mismas para todo negocio, sin importar el giro (comercio, servicios, suscripciones…).
 * Lo que cambia por negocio son las etiquetas, los campos y las instrucciones del agente por etapa, no las etapas.
 *
 * Ya NO hay etapa STAFF: las personas del equipo no son prospectos y no tienen trato (`server/leads/staff-contact.ts`).
 * `isStaff` queda en la tabla solo para ocultar la etapa STAFF que los negocios anteriores todavía conservan, hasta
 * que corra `scripts/normalize-pipeline-fijo.mjs`.
 */
type FixedStage = { name: string; kind: "open" | "won" | "lost"; isStaff: boolean };

export const FIXED_STAGES: readonly FixedStage[] = [
  { name: "NUEVO", kind: "open", isStaff: false },
  { name: "EN CONVERSACIÓN", kind: "open", isStaff: false },
  { name: "INTERESADO", kind: "open", isStaff: false },
  { name: "CLIENTE", kind: "won", isStaff: false },
  { name: "PERDIDO", kind: "lost", isStaff: false },
];
