import { describe, expect, it } from "vitest";
import { ExtractError, extractUrlText, MAX_DOC_CHARS } from "@/server/kb/extract";

describe("extractUrlText", () => {
  it("rechaza URLs mal formadas antes de intentar red", async () => {
    await expect(extractUrlText("no-es-una-url")).rejects.toThrow(ExtractError);
  });

  it("rechaza protocolos que no sean http/https", async () => {
    await expect(extractUrlText("ftp://ejemplo.com/archivo")).rejects.toThrow(ExtractError);
  });
});

describe("MAX_DOC_CHARS", () => {
  it("es un límite positivo consistente con el aviso de tamaño del KB", () => {
    expect(MAX_DOC_CHARS).toBeGreaterThan(0);
  });
});
