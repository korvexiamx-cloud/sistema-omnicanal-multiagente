import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { prepareLogo } from "@/server/admin/pdf-image";
import { buildStatementPdf, type StatementData } from "@/server/admin/statement-pdf";

const base: StatementData = {
  issuerName: "Sistema Omnicanal",
  issuedAt: new Date("2026-09-21T12:00:00Z"),
  statementNumber: "EC-20260921-AB12",
  client: {
    name: "Taller Peña (Hijos)",
    ownerName: "Irwing Rodríguez",
    ownerEmail: "realidadesfinancierasmxli@gmail.com",
    createdAt: new Date("2026-09-17T12:00:00Z"),
  },
  plan: { name: "Agente de IA para WhatsApp", amountCents: 150000, currency: "MXN", cycle: "mensual" },
  statusLabel: "Al corriente",
  statusTone: "ok",
  nextPaymentDueAt: new Date("2026-10-19T12:00:00Z"),
  payments: [
    {
      folio: "KVX-000001",
      paidAt: new Date("2026-09-20T18:00:00Z"),
      concept: "Agente de IA para WhatsApp",
      periodFrom: new Date("2026-09-19T12:00:00Z"),
      periodTo: new Date("2026-10-19T12:00:00Z"),
      method: "Transferencia",
      amountCents: 150000,
      currency: "MXN",
    },
  ],
};

describe("buildStatementPdf", () => {
  it("genera un PDF válido con xref consistente", () => {
    const pdf = buildStatementPdf(base);
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    // cada offset del xref apunta a "N 0 obj"
    const entries = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n /g)];
    entries.forEach((m, i) => {
      const off = Number(m[1]);
      expect(text.slice(off, off + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`));
    });
  });

  it("escapa paréntesis y conserva acentos", () => {
    const text = buildStatementPdf(base).toString("latin1");
    expect(text).toContain("Rodr\u00edguez"); // í en Latin-1
    expect(text).toContain("Taller Pe\u00f1a \\(Hijos\\)");
  });

  it("recorta con puntos suspensivos un nombre demasiado largo en vez de encimarlo", () => {
    const long = { ...base, client: { ...base.client, name: "REALIDADES FINANCIERAS Y ASESORES ASOCIADOS DEL NOROESTE" } };
    const text = buildStatementPdf(long).toString("latin1");
    expect(text).not.toContain("DEL NOROESTE");
    expect(text).toContain(""); // … en WinAnsi
  });

  it("pagina cuando hay muchos pagos y numera las páginas", () => {
    const many = { ...base, payments: Array.from({ length: 60 }, (_, i) => ({ ...base.payments[0]!, folio: `KVX-${String(i + 1).padStart(6, "0")}` })) };
    const text = buildStatementPdf(many).toString("latin1");
    const count = Number(/\/Count (\d+)/.exec(text)![1]);
    expect(count).toBeGreaterThan(1);
    expect(text).toContain(`de ${count})`);
  });

  it("sin pagos avisa que no hay registros", () => {
    const text = buildStatementPdf({ ...base, payments: [] }).toString("latin1");
    expect(text).toContain("no hay pagos registrados");
  });

  if (process.env.DUMP_STATEMENT_PDF) {
    it("volcado de ejemplo", () => {
      const big = {
        ...base,
        client: { ...base.client, name: "REALIDADES FINANCIERAS (Peña & Hijos)" },
        payments: [
          ...base.payments,
          { ...base.payments[0]!, folio: "KVX-000002", method: "Transferencia SPEI", concept: "Agente de IA para WhatsApp — plan mensual" },
        ],
      };
      writeFileSync(process.env.DUMP_STATEMENT_PDF!, buildStatementPdf(big));
    });
  }
});

/** PNG RGBA sintético de w×h: filtro 0, degradado horizontal, mitad derecha transparente. */
function makePng(w: number, h: number, colorType = 6): Buffer {
  const ch = colorType === 6 ? 4 : 3;
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * ch);
    for (let x = 0; x < w; x++) {
      row[1 + x * ch] = Math.round((x / w) * 255);
      row[2 + x * ch] = 40;
      row[3 + x * ch] = 200;
      if (ch === 4) row[4 + x * ch] = x < w / 2 ? 255 : 0;
    }
    rows.push(row);
  }
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    return Buffer.concat([len, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]); // CRC no se valida
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("prepareLogo", () => {
  it("decodifica un PNG RGBA y separa el canal alfa", () => {
    const img = prepareLogo(makePng(8, 4))!;
    expect(img).not.toBeNull();
    expect([img.width, img.height]).toEqual([8, 4]);
    expect(img.filter).toBe("FlateDecode");
    expect(img.alpha).not.toBeNull();
  });

  it("un PNG RGB opaco no lleva canal alfa", () => {
    const img = prepareLogo(makePng(8, 4, 2))!;
    expect(img.alpha).toBeNull();
  });

  it("reduce un logo grande a un tamaño razonable", () => {
    const img = prepareLogo(makePng(2048, 2048))!;
    expect(Math.max(img.width, img.height)).toBeLessThanOrEqual(512);
  });

  it("acepta JPEG (lee sus dimensiones) y rechaza lo desconocido", () => {
    // SOI + SOF0 (alto 20, ancho 30, 3 componentes)
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x14, 0x00, 0x1e, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const img = prepareLogo(jpeg)!;
    expect([img.width, img.height, img.filter]).toEqual([30, 20, "DCTDecode"]);
    expect(prepareLogo(Buffer.from("<svg></svg>"))).toBeNull();
  });

  it("el PDF con logo es válido y referencia la imagen", () => {
    const logo = prepareLogo(makePng(16, 16))!;
    const text = buildStatementPdf({ ...base, logo, accent: [0.1, 0.3, 0.6] }).toString("latin1");
    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/SMask");
    expect(text).toContain("/Im1 Do");
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
  });

  const real = process.env.REAL_LOGO;
  if (real && existsSync(real)) {
    it("decodifica el logo real", () => {
      const img = prepareLogo(readFileSync(real))!;
      expect(img).not.toBeNull();
      if (process.env.DUMP_STATEMENT_PDF) {
        writeFileSync(
          process.env.DUMP_STATEMENT_PDF,
          buildStatementPdf({ ...base, client: { ...base.client, name: "REALIDADES FINANCIERAS" }, logo: img, accent: [0.247, 0.349, 0.447] })
        );
      }
    });
  }
});
