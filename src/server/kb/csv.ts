import { ExtractError, MAX_DOC_CHARS } from "@/server/kb/extract";

/**
 * CSV → texto para el knowledge base. Sin dependencias: el formato que suben
 * los negocios (precios, inventario, preguntas frecuentes exportadas de Excel)
 * es simple, pero Excel en español exporta con `;` y con comillas, así que se
 * detecta el separador y se respetan campos entre comillas (con saltos de
 * línea y `""` escapadas).
 */

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts: [string, number][] = [",", ";", "\t", "|"].map((d) => [
    d,
    firstLine.split(d).length - 1,
  ]);
  const delimiter = counts.sort((a, b) => b[1] - a[1])[0]![1] > 0 ? counts[0]![0] : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Una línea por fila: `- Columna: valor | Columna: valor`. Las celdas vacías se omiten. */
export function extractCsvText(data: Buffer): string {
  const rows = parseCsv(data.toString("utf8"));
  if (rows.length < 2) {
    throw new ExtractError("El CSV debe tener una fila de encabezados y al menos una fila de datos");
  }
  const header = rows[0]!.map((h, i) => h.trim() || `Columna ${i + 1}`);
  const lines: string[] = [`Columnas: ${header.join(" | ")}`];
  let included = 0;
  let size = lines[0]!.length;
  for (const r of rows.slice(1)) {
    const line =
      "- " +
      r
        .map((cell, i) => [header[i] ?? `Columna ${i + 1}`, cell.trim()] as const)
        .filter(([, v]) => v !== "")
        .map(([k, v]) => `${k}: ${v.replace(/\s*\n\s*/g, " ")}`)
        .join(" | ");
    if (size + line.length + 1 > MAX_DOC_CHARS) break;
    lines.push(line);
    size += line.length + 1;
    included++;
  }
  const total = rows.length - 1;
  if (included < total) {
    lines.push(
      `[…solo se incluyeron ${included} de ${total} filas por el límite de ${MAX_DOC_CHARS.toLocaleString("es-MX")} caracteres; divide el archivo para cargar el resto]`
    );
  }
  return lines.join("\n");
}
