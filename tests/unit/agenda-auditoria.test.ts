import { describe, expect, it, vi } from "vitest";
import { occupies } from "@/lib/agenda-occupies";
import { expandWorkingDayToUtc, isValidInterval, weeklyHoursProblem, zonedWallClockToUtc } from "@/lib/time/slots";
import { validateHours } from "@/lib/pro-agenda";

/** Piezas puras de la auditoría de la agenda: quién ocupa a quién, horarios que cierran a medianoche y su validación. */

describe("occupies: el cierre del lugar de una persona también la ocupa a ella", () => {
  const cierreDelLugar = { kind: "block" as const, professionalId: null, locationId: "loc_1" };

  it("un bloqueo de su lugar la ocupa; el de otro lugar no", () => {
    expect(occupies(cierreDelLugar, { professionalId: "pro_1", professionalLocationId: "loc_1" })).toBe(true);
    expect(occupies(cierreDelLugar, { professionalId: "pro_1", professionalLocationId: "loc_2" })).toBe(false);
    expect(occupies(cierreDelLugar, { professionalId: "pro_1", professionalLocationId: null })).toBe(false);
    expect(occupies(cierreDelLugar, { professionalId: "pro_1" })).toBe(false);
  });

  it("una RESERVA del lugar (salón, sala) sigue sin ocupar a las personas", () => {
    const reserva = { kind: "session" as const, professionalId: null, locationId: "loc_1" };
    expect(occupies(reserva, { professionalId: "pro_1", professionalLocationId: "loc_1" })).toBe(false);
  });

  it("lo de siempre: bloqueo del negocio ocupa a todos; las citas de otra persona no", () => {
    expect(occupies({ kind: "block", professionalId: null, locationId: null }, { professionalId: "pro_1" })).toBe(true);
    expect(occupies({ kind: "session", professionalId: "pro_2", locationId: null }, { professionalId: "pro_1" })).toBe(false);
    expect(occupies({ kind: "session", professionalId: "pro_1", locationId: null }, { professionalId: "pro_1" })).toBe(true);
  });
});

describe("horarios que cierran a medianoche (24:00)", () => {
  it("24:00 vale como fin de intervalo, no como inicio", () => {
    expect(isValidInterval({ start: "18:00", end: "24:00" })).toBe(true);
    expect(isValidInterval({ start: "24:00", end: "24:00" })).toBe(false);
    expect(isValidInterval({ start: "09:00", end: "24:01" })).toBe(false);
    expect(isValidInterval({ start: "09:00", end: "25:00" })).toBe(false);
  });

  it("24:00 es la medianoche que cierra el día (las 00:00 del siguiente)", () => {
    const fin = zonedWallClockToUtc("2026-10-12", "24:00", "UTC");
    expect(fin?.toISOString()).toBe("2026-10-13T00:00:00.000Z");
  });

  it("el último hueco de un horario hasta 24:00 es el de 23:00", () => {
    const slots = expandWorkingDayToUtc("2026-10-12", [{ start: "21:00", end: "24:00" }], "UTC", 60, 0);
    expect(slots.map((s) => s.startUtc)).toEqual([
      "2026-10-12T21:00:00.000Z",
      "2026-10-12T22:00:00.000Z",
      "2026-10-12T23:00:00.000Z",
    ]);
    expect(slots.at(-1)?.endUtc).toBe("2026-10-13T00:00:00.000Z");
  });

  it("validateHours (el editor de cada persona) acepta 24:00 y rechaza horas imposibles", () => {
    expect(validateHours({ fri: [{ start: "18:00", end: "24:00" }] })).toBeNull();
    expect(validateHours({ fri: [{ start: "18:00", end: "27:00" }] })).toMatch(/inválida/);
  });
});

describe("weeklyHoursProblem: al GUARDAR se avisa, no se descarta en silencio", () => {
  it("un horario correcto no tiene problema", () => {
    expect(weeklyHoursProblem({ mon: [{ start: "09:00", end: "18:00" }], sat: [{ start: "10:00", end: "24:00" }] })).toBeNull();
    expect(weeklyHoursProblem(undefined)).toBeNull();
    expect(weeklyHoursProblem({ mon: [] })).toBeNull();
  });

  it("nombra el día y el intervalo inválido", () => {
    expect(weeklyHoursProblem({ tue: [{ start: "9:00", end: "18:00" }] })).toMatch(/martes/);
    expect(weeklyHoursProblem({ wed: [{ start: "18:00", end: "09:00" }] })).toMatch(/miércoles/);
    expect(weeklyHoursProblem({ thu: [{ start: "09:00", end: "25:00" }] })).toMatch(/jueves/);
  });
});

