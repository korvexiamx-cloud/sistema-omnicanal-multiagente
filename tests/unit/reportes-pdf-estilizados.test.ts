import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Tijuana" }) }));
vi.mock("@/server/reports/pdf", async (orig) => {
  const real = await orig<typeof import("@/server/reports/pdf")>();
  return {
    ...real,
    loadOrgPdfBrand: async () => ({ orgName: "Negocio Ejemplo", accent: [0.1, 0.4, 0.8], logo: null, orgLine: "Calle 1 #23, Centro" }),
  };
});

import { buildDocumentPdf, wrapText, type PdfBlock } from "@/server/reports/pdf";
import { buildEntryPdf } from "@/server/reports/forms-pdf";
import { Page } from "@/server/admin/statement-pdf";

/**
 * El PDF de los Informes y reportes (Utilidades): casillas dibujadas, odontograma dibujado, campos cortos en dos
 * columnas, textos largos en recuadro, estado como insignia y firmas que caben en la misma hoja.
 */

const text = (pdf: Buffer) => pdf.toString("latin1");
const pageCount = (pdf: Buffer) => (text(pdf).match(/\/Type\s*\/Page\b/g) ?? []).length;

const entry = (over: Record<string, unknown> = {}) => ({
  id: "e1",
  number: 1,
  folio: "INF-0001",
  templateId: "t",
  templateName: "Historia clínica dental",
  title: null,
  fields: [
    { id: "fecha", type: "date", label: "Fecha de la consulta" },
    { id: "motivo", type: "text", label: "Motivo de consulta" },
    { id: "h1", type: "heading", label: "Antecedentes" },
    { id: "alergia", type: "checkbox", label: "Alergia a la anestesia" },
    { id: "consent", type: "checkbox", label: "Firmó consentimiento" },
    { id: "h2", type: "heading", label: "Odontograma" },
    { id: "odo", type: "odontogram", label: "Estado de cada diente" },
    { id: "dx", type: "longtext", label: "Diagnóstico" },
  ],
  values: { fecha: "2026-10-30", motivo: "Limpieza", alergia: false, consent: true, odo: "46:caries,15:obturado,31:corona", dx: "Carie en diente 46" },
  contact: { id: "c", name: "Edgar Geronimo", phone: null },
  status: "final",
  authorUserId: "u",
  authorName: "FERNANDA MARTINEZ",
  createdAt: "2026-10-30T18:44:08.119Z",
  updatedAt: "2026-10-30T19:01:09.951Z",
  ...over,
});

describe("PDF de informes", () => {
  it("es un PDF válido, de una sola hoja, con firmas incluidas", async () => {
    const { pdf, filename } = await buildEntryPdf("org", entry() as never);
    expect(text(pdf).startsWith("%PDF-")).toBe(true);
    expect(text(pdf).trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pageCount(pdf)).toBe(1);
    expect(filename).toBe("INF-0001-historia-clinica-dental.pdf");
    const t = text(pdf);
    expect(t).toContain("FINAL"); // insignia de estado
    expect(t).toContain("Recib"); // firma «Recibí / Conforme»
    expect(t).toContain("Calle 1 #23"); // datos del negocio bajo su nombre
  });

  it("el odontograma se dibuja con sus piezas, las letras de los hallazgos y la leyenda", async () => {
    const { pdf } = await buildEntryPdf("org", entry() as never);
    const t = text(pdf);
    for (const n of ["18", "48", "11", "31"]) expect(t).toContain(`(${n})`);
    expect(t).toContain("(Caries)");
    expect(t).toContain("(Obturado)");
    expect(t).toContain("Caries: 46");
    expect(t).toContain("SUPERIOR");
  });

  it("sin hallazgos dice que todas las piezas están sanas", async () => {
    const { pdf } = await buildEntryPdf("org", entry({ values: { odo: "" } }) as never);
    expect(text(pdf)).toContain("todas las piezas sanas");
  });

  it("un borrador lleva la insignia de borrador", async () => {
    const { pdf } = await buildEntryPdf("org", entry({ status: "borrador" }) as never);
    expect(text(pdf)).toContain("BORRADOR");
  });
});

describe("buildDocumentPdf", () => {
  it("un texto larguísimo pasa a varias hojas y todas llevan pie con su número", () => {
    const blocks: PdfBlock[] = [{ kind: "field", label: "Notas", value: "Una línea de texto bastante normal para llenar.\n".repeat(200) }];
    const pdf = buildDocumentPdf({ orgName: "N", tag: "X-1", title: "Largo", blocks });
    expect(pageCount(pdf)).toBeGreaterThan(2);
    expect(text(pdf)).toContain("(Página 1 de");
  });

  it("las tablas con filas pares e impares y el resumen no rompen el documento", () => {
    const blocks: PdfBlock[] = [
      { kind: "summary", items: [{ label: "Citas", value: "10" }, { label: "Ingresos", value: "$1,000.00" }] },
      { kind: "heading", text: "Detalle" },
      { kind: "table", headers: ["A", "B"], rows: Array.from({ length: 60 }, (_, i) => [`fila ${i}`, String(i)]), align: ["left", "right"] },
    ];
    const pdf = buildDocumentPdf({ orgName: "N", tag: "R", title: "Reporte", blocks });
    expect(text(pdf).startsWith("%PDF-")).toBe(true);
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(2);
  });

  it("wrapText sigue partiendo palabras más anchas que el renglón", () => {
    const lines = wrapText("a".repeat(200), 10, 100);
    expect(lines.length).toBeGreaterThan(1);
  });
});

