import type { FieldDef } from "@/lib/report-forms";
import { UTILITY_TOOLS, type ToolId } from "@/lib/utility-tools";

/**
 * Piezas compartidas del catálogo de giros (`business-types.ts` + `business-types-extra.ts`): los tipos, los atajos para
 * armar campos de formato y el atajo para agregar una calculadora como utilidad. Vive aparte para que los dos archivos
 * del catálogo no se importen entre sí.
 */

export type UtilityIcon =
  | "stethoscope"
  | "pill"
  | "clipboard"
  | "scissors"
  | "dumbbell"
  | "ruler"
  | "utensils"
  | "calendar"
  | "home"
  | "key"
  | "car"
  | "wrench"
  | "graduation"
  | "book"
  | "bag"
  | "package"
  | "briefcase"
  | "file"
  | "bed"
  | "party"
  | "calculator"
  | "smile"
  | "paw"
  | "eye"
  | "truck"
  | "camera"
  | "megaphone"
  | "scale"
  | "landmark"
  | "shield"
  | "flower"
  | "cake"
  | "hammer"
  | "printer"
  | "shirt"
  | "brain"
  | "heart"
  | "apple"
  | "percent"
  | "paint"
  | "layers"
  | "coins"
  | "hardhat"
  | "syringe"
  | "glasses"
  | "wallet"
  | "gavel"
  | "check";

export type Utility = {
  /** Estable; va en la URL (/utilidades/<id>). */
  id: string;
  /** Nombre de la utilidad (y del renglón del menú). En un formato, es el nombre del formato de Informes que la respalda. */
  name: string;
  description: string;
  icon: UtilityIcon;
  /** Campos del formato de Informes (vacío en una calculadora). */
  fields: FieldDef[];
  /** Si es una calculadora: cuál (ver `lib/utility-tools.ts`). Sin ella, la utilidad es un formato que se llena por contacto. */
  tool?: ToolId;
};

export type BusinessType = {
  id: string;
  label: string;
  /** Ejemplos, para que el dueño se reconozca. */
  examples: string;
  utilities: Utility[];
};

/** Atajos para armar los campos de un formato. */
export const f = {
  fecha: (label = "Fecha", required = true): FieldDef => ({ id: "fecha", type: "date", label, required }),
  h: (id: string, label: string): FieldDef => ({ id, type: "heading", label }),
  t: (id: string, label: string, required = false): FieldDef => ({ id, type: "text", label, required }),
  l: (id: string, label: string, required = false): FieldDef => ({ id, type: "longtext", label, required }),
  n: (id: string, label: string, required = false): FieldDef => ({ id, type: "number", label, required }),
  d: (id: string, label: string, required = false): FieldDef => ({ id, type: "date", label, required }),
  s: (id: string, label: string, options: string[], required = false): FieldDef => ({ id, type: "select", label, options, required }),
  c: (id: string, label: string): FieldDef => ({ id, type: "checkbox", label }),
  odonto: (id: string, label: string): FieldDef => ({ id, type: "odontogram", label }),
};

/** Una calculadora como utilidad del giro; el nombre y la descripción pueden ajustarse al giro. */
export function toolUtility(tool: ToolId, override: { name?: string; description?: string } = {}): Utility {
  const def = UTILITY_TOOLS[tool];
  return {
    id: tool,
    name: override.name ?? def.name,
    description: override.description ?? def.description,
    icon: def.icon satisfies UtilityIcon,
    fields: [],
    tool,
  };
}
