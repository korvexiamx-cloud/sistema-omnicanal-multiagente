import { describe, expect, it } from "vitest";
import { dueLabel, invoicePdfFileName, renderInvoicePdf } from "@/lib/invoice-pdf";
import { hexToRgb, PdfDoc, textWidth, wrapText } from "@/lib/pdf-lite";
import { invoiceFileBase, type InvoiceDto } from "@/lib/invoice";

// Cast: el DTO gana campos opcionales con el tiempo (p. ej. paymentInfo) y la prueba solo necesita lo que se imprime.
const base = {
  id: "inv_1",
  folio: 7,
  number: "COT-0007",
  docType: "cotizacion",
  status: "pendiente",
  clientName: "María Peña Núñez",
  clientTaxId: "",
  clientEmail: "maria@example.com",
  clientPhone: "+52 462 123 4567",
  clientAddress: "Av. Siempre Viva 742, Irapuato",
  issueDate: "2026-10-10T18:00:00.000Z",
  dueDate: "2026-10-25T18:00:00.000Z",
  currency: "MXN",
  items: [
    { description: "Servicio A profundo", quantity: 1, unitCents: 85000 },
    { description: "Servicio B (sesión de 60 min) — incluye kit de mantenimiento para casa", quantity: 2, unitCents: 250000 },
  ],
  discountCents: 10000,
  taxRateBp: 1600,
  subtotalCents: 585000,
  taxCents: 0,
  totalCents: 0,
  paymentMethod: "Transferencia",
  notes: "Precios sujetos a revisión clínica.",
  issuer: {
    businessName: "Clínica Sonrisa",
    legalName: "Sonrisa SA de CV",
    taxId: "SSO010101AAA",
    address: "Calle 5 de Mayo 10, Centro",
    phone: "462 000 0000",
    email: "hola@sonrisa.mx",
    website: "sonrisa.mx",
    accentColor: "#0d5bff",
    paymentInstructions: "CLABE 012345678901234567",
    footerNote: "Gracias por confiar en nosotros.",
  },
  contactId: null,
  responsibleUserId: null,
  createdAt: "2026-10-10T18:00:00.000Z",
} as unknown as InvoiceDto;

describe("pdf-lite", () => {
  it("genera un PDF válido: cabecera, xref y EOF", () => {
    const doc = new PdfDoc();
    doc.text(40, 60, "Hola (mundo) \\ ñandú ¿qué tal? 50% — “ok”", { size: 12, bold: true });
    doc.rect(40, 80, 100, 20, [10, 20, 30]);
    doc.line(40, 120, 200, 120);
    const buf = doc.toBuffer();
    const s = buf.toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("/Type /Catalog");
    expect(s).toContain("/Count 1");
    // El startxref apunta exactamente a la tabla xref.
    const at = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(at, at + 4)).toBe("xref");
    // Los paréntesis y la diagonal del texto van escapados.
    expect(s).toContain("\\(mundo\\) \\\\");
  });

  it("mide y parte texto", () => {
    expect(textWidth("iii", 10)).toBeLessThan(textWidth("WWW", 10));
    expect(textWidth("Hola", 10, true)).toBeGreaterThan(textWidth("Hola", 10, false));
    const lines = wrapText("uno dos tres cuatro cinco seis siete ocho nueve diez", 80, 10);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, 10)).toBeLessThanOrEqual(80 + 0.01);
    // Una palabra más ancha que el renglón se corta, no se desborda.
    for (const l of wrapText("x".repeat(200), 60, 10)) expect(textWidth(l, 10)).toBeLessThanOrEqual(60 + 0.01);
  });

  it("colores hex", () => {
    expect(hexToRgb("#0d5bff")).toEqual([13, 91, 255]);
    expect(hexToRgb("nope", [1, 2, 3])).toEqual([1, 2, 3]);
  });
});

describe("renderInvoicePdf", () => {
  it("una cotización con partidas, totales y vigencia", () => {
    const pdf = renderInvoicePdf(base).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("COTIZACI\xd3N"); // WinAnsi: Ó
    expect(pdf).toContain("COT-0007");
    expect(pdf).toContain("V\xe1lida hasta");
    expect(pdf).toContain("Mar\xeda Pe\xf1a N\xfa\xf1ez");
    expect(pdf).toContain("TOTAL");
  });

  it("un documento muy largo pasa a más páginas", () => {
    const many = { ...base, items: Array.from({ length: 80 }, (_, i) => ({ description: `Servicio ${i + 1}`, quantity: 1, unitCents: 1000 })) };
    const pdf = renderInvoicePdf(many).toString("latin1");
    const count = Number(/\/Count (\d+)/.exec(pdf)![1]);
    expect(count).toBeGreaterThan(1);
  });

  it("etiqueta de vigencia y nombre del archivo", () => {
    expect(dueLabel("cotizacion")).toBe("Válida hasta");
    expect(dueLabel("recibo")).toBe("Vence");
    expect(invoicePdfFileName(base)).toBe("Cotizacion-COT-0007.pdf");
    // El título de la ventana de impresión es el nombre del PDF sin extensión.
    expect(invoiceFileBase(base)).toBe("Cotizacion-COT-0007");
    expect(invoiceFileBase({ ...base, docType: "recibo", number: "OCRM-0003" })).toBe("Recibo-OCRM-0003");
  });
});
