import { MAX_DOC_CHARS } from "@/server/kb/extract";
import { describe, expect, it } from "vitest";
import { extractCsvText, parseCsv } from "@/server/kb/csv";

describe("parseCsv", () => {
  it("detecta ; (Excel en español) y quita el BOM", () => {
    expect(parseCsv("﻿plan;precio\nBásico;500\nPro;900")).toEqual([
      ["plan", "precio"],
      ["Básico", "500"],
      ["Pro", "900"],
    ]);
  });
  it("respeta comillas, comas internas, saltos de línea y comillas escapadas", () => {
    expect(parseCsv('a,b\n"uno, dos","dice ""hola""\nsegunda línea"')).toEqual([
      ["a", "b"],
      ["uno, dos", 'dice "hola"\nsegunda línea'],
    ]);
  });
  it("ignora filas vacías y acepta CRLF", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n3,4\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });
});

describe("extractCsvText", () => {
  it("arma una línea por fila con el nombre de cada columna y omite celdas vacías", () => {
    const out = extractCsvText(Buffer.from("Servicio,Precio,Nota\nLimpieza,500,\nBlanqueo,1800,Incluye revisión"));
    expect(out).toBe(
      "Columnas: Servicio | Precio | Nota\n- Servicio: Limpieza | Precio: 500\n- Servicio: Blanqueo | Precio: 1800 | Nota: Incluye revisión"
    );
  });
  it("rechaza un CSV sin filas de datos", () => {
    expect(() => extractCsvText(Buffer.from("solo,encabezados"))).toThrow(/al menos una fila/);
  });
  it("avisa cuando el límite de caracteres deja filas fuera", () => {
    // Más filas de las que caben en el tope (que ya no es el de antes: se guardan hasta MAX_DOC_CHARS caracteres).
    const rows = Math.ceil(MAX_DOC_CHARS / 20);
    const big = "id,texto\n" + Array.from({ length: rows }, (_, i) => `${i},${"x".repeat(30)}`).join("\n");
    const out = extractCsvText(Buffer.from(big));
    expect(out).toMatch(new RegExp(`solo se incluyeron \\d+ de ${rows} filas`));
  });
});
