import { describe, expect, it } from "vitest";
import { OfficeError, readDocx, readXlsx, sniffOfficeKind } from "@/lib/office-text";
import { writeZip } from "@/lib/zip-lite";
import { docxBuffer, xlsxBuffer } from "./helpers/file-fixtures";

describe("XLSX", () => {
  it("lee hojas, números, textos y fechas con estilo de fecha", () => {
    const xlsx = xlsxBuffer([
      {
        name: "Ventas",
        rows: [
          ["Producto", "Precio", "Fecha"],
          ["Taza", 120.5, 46307],
          ["Plato & más", 90, 46308],
        ],
        dateCols: [2],
      },
    ]);
    const { sheets } = readXlsx(xlsx);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.name).toBe("Ventas");
    expect(sheets[0]?.rows[0]).toEqual(["Producto", "Precio", "Fecha"]);
    expect(sheets[0]?.rows[1]?.slice(0, 2)).toEqual(["Taza", "120.5"]);
    expect(sheets[0]?.rows[2]?.[0]).toBe("Plato & más");
    // 46307 = 12 de octubre de 2026 en el calendario de Excel
    expect(sheets[0]?.rows[1]?.[2]).toBe("12/10/2026");
  });

  it("omite hojas ocultas y lo dice", () => {
    const { sheets, notes } = readXlsx(
      xlsxBuffer([
        { name: "Visible", rows: [["a"], ["b"]] },
        { name: "Secreta", rows: [["x"]], hidden: true },
      ])
    );
    expect(sheets.map((s) => s.name)).toEqual(["Visible"]);
    expect(notes.join(" ")).toContain("Secreta");
  });

  it("un ZIP que no es un libro de Excel lanza OfficeError", () => {
    expect(() => readXlsx(writeZip([{ name: "otra.txt", data: "x" }]))).toThrow(OfficeError);
    expect(() => readXlsx(Buffer.from("PK\u0003\u0004basura"))).toThrow(OfficeError);
  });

  it("no ejecuta ni sigue fórmulas ni vínculos externos: solo toma el valor guardado", () => {
    const wb = xlsxBuffer([{ name: "H", rows: [["a"], ["b"]] }]);
    const sheet = `<worksheet><sheetData><row r="1"><c r="A1"><f>HYPERLINK("http://evil","x")</f><v>42</v></c></row></sheetData></worksheet>`;
    const files = writeZip([
      { name: "xl/workbook.xml", data: `<workbook xmlns:r="x"><sheets><sheet name="H" r:id="rId1"/></sheets></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>` },
      { name: "xl/worksheets/sheet1.xml", data: sheet },
    ]);
    expect(wb.length).toBeGreaterThan(0);
    expect(readXlsx(files).sheets[0]?.rows).toEqual([["42"]]);
  });

  it("tope de filas por hoja: lee las primeras y avisa", () => {
    const rows: (string | number)[][] = [["n"], ...Array.from({ length: 6000 }, (_, i) => [i])];
    const { sheets, notes } = readXlsx(xlsxBuffer([{ name: "Grande", rows }]));
    expect(sheets[0]?.rows.length).toBe(5000);
    expect(notes.join(" ")).toContain("primeras 5000");
  });
});

describe("DOCX", () => {
  it("lee párrafos y tablas (y las tablas como filas con barras)", () => {
    const docx = docxBuffer(["Contrato de servicios", "Cliente: Ana"], [
      ["Concepto", "Monto"],
      ["Diseño", "$1,500.00"],
    ]);
    const r = readDocx(docx);
    expect(r.text).toContain("Contrato de servicios");
    expect(r.text).toContain("Concepto | Monto");
    expect(r.text).toContain("Diseño | $1,500.00");
    expect(r.tables).toHaveLength(1);
  });

  it("decodifica entidades XML y no revienta con XML mal formado", () => {
    const raw = writeZip([{ name: "word/document.xml", data: "<w:document><w:body><w:p><w:r><w:t>Precio &lt; 5 &amp; m&#225;s &#x00e9;</w:t></w:r></w:p></w:body></w:document>" }]);
    expect(readDocx(raw).text).toBe("Precio < 5 & más é");
    const broken = writeZip([{ name: "word/document.xml", data: "<w:document><w:body><w:p><w:r><w:t>hola" }]);
    expect(() => readDocx(broken)).not.toThrow();
  });

  it("un ZIP sin document.xml lanza OfficeError", () => {
    expect(() => readDocx(writeZip([{ name: "x.txt", data: "a" }]))).toThrow(OfficeError);
  });
});

describe("sniffOfficeKind", () => {
  it("decide por los nombres internos, no por extensión", () => {
    expect(sniffOfficeKind(["xl/workbook.xml", "x"])).toBe("xlsx");
    expect(sniffOfficeKind(["word/document.xml"])).toBe("docx");
    expect(sniffOfficeKind(["ppt/presentation.xml"])).toBe("otro_zip");
  });
});
