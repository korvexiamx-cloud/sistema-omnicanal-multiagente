import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { InvoiceDto } from "@/lib/invoice";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import {
  existingInvoiceImages,
  InvoiceImageError,
  isInvoiceImageId,
  toDocumentJpeg,
} from "@/server/invoices/images";

async function png(w = 60, h = 40, alpha = 0.5): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 20, b: 20, alpha } } })
    .png()
    .toBuffer();
}

const inv: InvoiceDto = {
  id: "inv_1",
  folio: 7,
  number: "COT-0007",
  docType: "cotizacion",
  status: "pendiente",
  clientName: "Ana Pérez",
  clientTaxId: "",
  clientEmail: "",
  clientPhone: "",
  clientAddress: "",
  issueDate: "2026-10-10T12:00:00.000Z",
  dueDate: null,
  currency: "MXN",
  items: [
    { description: "Agente de IA + CRM Multicanal", quantity: 1, unitCents: 150000, catalogItemId: "ci_1" },
    { description: "Soporte", quantity: 2, unitCents: 10000 },
  ],
  images: [{ assetId: "invoice-img-abcdef123456" }],
  discountCents: 0,
  taxRateBp: 1600,
  subtotalCents: 170000,
  taxCents: 27200,
  totalCents: 197200,
  paymentMethod: "",
  notes: "",
  paymentInfo: null,
  issuer: {
    businessName: "Sistema Omnicanal",
    legalName: "",
    taxId: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    accentColor: "#0d5bff",
    paymentInstructions: "",
    footerNote: "",
  },
  contactId: null,
  responsibleUserId: null,
  createdAt: "2026-10-10T12:00:00.000Z",
};

describe("imágenes del documento", () => {
  it("cualquier imagen sale como JPEG (con transparencia sobre blanco) y respeta el tope de lado", async () => {
    const out = await toDocumentJpeg(await png(2000, 1000), 500);
    expect(out.data[0]).toBe(0xff);
    expect(out.data[1]).toBe(0xd8);
    expect(out.width).toBe(500);
    expect(out.height).toBe(250);
    const px = await sharp(out.data).raw().toBuffer();
    // rojo al 50 % sobre blanco = rosado: el canal verde sube bastante respecto al original (20)
    expect(px[1]!).toBeGreaterThan(100);
  });

  it("no agranda una imagen chica", async () => {
    const out = await toDocumentJpeg(await png(60, 40), 1400);
    expect([out.width, out.height]).toEqual([60, 40]);
  });

  it("rechaza lo que no es una imagen", async () => {
    await expect(toDocumentJpeg(Buffer.from("esto no es una imagen"))).rejects.toBeInstanceOf(InvoiceImageError);
  });

  it("solo aceptan ids con el prefijo propio", async () => {
    expect(isInvoiceImageId("invoice-img-abcdef123456")).toBe(true);
    expect(isInvoiceImageId("../../etc/passwd")).toBe(false);
    expect(isInvoiceImageId("catalog-cat_1")).toBe(false);
    expect(await existingInvoiceImages("org_1", ["../x", "catalog-1", "invoice-img-no-existe-aqui"])).toEqual([]);
  });
});

describe("PDF con imágenes", () => {
  async function pic() {
    const o = await toDocumentJpeg(await png(80, 50));
    return { jpeg: o.data, width: o.width, height: o.height };
  }

  it("sin imágenes sale igual que siempre (solo texto)", () => {
    const s = renderInvoicePdf(inv).toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s).not.toContain("/DCTDecode");
    expect(s).not.toContain("/XObject");
  });

  it("incrusta logotipo, foto del concepto y fotos del documento", async () => {
    const p = await pic();
    const pdf = renderInvoicePdf(inv, { logo: p, items: [p, null], images: [p, p] });
    const s = pdf.toString("latin1");
    expect((s.match(/\/DCTDecode/g) ?? []).length).toBe(4);
    expect(s).toContain("/Im0 ");
    expect(s).toContain("/Im3 ");
    expect(s).toContain(" Do Q");
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    // El xref apunta a los objetos de verdad: el primero empieza donde dice la tabla.
    const start = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(start, start + 4)).toBe("xref");
    const first = Number(/0000000000 65535 f \n(\d{10}) /.exec(s)![1]);
    expect(s.slice(first, first + 7)).toBe("1 0 obj");
    // Los bytes del JPEG viajan intactos dentro del PDF.
    expect(pdf.includes(p.jpeg)).toBe(true);
  });

  it("un concepto sin foto no mueve a los demás (el arreglo va por posición)", async () => {
    const p = await pic();
    const withFirst = renderInvoicePdf(inv, { items: [null, p] }).toString("latin1");
    expect((withFirst.match(/\/DCTDecode/g) ?? []).length).toBe(1);
  });
});
