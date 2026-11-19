import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { DEFAULT_ZIP_LIMITS, listZip, looksLikeZip, readZip, writeZip, ZipError } from "@/lib/zip-lite";

describe("zip-lite", () => {
  it("escribe y lee un ZIP con y sin compresión", () => {
    const zip = writeZip([
      { name: "a.txt", data: "hola" },
      { name: "dir/b.txt", data: "x".repeat(5000), deflate: true },
      { name: "c.bin", data: Buffer.from([1, 2, 3]), deflate: false },
    ]);
    expect(looksLikeZip(zip)).toBe(true);
    const files = readZip(zip, () => true);
    expect(files.get("a.txt")?.toString()).toBe("hola");
    expect(files.get("dir/b.txt")?.length).toBe(5000);
    expect([...(files.get("c.bin") ?? [])]).toEqual([1, 2, 3]);
  });

  it("solo abre las entradas que se piden", () => {
    const zip = writeZip([
      { name: "keep.xml", data: "<a/>" },
      { name: "skip.xml", data: "<b/>" },
    ]);
    expect([...readZip(zip, (n) => n === "keep.xml").keys()]).toEqual(["keep.xml"]);
  });

  it("corta una bomba de compresión por lo realmente descomprimido, no por lo declarado", () => {
    const zip = writeZip([{ name: "bomba.xml", data: Buffer.alloc(50 * 1024 * 1024, 0x61) }]);
    expect(zip.length).toBeLessThan(200_000);
    expect(() => readZip(zip, () => true, { ...DEFAULT_ZIP_LIMITS, maxEntryBytes: 1024 * 1024 })).toThrow(ZipError);
  });

  it("respeta el tope total entre entradas", () => {
    const zip = writeZip([
      { name: "a", data: Buffer.alloc(600_000, 1) },
      { name: "b", data: Buffer.alloc(600_000, 2) },
    ]);
    expect(() => readZip(zip, () => true, { maxEntries: 10, maxEntryBytes: 1_000_000, maxTotalBytes: 1_000_000 })).toThrow(ZipError);
  });

  it("rechaza demasiadas entradas", () => {
    const zip = writeZip(Array.from({ length: 30 }, (_, i) => ({ name: `f${i}`, data: "x" })));
    expect(() => listZip(zip, { ...DEFAULT_ZIP_LIMITS, maxEntries: 10 })).toThrow(ZipError);
  });

  it("rechaza entradas cifradas", () => {
    const zip = writeZip([{ name: "secreto.xml", data: "x" }]);
    // Marca el bit de cifrado en el directorio central.
    const idx = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    zip.writeUInt16LE(zip.readUInt16LE(idx + 8) | 1, idx + 8);
    expect(() => readZip(zip, () => true)).toThrow(/cifrada/);
  });

  it("archivos corruptos o truncados lanzan ZipError, nunca otra cosa", () => {
    const zip = writeZip([{ name: "a.xml", data: "<hola/>".repeat(100) }]);
    for (const bad of [Buffer.alloc(0), Buffer.from("no es un zip"), zip.subarray(0, zip.length - 10), zip.subarray(0, 40), Buffer.concat([zip.subarray(0, 20), Buffer.alloc(200, 0xff)])]) {
      expect(() => readZip(bad, () => true)).toThrow(ZipError);
    }
  });

  it("un deflate dañado dentro de una entrada válida se reporta", () => {
    const raw = Buffer.from("contenido");
    const zip = writeZip([{ name: "a", data: raw }]);
    const comp = deflateRawSync(raw);
    const at = zip.indexOf(comp);
    zip[at] = 0xff;
    zip[at + 1] = 0xff;
    expect(() => readZip(zip, () => true)).toThrow(ZipError);
  });

  it("un ZIP con el offset de la entrada fuera de rango no se sale del buffer", () => {
    const zip = writeZip([{ name: "a", data: "hola" }]);
    const cen = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    zip.writeUInt32LE(0x7fffffff, cen + 42);
    expect(() => readZip(zip, () => true)).toThrow(ZipError);
  });
});
