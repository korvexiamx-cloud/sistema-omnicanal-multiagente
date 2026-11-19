import { z } from "zod";
import {
  isValidOdontogram,
  parseOdontogram,
  serializeOdontogram,
  summarizeOdontogram,
  toothChartData,
  type ToothChartData,
} from "@/lib/odontogram";

/**
 * Informes (expedientes): el negocio define un FORMATO (lista de campos) y su
 * gente lo llena. Cada informe guarda una COPIA de los campos del formato con
 * que nació, así que cambiar el formato después no reescribe los informes ya
 * entregados.
 */

export const FIELD_TYPES = ["text", "longtext", "number", "date", "select", "checkbox", "heading", "odontogram"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Texto corto",
  longtext: "Texto largo",
  number: "Número",
  date: "Fecha",
  select: "Lista de opciones",
  checkbox: "Sí / No",
  heading: "Título de sección",
  odontogram: "Odontograma (dientes)",
};

export const MAX_FIELDS = 60;

const fieldDefSchema = z.object({
  id: z.string().trim().min(1).max(40),
  type: z.enum(FIELD_TYPES),
  label: z.string().trim().min(1).max(120),
  required: z.boolean().optional(),
  /** Solo `select`. */
  options: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
  help: z.string().trim().max(200).optional(),
});
export type FieldDef = z.infer<typeof fieldDefSchema>;

export const fieldsSchema = z
  .array(fieldDefSchema)
  .min(1, "El formato necesita al menos un campo")
  .max(MAX_FIELDS)
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    fields.forEach((f, i) => {
      if (seen.has(f.id)) ctx.addIssue({ code: "custom", message: "Hay campos con el mismo id", path: [i, "id"] });
      seen.add(f.id);
      if (f.type === "select" && (!f.options || f.options.length < 2)) {
        ctx.addIssue({ code: "custom", message: `"${f.label}" necesita al menos 2 opciones`, path: [i, "options"] });
      }
    });
    if (!fields.some((f) => f.type !== "heading")) {
      ctx.addIssue({ code: "custom", message: "El formato necesita al menos un campo que se llene" });
    }
  });

export const templateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).nullable().optional(),
  fields: fieldsSchema,
  active: z.boolean().optional(),
});
export type TemplateInput = z.infer<typeof templateInputSchema>;

export type FieldValue = string | number | boolean | null;
export type EntryValues = Record<string, FieldValue>;

