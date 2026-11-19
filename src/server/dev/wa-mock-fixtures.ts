import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Archivos de prueba reales para el wa-mock (self-test de la lectura de archivos). Los ids `media-fixture-<nombre>`
 * se sirven desde WA_MOCK_FIXTURES_DIR (por defecto `<tmp>/vocero-wa-mock-fixtures`); el guion E2E deja ahí los
 * PDF/CSV/imágenes/videos que genera. Solo existe tras el gate de mocks (las rutas que lo usan lo exigen).
 */

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv",
  txt: "text/plain",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

export function fixtureDir(): string {
  return process.env.WA_MOCK_FIXTURES_DIR ?? path.join(tmpdir(), "vocero-wa-mock-fixtures");
}

export function isFixtureId(id: string): boolean {
  return /^media-fixture-[\w.-]+$/.test(id) && !id.includes("..");
}

function fileOf(id: string): string {
  return path.join(fixtureDir(), id.replace(/^media-fixture-/, ""));
}

export function fixtureInfo(id: string): { mime: string; size: number } | null {
  if (!isFixtureId(id)) return null;
  const file = fileOf(id);
  if (!existsSync(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase();
  return { mime: MIME[ext] ?? "application/octet-stream", size: statSync(file).size };
}

export function fixtureBytes(id: string): Buffer | null {
  if (!isFixtureId(id)) return null;
  const file = fileOf(id);
  return existsSync(file) ? readFileSync(file) : null;
}
