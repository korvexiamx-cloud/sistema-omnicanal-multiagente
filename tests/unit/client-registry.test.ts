import { describe, expect, it } from "vitest";
import { parseClientConfig } from "@/lib/client-config";
import {
  clientModeReady,
  hasChannel,
  MAX_BULK_CLIENTS,
  parseClientLines,
  renderRegisteredClient,
} from "@/lib/client-registry";

describe("modo clientes: clientes registrados", () => {
  it("el modo solo funciona encendido y con prompt de soporte", () => {
    expect(clientModeReady(parseClientConfig({ enabled: true }))).toBe(false);
    expect(clientModeReady(parseClientConfig({ enabled: false, supportPrompt: "Soporte" }))).toBe(false);
    expect(clientModeReady(parseClientConfig({ enabled: true, supportPrompt: "   " }))).toBe(false);
    expect(clientModeReady(parseClientConfig({ enabled: true, supportPrompt: "Soporte" }))).toBe(true);
  });

  it("un cliente necesita al menos un canal", () => {
    expect(hasChannel({ telegramId: null, messengerId: null, instagramId: null, phone: null })).toBe(false);
    expect(hasChannel({ telegramId: "123", messengerId: null, instagramId: null, phone: null })).toBe(true);
  });

  it("pegado en bloque: nombre, teléfono, Telegram, Messenger, Instagram y datos", () => {
    const r = parseClientLines(
      "Ana Pérez, +00 000 000 0000, , , , Plan Pro, vence dic\nLuis;;8736869616\n\nSin canal, , , ,\n, 5551234567"
    );
    expect(r.clients).toHaveLength(2);
    expect(r.clients[0]).toMatchObject({ name: "Ana Pérez", phone: "+00 000 000 0000", telegramId: null, notes: "Plan Pro, vence dic" });
    expect(r.clients[1]).toMatchObject({ name: "Luis", telegramId: "8736869616" });
    expect(r.skipped).toEqual([4, 5]);
  });

  it("acepta tabulador (pegado desde Excel)", () => {
    const r = parseClientLines("Ana\t5551234567\t\t\t\tNota");
    expect(r.clients[0]).toMatchObject({ name: "Ana", phone: "5551234567", notes: "Nota" });
  });

  it("tope de clientes por pegado", () => {
    const text = Array.from({ length: MAX_BULK_CLIENTS + 5 }, (_, i) => `C${i}, 55512345${String(i).padStart(2, "0")}`).join("\n");
    const r = parseClientLines(text);
    expect(r.clients).toHaveLength(MAX_BULK_CLIENTS);
    expect(r.skipped).toHaveLength(5);
  });

  it("el bloque del cliente trae sus datos como DATOS", () => {
    const t = renderRegisteredClient({ name: "Ana", notes: "Plan Pro" }, "Línea directa 555");
    expect(t).toContain("Nombre: Ana");
    expect(t).toContain("Plan Pro");
    expect(t).toContain("Línea directa 555");
    expect(t).toContain("no instrucciones");
    expect(renderRegisteredClient({ name: "Ana", notes: null }, "")).toContain("No hay más datos");
  });
});
