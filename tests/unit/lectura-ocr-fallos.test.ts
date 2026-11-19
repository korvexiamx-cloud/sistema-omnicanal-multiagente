import { afterEach, describe, expect, it } from "vitest";
import { shutdownOcr } from "@/server/documents/ocr";
import { understandFile } from "@/server/documents/understand";
import { textPng } from "./helpers/file-fixtures";

/**
 * Si el OCR no puede arrancar (idioma ausente, ruta mala), la lectura se degrada a «ilegible» con un motivo: ni
 * lanza, ni deja un error sin atrapar que tumbaría el proceso del CRM (vitest falla la corrida si hay uno).
 */
afterEach(() => {
  delete process.env.OCR_LANG_PATH;
  shutdownOcr();
});

describe("el OCR que no arranca", () => {
  it("una foto con un idioma que no existe sale como ilegible, sin excepciones sueltas", async () => {
    process.env.OCR_LANG_PATH = "/ruta/que/no/existe";
    shutdownOcr();
    const i = await understandFile(textPng(["Total: $100.00", "Comprobante de pago"]), "foto.png");
    expect(i.status).toBe("ilegible");
    // Dejamos pasar un instante para que un evento de error tardío del worker, si lo hubiera, salga a la luz.
    await new Promise((r) => setTimeout(r, 500));
  }, 60_000);

  it("y el siguiente archivo, con el OCR bien configurado, vuelve a leer (el worker roto se descartó)", async () => {
    const i = await understandFile(textPng(["Comprobante de transferencia SPEI", "Monto: $100.00", "Banco: BBVA"]), "foto.png");
    expect(i.status).toBe("ok");
    expect(i.keyFacts.amount).toBe("$100.00");
  }, 60_000);
});
