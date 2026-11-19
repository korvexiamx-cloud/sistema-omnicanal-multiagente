import type { ModuleDef } from "@/modules/types";
import { vehiculos } from "@/modules/vehiculos";

/**
 * Registro de módulos. Agregar un módulo = una carpeta en `src/modules/<id>/` y una línea aquí.
 * Solo `server/modules/runtime.ts` importa este archivo (lo vigila `tests/unit/neutralidad-giro.test.ts`).
 */
export const MODULES: readonly ModuleDef[] = [vehiculos];

/** Módulos sugeridos al dar de alta una cuenta de cierto giro (id de `lib/business-types.ts`). Solo una sugerencia. */
export const SUGGESTED_MODULES: Record<string, string[]> = {
  automotriz: ["vehiculos"],
};