describe("lockAndAssertFree: el traslape se re-verifica dentro de la transacción", () => {
  vi.mock("@/lib/db", () => ({
    getDb: () => ({}),
    schema: {
      booking: {
        id: "id",
        organizationId: "organizationId",
        kind: "kind",
        status: "status",
        isTest: "isTest",
        scheduledAt: "scheduledAt",
        durationMinutes: "durationMinutes",
        professionalId: "professionalId",
        locationId: "locationId",
      },
    },
  }));

  const T = (hhmm: string) => new Date(`2026-10-12T${hhmm}:00.000Z`);
  function fakeTx(rows: unknown[]) {
    const chain: Record<string, unknown> = {};
    for (const m of ["from", "where"]) chain[m] = () => chain;
    chain.limit = () => Promise.resolve(rows);
    return { execute: vi.fn(async () => []), select: () => chain } as never;
  }
  const row = (o: Record<string, unknown>) => ({
    id: "bk_x",
    kind: "session",
    scheduledAt: T("10:00"),
    durationMinutes: 60,
    professionalId: "pro_1",
    locationId: null,
    ...o,
  });

  it("una cita que empieza a mitad de otra se rechaza (el índice único solo veía el mismo instante)", async () => {
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const tx = fakeTx([row({})]);
    await expect(
      lockAndAssertFree(tx, { organizationId: "org", professionalId: "pro_1", startUtc: T("10:30"), durationMinutes: 30 })
    ).rejects.toBeInstanceOf(SlotOverlapError);
    expect((tx as unknown as { execute: ReturnType<typeof vi.fn> }).execute).toHaveBeenCalledTimes(1);
  });

  it("pegada (termina justo cuando empieza la otra) sí cabe", async () => {
    const { lockAndAssertFree } = await import("@/server/agenda/slot-guard");
    await expect(
      lockAndAssertFree(fakeTx([row({})]), { organizationId: "org", professionalId: "pro_1", startUtc: T("11:00"), durationMinutes: 30 })
    ).resolves.toBeUndefined();
  });

  it("la cita de OTRA persona no estorba; el bloqueo de todo el negocio sí", async () => {
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const input = { organizationId: "org", professionalId: "pro_1", startUtc: T("10:15"), durationMinutes: 30 };
    await expect(lockAndAssertFree(fakeTx([row({ professionalId: "pro_2" })]), input)).resolves.toBeUndefined();
    await expect(
      lockAndAssertFree(fakeTx([row({ kind: "block", professionalId: null })]), input)
    ).rejects.toBeInstanceOf(SlotOverlapError);
  });

  it("al reprogramar, la propia cita no cuenta contra sí misma", async () => {
    const { lockAndAssertFree } = await import("@/server/agenda/slot-guard");
    await expect(
      lockAndAssertFree(fakeTx([row({ id: "bk_mia" })]), {
        organizationId: "org",
        professionalId: "pro_1",
        startUtc: T("10:30"),
        durationMinutes: 30,
        excludeBookingId: "bk_mia",
      })
    ).resolves.toBeUndefined();
  });

  it("el cierre del lugar donde atiende la persona la ocupa; una reserva de ese lugar no", async () => {
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const input = {
      organizationId: "org",
      professionalId: "pro_1",
      professionalLocationId: "loc_1",
      startUtc: T("10:15"),
      durationMinutes: 30,
    };
    await expect(
      lockAndAssertFree(fakeTx([row({ kind: "block", professionalId: null, locationId: "loc_1" })]), input)
    ).rejects.toBeInstanceOf(SlotOverlapError);
    await expect(
      lockAndAssertFree(fakeTx([row({ kind: "session", professionalId: null, locationId: "loc_1" })]), input)
    ).resolves.toBeUndefined();
  });

  it("una reserva de lugar solo choca con ese lugar", async () => {
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const input = { organizationId: "org", locationId: "loc_1", startUtc: T("10:15"), durationMinutes: 30 };
    await expect(lockAndAssertFree(fakeTx([row({ professionalId: null, locationId: "loc_1" })]), input)).rejects.toBeInstanceOf(
      SlotOverlapError
    );
    await expect(lockAndAssertFree(fakeTx([row({ professionalId: "pro_1" })]), input)).resolves.toBeUndefined();
  });
});
