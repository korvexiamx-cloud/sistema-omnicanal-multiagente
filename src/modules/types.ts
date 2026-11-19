import type { AutomationEvent } from "@/server/automations/webhook";

/**
 * Contrato de un MÓDULO por cuenta. Un módulo es código propio de un tipo de negocio (autos, inmuebles…) que el
 * súper-admin enciende por cliente. Reglas:
 *  - El núcleo NO importa módulos ni pregunta por giro: solo emite eventos genéricos (`dispatchEvent`) y
 *    `server/modules/runtime.ts` se los entrega a los módulos ACTIVOS de esa organización.
 *  - Un módulo sí puede usar el núcleo (tareas, leads, catálogo…), siempre acotado a `organizationId`.
 *  - Un fallo en un módulo jamás tumba el evento ni a los demás módulos (el runtime lo atrapa).
 */
export type ModuleEvent = AutomationEvent;

export type ModuleEventContext = { organizationId: string; event: ModuleEvent; data: unknown };

export type ModuleHandler = (ctx: ModuleEventContext) => Promise<void>;

export type ModuleDef = {
  /** Estable: se guarda en `organization.modules`. */
  id: string;
  label: string;
  description: string;
  /** Eventos a los que reacciona; solo se invoca si el módulo está activo en la cuenta. */
  on: Partial<Record<ModuleEvent, ModuleHandler>>;
};
