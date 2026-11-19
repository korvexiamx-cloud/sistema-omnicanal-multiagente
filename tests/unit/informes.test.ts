import { describe, expect, it } from "vitest";
import {
  displayValue,
  fieldsSchema,
  STARTER_TEMPLATES,
  templateInputSchema,
  validateValues,
  type FieldDef,
} from "@/lib/report-forms";
import { buildDocumentPdf, hexToRgb01, wrapText } from "@/server/reports/pdf";
import { folioOf } from "@/server/reports/forms";

const fields: FieldDef[] = [
  { id: "h", type: "heading", label: "Datos" },
  { id: "nombre", type: "text", label: "Nombre", required: true },
  { id: "edad", type: "number", label: "Edad" },
  { id: "fecha", type: "date", label: "Fecha" },
  { id: "nivel", type: "select", label: "Nivel", options: ["Bajo", "Alto"], required: true },
  { id: "ok", type: "checkbox", label: "Conforme" },
];

describe("formatos", () => {
  it("los formatos sugeridos son válidos", () => {
    for (const t of STARTER_TEMPLATES) {
      expect(templateInputSchema.safeParse({ name: t.name, description: t.description, fields: t.fields }).success, t.name).toBe(true);
    }
  });

  it("rechaza ids repetidos, select sin opciones y formatos solo de títulos", () => {
    expect(fieldsSchema.safeParse([{ id: "a", type: "text", label: "A" }, { id: "a", type: "text", label: "B" }]).success).toBe(false);
    expect(fieldsSchema.safeParse([{ id: "a", type: "select", label: "A", options: ["Uno"] }]).success).toBe(false);
    expect(fieldsSchema.safeParse([{ id: "a", type: "heading", label: "Solo título" }]).success).toBe(false);
  });
});

describe("validateValues", () => {
  it("un borrador puede quedar incompleto", () => {
    const r = validateValues(fields, { nombre: "Ana" }, { final: false });
    expect(r.ok).toBe(true);
  });

  it("al finalizar exige los obligatorios", () => {
    const r = validateValues(fields, { nombre: "Ana" }, { final: true });
    expect(r).toEqual({ ok: false, errors: ["Falta: Nivel"] });
  });

  it("normaliza tipos y descarta lo desconocido", () => {
    const r = validateValues(fields, { nombre: " Ana ", edad: "31,5", fecha: "2026-10-09", nivel: "Alto", ok: "true", otro: "x" }, { final: true });
    expect(r).toEqual({
      ok: true,
      values: { nombre: "Ana", edad: 31.5, fecha: "2026-10-09", nivel: "Alto", ok: true },
    });
  });

  it("marca número, fecha y opción inválidos", () => {
    const r = validateValues(fields, { nombre: "Ana", edad: "abc", fecha: "9/10/2026", nivel: "Medio" }, { final: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(3);
  });
});

describe("displayValue y folio", () => {
  it("formatea fecha, sí/no y vacíos", () => {
    expect(displayValue(fields[3]!, "2026-10-09")).toBe("09/10/2026");
    expect(displayValue(fields[5]!, true)).toBe("Sí");
    expect(displayValue(fields[5]!, false)).toBe("No");
    expect(displayValue(fields[1]!, null)).toBe("—");
  });
  it("folio con ceros", () => {
    expect(folioOf(7)).toBe("INF-0007");
    expect(folioOf(12345)).toBe("INF-12345");
  });
});

describe("PDF de informes", () => {
  it("wrapText parte por ancho, respeta saltos y corta palabras largas", () => {
    const lines = wrapText("uno dos tres cuatro cinco seis siete ocho nueve diez", 10, 80);
    expect(lines.length).toBeGreaterThan(2);
    expect(wrapText("a\n\nb", 10, 200)).toEqual(["a", "", "b"]);
    expect(wrapText("x".repeat(400), 10, 100).length).toBeGreaterThan(3);
  });

  it("genera un PDF válido y pagina cuando el contenido es largo", () => {
    const long = "Texto del informe con acentos: ñ á é í ó ú ¿? ".repeat(120);
    const pdf = buildDocumentPdf({
      orgName: "Negocio Ejemplo",
      tag: "INF-0001",
      title: "Informe de servicio",
      subtitle: "Revisión de octubre",
      meta: [
        { label: "Folio", value: "INF-0001" },
        { label: "Elaboró", value: "Elena Martínez" },
      ],
      blocks: [
        { kind: "heading", text: "Detalle" },
        { kind: "field", label: "Descripción", value: long },
        { kind: "summary", items: [{ label: "Total", value: "$1,200.00" }, { label: "Citas", value: "12" }] },
        { kind: "table", headers: ["Fecha", "Servicio", "Monto"], rows: Array.from({ length: 80 }, (_, i) => [`0${i}/10`, "Limpieza", "$100"]), align: ["left", "left", "right"] },
      ],
      signatures: [{ label: "Elaboró", name: "Elena" }, { label: "Recibí", name: "Cliente" }],
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const count = Number(/\/Count (\d+)/.exec(text)?.[1]);
    expect(count).toBeGreaterThan(1);
    expect(text).toContain(`Página 1 de ${count}`);
  });

  it("hexToRgb01", () => {
    expect(hexToRgb01("#0d5bff")).toEqual([13 / 255, 91 / 255, 1]);
    expect(hexToRgb01("azul")).toBeUndefined();
  });
});

describe("reportes de datos", () => {
  it("resuelveRange: días de pared del negocio a instantes UTC", async () => {
    const { resolveRange, isReportType } = await import("@/server/reports/data");
    const r = resolveRange("2026-10-01", "2026-10-31", "America/Tijuana");
    // 00:00 en Tijuana (UTC-7 en octubre) = 07:00Z; el fin es exclusivo (1 nov 00:00 local).
    expect(r?.since.toISOString()).toBe("2026-10-01T07:00:00.000Z");
    expect(r?.until.toISOString()).toBe("2026-11-01T07:00:00.000Z");
    expect(isReportType("citas")).toBe(true);
    expect(isReportType("otro")).toBe(false);
  });

  it("rechaza periodos inválidos o mayores a un año", async () => {
    const { resolveRange } = await import("@/server/reports/data");
    expect(resolveRange("2026-10-31", "2026-10-01", "America/Tijuana")).toBeNull();
    expect(resolveRange("10/01/2026", "2026-10-31", "America/Tijuana")).toBeNull();
    expect(resolveRange("2024-01-01", "2026-10-31", "America/Tijuana")).toBeNull();
  });
});
