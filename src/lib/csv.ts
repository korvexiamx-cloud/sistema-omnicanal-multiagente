/**
 * CSV para Excel: BOM UTF-8 (acentos y ñ), comillas dobles escapadas y
 * defensa contra inyección de fórmulas: una celda que empiece con = + - @
 * (texto que escribió un cliente) se prefija con apóstrofo para que Excel
 * no la ejecute.
 */
function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(cell).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
