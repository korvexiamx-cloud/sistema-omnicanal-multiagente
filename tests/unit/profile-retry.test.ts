import { beforeEach, describe, expect, it, vi } from "vitest";

/** Cuándo se le pregunta a Meta el perfil: contacto nuevo o con nombre de respaldo, como máximo una vez por hora. */

let row: { name: string; nameSource: "perfil" | "manual" } | undefined;

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(row ? [row] : []) }) }) }),
  }),
  schema: { contact: { name: "name", nameSource: "nameSource", organizationId: "o", channel: "c", waIdentity: "w" } },
}));

const HOUR = 60 * 60 * 1000;

describe("¿hay que pedirle el perfil a Meta?", () => {
  beforeEach(() => {
    row = undefined;
  });

  it("un contacto nuevo siempre", async () => {
    const { needsProfile } = await import("@/server/inbox/profile-retry");
    expect(await needsProfile("org_a", "messenger", "fb:1", 1_000)).toBe(true);
  });

  it("uno con nombre real o editado a mano, nunca", async () => {
    const { needsProfile } = await import("@/server/inbox/profile-retry");
    row = { name: "Ana López", nameSource: "perfil" };
    expect(await needsProfile("org_a", "instagram", "ig:2", 1_000)).toBe(false);
    row = { name: "Contacto de Instagram", nameSource: "manual" };
    expect(await needsProfile("org_a", "instagram", "ig:3", 1_000)).toBe(false);
  });

  it("con el nombre de respaldo se reintenta, pero como máximo UNA vez por hora por contacto", async () => {
    const { needsProfile } = await import("@/server/inbox/profile-retry");
    row = { name: "Contacto de Messenger", nameSource: "perfil" };
    const t0 = 10 * HOUR;
    expect(await needsProfile("org_a", "messenger", "fb:4", t0)).toBe(true);
    expect(await needsProfile("org_a", "messenger", "fb:4", t0 + 10 * 60_000)).toBe(false);
    expect(await needsProfile("org_a", "messenger", "fb:4", t0 + HOUR + 1)).toBe(true);
    // otro contacto no se ve afectado
    expect(await needsProfile("org_a", "messenger", "fb:5", t0 + 10 * 60_000)).toBe(true);
  });

  it("Messenger e Instagram llevan cuentas separadas", async () => {
    const { needsProfile } = await import("@/server/inbox/profile-retry");
    row = { name: "Contacto de Messenger", nameSource: "perfil" };
    const t0 = 20 * HOUR;
    expect(await needsProfile("org_b", "messenger", "x:1", t0)).toBe(true);
    expect(await needsProfile("org_b", "instagram", "x:1", t0)).toBe(true);
  });
});