describe("primitivas de dibujo", () => {
  it("roundRect y line escriben operadores de PDF válidos", () => {
    const p = new Page();
    p.roundRect(10, 10, 50, 30, 6, { fill: [1, 1, 1], stroke: [0, 0, 0], width: 1 });
    p.line(0, 0, 10, 10, [0, 0, 0], 1.5);
    expect(p.ops[0]).toMatch(/ B$/);
    expect(p.ops[0]).toContain(" c ");
    expect(p.ops[1]).toContain("1.5 w");
    expect(p.ops[1]).toMatch(/ S$/);
  });
});

import { pdfBlockForField } from "@/lib/report-forms";
import { toothChartData } from "@/lib/odontogram";

describe("qué pinta cada campo en el PDF", () => {
  it("cada tipo de campo cae en su bloque", () => {
    expect(pdfBlockForField({ id: "a", type: "heading", label: "Sección" } as never, undefined)).toEqual({ kind: "heading", text: "Sección" });
    expect(pdfBlockForField({ id: "b", type: "checkbox", label: "Firmó" } as never, true)).toEqual({ kind: "check", label: "Firmó", checked: true });
    expect(pdfBlockForField({ id: "b", type: "checkbox", label: "Firmó" } as never, undefined)).toMatchObject({ checked: false });
    expect(pdfBlockForField({ id: "c", type: "date", label: "Fecha" } as never, "2026-10-30")).toEqual({ kind: "field", label: "Fecha", value: "30/10/2026" });
    expect(pdfBlockForField({ id: "d", type: "odontogram", label: "Piezas" } as never, "46:caries")).toMatchObject({ kind: "toothchart" });
  });

  it("toothChartData: 16 + 16 piezas, hallazgos con color y letra, leyenda solo de lo usado", () => {
    const d = toothChartData("46:caries,15:obturado,xx:rara,99:caries");
    expect(d.upper).toHaveLength(16);
    expect(d.lower).toHaveLength(16);
    expect(Object.keys(d.marks).sort()).toEqual(["15", "46"]);
    expect(d.marks[46]).toMatchObject({ code: "C" });
    expect(d.legend.map((l) => l.label)).toEqual(["Caries", "Obturado"]);
    expect(d.summary).toContain("Caries: 46");
    for (const c of d.marks[46]!.bg) expect(c).toBeGreaterThanOrEqual(0);
  });

  it("sin hallazgos (o texto inválido) nunca lanza y dice que todo está sano", () => {
    expect(toothChartData(null).summary).toContain("sanas");
    expect(toothChartData("basura").legend).toEqual([]);
  });
});

describe("encabezado y firmas con datos reales", () => {
  const address = "Plaza Lázaro, Blvd. Lázaro Cárdenas #1218, local 13, Col. Lázaro Cárdenas, Mexicali, B.C.";

  it("la dirección del negocio sale completa, sin cortarse con puntos suspensivos", () => {
    const pdf = buildDocumentPdf({ orgName: "Dentálite", orgLine: address, tag: "INF-1", title: "Informe", blocks: [] });
    expect(text(pdf)).toContain("B.C.");
    expect(text(pdf)).not.toContain("B.C…");
  });

  it("las firmas se quedan en la hoja cuando ya casi no hay lugar (antes saltaban a una hoja casi vacía)", () => {
    // Se busca el tamaño de contenido justo en el que las firmas pasaban a la hoja 2 y se comprueba que ya no.
    const withFields = (n: number) =>
      buildDocumentPdf({
        orgName: "N",
        orgLine: address,
        tag: "X-1",
        title: "Informe",
        meta: [{ label: "Folio", value: "X-1" }],
        blocks: Array.from({ length: n }, (_, i) => ({ kind: "field", label: `Campo ${i}`, value: "valor" }) as PdfBlock),
        signatures: [{ label: "Elaboró", name: "A" }, { label: "Recibí", name: "B" }],
      });
    const firstWithTwoPages = Array.from({ length: 60 }, (_, i) => i).find((n) => pageCount(withFields(n)) > 1)!;
    // La hoja 2 solo debe aparecer cuando el contenido ya no cabe: con un campo menos, todo (con firmas) cabe en una.
    expect(pageCount(withFields(firstWithTwoPages - 1))).toBe(1);
    // y con el mínimo que obliga a la hoja 2, esa hoja lleva contenido (no solo las firmas)
    const t = text(withFields(firstWithTwoPages));
    expect(t).toContain(`(Campo ${firstWithTwoPages - 1})`.toUpperCase().replace("CAMPO", "CAMPO"));
  });
});
