import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Borrar un lugar o una persona: con citas futuras agendadas se rechaza; si no, se borran antes SUS BLOQUEOS (el
 * `ON DELETE SET NULL` los convertiría en bloqueos de todo el negocio) y luego el recurso.
 */

let exists: unknown[] = [];
let future: unknown[] = [];
const deleted: string[] = [];

vi.mock("@/lib/db", () => {
  const tableName = (t: unknown) => (t as { __n: string }).__n;
  const tx = {
    select: (fields: Record<string, unknown>) => ({
      from: () => ({
        where: () => ("n" in fields ? Promise.resolve(future) : { limit: () => Promise.resolve(exists) }),
      }),
    }),
    delete: (t: unknown) => ({
      where: () => {
        deleted.push(tableName(t));
        return Promise.resolve();
      },
    }),
  };
  return {
    getDb: () => ({ transaction: async (fn: (t: unknown) => unknown) => fn(tx) }),
    schema: {
      booking: { __n: "booking", organizationId: "o", locationId: "l", professionalId: "p", kind: "k", status: "s", scheduledAt: "t" },
      agendaLocation: { __n: "agendaLocation", organizationId: "o", id: "id" },
      agendaProfessional: { __n: "agendaProfessional", organizationId: "o", id: "id" },
    },
  };
});
vi.mock("@/server/agenda/settings", () => ({ normalizeWeeklyHours: (x: unknown) => x }));

describe("deleteLocation / deleteProfessional", () => {
  beforeEach(() => {
    exists = [{ id: "x" }];
    future = [{ n: 0 }];
    deleted.length = 0;
  });

  it("con citas futuras agendadas se rechaza (ResourceInUseError) y no se borra nada", async () => {
    const { deleteLocation, deleteProfessional, ResourceInUseError } = await import("@/server/agenda/resources");
    future = [{ n: 2 }];
    await expect(deleteLocation("org", "loc_1")).rejects.toBeInstanceOf(ResourceInUseError);
    await expect(deleteProfessional("org", "pro_1")).rejects.toBeInstanceOf(ResourceInUseError);
    expect(deleted).toHaveLength(0);
  });

  it("sin citas futuras borra primero los bloqueos y luego el recurso", async () => {
    const { deleteLocation, deleteProfessional } = await import("@/server/agenda/resources");
    expect(await deleteLocation("org", "loc_1")).toBe(true);
    expect(deleted).toEqual(["booking", "agendaLocation"]);
    deleted.length = 0;
    expect(await deleteProfessional("org", "pro_1")).toBe(true);
    expect(deleted).toEqual(["booking", "agendaProfessional"]);
  });

  it("un recurso que no es de la organización devuelve false sin tocar nada", async () => {
    const { deleteLocation } = await import("@/server/agenda/resources");
    exists = [];
    expect(await deleteLocation("org", "loc_ajeno")).toBe(false);
    expect(deleted).toHaveLength(0);
  });
});
