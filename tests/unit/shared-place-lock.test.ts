import { describe, expect, it } from "vitest";
import { lockPlaceAndAssertRoom, PlaceFullError } from "@/server/agenda/service";
import { lockAndAssertFree, SlotOverlapError } from "@/server/agenda/slot-guard";
import type { AgendaLocation } from "@/server/agenda/resources";

/**
 * Atenciones simultáneas (capacidad N por lugar) + candado de traslapes. Sin BD: la transacción es un doble que
 * contesta las consultas en el orden en que se hacen y anota los candados tomados.
 */

type Rows = Record<string, unknown>[];
function fakeTx(queue: Rows[]) {
  const locks: string[] = [];
  const chain = () => {
    const rows = queue.shift() ?? [];
    const c: Record<string, unknown> = {
      from: () => c,
      where: () => c,
      limit: () => Promise.resolve(rows),
      then: (res: (v: Rows) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(rows).then(res, rej),
    };
    return c;
  };
  const tx = {
    execute: async () => {
      locks.push("lock");
      return [];
    },
    select: () => chain(),
  };
  return { tx: tx as never, locks };
}

const ORG = "org_1";
const PLACE = { id: "loc_1", maxConcurrent: 2 } as unknown as AgendaLocation;
const START = "2026-10-13T16:00:00.000Z"; // 10:00 en México
const at = (min: number) => new Date(Date.parse(START) + min * 60_000);
const session = (id: string, pro: string, fromMin: number, dur: number) => ({
  id,
  kind: "session",
  scheduledAt: at(fromMin),
  durationMinutes: dur,
  professionalId: pro,
  locationId: null,
});

describe("capacidad simultánea + candado de traslapes", () => {
  it("capacidad 2 con una cita encimada: entra, y la persona libre pasa el candado", async () => {
    const members = [{ id: "p1", placeNumbers: null }, { id: "p2", placeNumbers: null }, { id: "p3", placeNumbers: null }];
    const { tx, locks } = fakeTx([members, [session("b1", "p1", 0, 60)], [session("b1", "p1", 0, 60)]]);
    await lockPlaceAndAssertRoom(tx, {
      organizationId: ORG, place: PLACE, allowedPlaces: null, startUtc: START, durationMinutes: 60,
    });
    await lockAndAssertFree(tx, {
      organizationId: ORG, professionalId: "p2", professionalLocationId: PLACE.id, startUtc: at(0), durationMinutes: 60,
    });
    expect(locks).toHaveLength(2); // candado del lugar y del calendario
  });

  it("capacidad 2 con dos citas encimadas: el lugar está lleno (PlaceFullError)", async () => {
    const members = [{ id: "p1", placeNumbers: null }, { id: "p2", placeNumbers: null }, { id: "p3", placeNumbers: null }];
    const { tx } = fakeTx([members, [session("b1", "p1", 0, 60), session("b2", "p2", 15, 60)]]);
    await expect(
      lockPlaceAndAssertRoom(tx, { organizationId: ORG, place: PLACE, allowedPlaces: null, startUtc: START, durationMinutes: 60 })
    ).rejects.toBeInstanceOf(PlaceFullError);
  });

  it("al reagendar, la propia cita no cuenta contra sí misma", async () => {
    const members = [{ id: "p1", placeNumbers: null }, { id: "p2", placeNumbers: null }];
    const { tx } = fakeTx([members, [session("b1", "p1", 0, 60), session("b2", "p2", 0, 60)]]);
    await lockPlaceAndAssertRoom(tx, {
      organizationId: ORG, place: PLACE, allowedPlaces: null, startUtc: START, durationMinutes: 60, excludeBookingId: "b1",
    });
  });

  it("el lugar admite varias, pero la MISMA persona no atiende dos a la vez (candado)", async () => {
    const { tx } = fakeTx([[session("b1", "p1", 0, 60)]]);
    await expect(
      lockAndAssertFree(tx, { organizationId: ORG, professionalId: "p1", startUtc: at(30), durationMinutes: 30 })
    ).rejects.toBeInstanceOf(SlotOverlapError);
  });

  it("citas de OTRA persona del lugar no traslapan a esta en el candado", async () => {
    const { tx } = fakeTx([[session("b1", "p1", 0, 60)]]);
    await lockAndAssertFree(tx, { organizationId: ORG, professionalId: "p2", startUtc: at(0), durationMinutes: 60 });
  });

  it("sin tope en el lugar no toma candado de lugar ni cuenta nada", async () => {
    const { tx, locks } = fakeTx([]);
    await lockPlaceAndAssertRoom(tx, { organizationId: ORG, place: null, allowedPlaces: null, startUtc: START, durationMinutes: 60 });
    expect(locks).toHaveLength(0);
  });
});