export const ENTRY_STATUSES = ["borrador", "final"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = { borrador: "Borrador", final: "Final" };

/** Id corto y estable para un campo nuevo. */
export function newFieldId(): string {
  return `f_${Math.random().toString(36).slice(2, 8)}`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normaliza y valida los valores de un informe contra los campos con que nació.
 * Un borrador puede quedar incompleto; al FINALIZAR se exigen los obligatorios.
 * Los valores de campos que no existen se descartan.
 */
export function validateValues(
  fields: FieldDef[],
  raw: Record<string, unknown>,
  opts: { final: boolean }
): { ok: true; values: EntryValues } | { ok: false; errors: string[] } {
  const values: EntryValues = {};
  const errors: string[] = [];
  for (const f of fields) {
    if (f.type === "heading") continue;
    const v = raw[f.id];
    const empty = v === undefined || v === null || (typeof v === "string" && v.trim() === "");

    if (f.type === "checkbox") {
      values[f.id] = v === true || v === "true" || v === "si" || v === "sí";
      continue;
    }
    if (empty) {
      values[f.id] = null;
      if (opts.final && f.required) errors.push(`Falta: ${f.label}`);
      continue;
    }
    switch (f.type) {
      case "text":
      case "longtext": {
        const s = String(v).trim();
        const max = f.type === "text" ? 300 : 5000;
        if (s.length > max) errors.push(`${f.label}: máximo ${max} caracteres`);
        values[f.id] = s.slice(0, max);
        break;
      }
      case "number": {
        const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
        if (!Number.isFinite(n)) errors.push(`${f.label}: escribe un número`);
        else values[f.id] = n;
        break;
      }
      case "date": {
        const s = String(v).slice(0, 10);
        if (!DATE_RE.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`))) errors.push(`${f.label}: fecha inválida`);
        else values[f.id] = s;
        break;
      }
      case "select": {
        const s = String(v);
        if (!f.options?.includes(s)) errors.push(`${f.label}: elige una de las opciones`);
        else values[f.id] = s;
        break;
      }
      case "odontogram": {
        const s = String(v);
        if (!isValidOdontogram(s)) errors.push(`${f.label}: el odontograma no es válido`);
        else values[f.id] = serializeOdontogram(parseOdontogram(s)) || null;
        break;
      }
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, values };
}

/** Cómo se imprime un valor en pantalla y en el PDF. */
export function displayValue(f: FieldDef, v: FieldValue | undefined): string {
  if (f.type === "checkbox") return v ? "Sí" : "No";
  if (f.type === "odontogram") return summarizeOdontogram(typeof v === "string" ? v : null);
  if (v === null || v === undefined || v === "") return "—";
  if (f.type === "date" && typeof v === "string" && DATE_RE.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}/${m}/${y}`;
  }
  return String(v);
}

/** Lo que cada campo pinta en el PDF del informe (forma estructural: el motor del PDF la entiende tal cual). */
export type FieldPdfBlock =
  | { kind: "heading"; text: string }
  | { kind: "check"; label: string; checked: boolean }
  | ({ kind: "toothchart" } & ToothChartData)
  | { kind: "field"; label: string; value: string };

export function pdfBlockForField(f: FieldDef, v: FieldValue | undefined): FieldPdfBlock {
  if (f.type === "heading") return { kind: "heading", text: f.label };
  if (f.type === "checkbox") return { kind: "check", label: f.label, checked: Boolean(v) };
  if (f.type === "odontogram") return { kind: "toothchart", ...toothChartData(typeof v === "string" ? v : "") };
  return { kind: "field", label: f.label, value: displayValue(f, v) };
}

/** Formatos sugeridos: el dueño los agrega con un clic y luego los ajusta. */
export const STARTER_TEMPLATES: { name: string; description: string; fields: FieldDef[] }[] = [
  {
    name: "Informe de servicio",
    description: "Lo que se hizo en un servicio o visita, para entregarlo al cliente.",
    fields: [
      { id: "fecha", type: "date", label: "Fecha del servicio", required: true },
      { id: "servicio", type: "text", label: "Servicio realizado", required: true },
      { id: "h1", type: "heading", label: "Detalle" },
      { id: "descripcion", type: "longtext", label: "Descripción de lo realizado", required: true },
      { id: "materiales", type: "longtext", label: "Materiales o productos utilizados" },
      { id: "resultado", type: "select", label: "Resultado", options: ["Completado", "Parcial", "Pendiente"], required: true },
      { id: "recomendaciones", type: "longtext", label: "Recomendaciones para el cliente" },
      { id: "seguimiento", type: "date", label: "Fecha de seguimiento" },
    ],
  },
  {
    name: "Ficha de cliente (expediente)",
    description: "Datos generales y observaciones de una persona o cliente.",
    fields: [
      { id: "fecha", type: "date", label: "Fecha de apertura", required: true },
      { id: "h1", type: "heading", label: "Datos generales" },
      { id: "ocupacion", type: "text", label: "Ocupación" },
      { id: "motivo", type: "longtext", label: "Motivo de la solicitud", required: true },
      { id: "h2", type: "heading", label: "Antecedentes" },
      { id: "antecedentes", type: "longtext", label: "Antecedentes relevantes" },
      { id: "restricciones", type: "text", label: "Restricciones o preferencias" },
      { id: "consentimiento", type: "checkbox", label: "El cliente firmó conformidad" },
      { id: "observaciones", type: "longtext", label: "Observaciones" },
    ],
  },
  {
    name: "Reporte de incidencia",
    description: "Para registrar un problema, queja o imprevisto y cómo se resolvió.",
    fields: [
      { id: "fecha", type: "date", label: "Fecha del incidente", required: true },
      { id: "tipo", type: "select", label: "Tipo", options: ["Queja", "Falla", "Accidente", "Otro"], required: true },
      { id: "gravedad", type: "select", label: "Gravedad", options: ["Baja", "Media", "Alta"], required: true },
      { id: "descripcion", type: "longtext", label: "¿Qué pasó?", required: true },
      { id: "accion", type: "longtext", label: "Acción tomada" },
      { id: "resuelto", type: "checkbox", label: "Quedó resuelto" },
      { id: "costo", type: "number", label: "Costo estimado (MXN)" },
    ],
  },
];
