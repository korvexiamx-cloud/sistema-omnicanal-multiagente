import { beforeEach, describe, expect, it, vi } from "vitest";
import { markClientPaid } from "@/server/admin/clients";

// BD falsa: cada `await` saca el siguiente resultado de la cola.
const db = vi.hoisted(() => ({ queue: [] as unknown[][], ops: [] as { op: string; arg?: unknown }[] }));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit", "returning"]) builder[m] = () => builder;
  for (const m of ["insert", "update"]) {
    builder[m] = () => {
      db.ops.push({ op: m });
      return builder;
    };
  }
  builder.values = (v: unknown) => {
    db.ops.push({ op: "values", arg: v });
    return builder;
  };
  builder.set = (v: unknown) => {
    db.ops.push({ op: "set", arg: v });
    return builder;
  };
  builder.onConflictDoNothing = () => {
    db.ops.push({ op: "onConflictDoNothing" });
    return builder;
  };
  (builder as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(db.queue.shift() ?? []);
  return { ...actual, getDb: () => builder };
});

vi.mock("@/server/auth/service-status-cache", () => ({ invalidateServiceStatus: vi.fn() }));

const org = {
  planAmountCents: 49900,
  planCurrency: "MXN",
  planCatalogItemId: null,
  nextPaymentDueAt: new Date("2026-10-01"),
  billingCycle: "mensual",
  createdAt: new Date("2026-01-01"),
};
const ops = (name: string) => db.ops.filter((o) => o.op === name);

beforeEach(() => {
  db.queue = [];
  db.ops = [];
});

describe("mark-paid con llave de idempotencia", () => {
  it("la primera vez registra el pago con la llave como referencia y mueve el vencimiento", async () => {
    db.queue = [
      [], // ¿ya existe la llave? no
      [org], // organización
      [{ folio: 12 }], // insert returning
    ];
    const r = await markClientPaid("org_1", "2026-11-01T00:00:00Z", { idempotencyKey: " pi_abc " });
    expect(r).toEqual({ folio: 12, duplicate: false });
    expect(ops("values")[0]!.arg).toMatchObject({ reference: "pi_abc" });
    expect(ops("update")).toHaveLength(1);
  });

  it("repetir la llave devuelve el MISMO folio sin insertar ni tocar el vencimiento", async () => {
    db.queue = [[{ folio: 12 }]]; // la llave ya existe
    const r = await markClientPaid("org_1", "2026-12-01T00:00:00Z", { idempotencyKey: "pi_abc" });
    expect(r).toEqual({ folio: 12, duplicate: true });
    expect(ops("insert")).toHaveLength(0);
    expect(ops("update")).toHaveLength(0);
  });

  it("dos llamadas simultáneas: la que pierde la carrera devuelve el folio de la ganadora", async () => {
    db.queue = [
      [], // aún no existía al revisar
      [org],
      [], // el insert no insertó nada (índice único)
      [{ folio: 13 }], // la fila de la ganadora
    ];
    const r = await markClientPaid("org_1", "2026-11-01T00:00:00Z", { idempotencyKey: "pi_race" });
    expect(r).toEqual({ folio: 13, duplicate: true });
    expect(ops("update")).toHaveLength(0);
  });

  it("sin llave todo sigue igual: reference NULL y no se consulta duplicado", async () => {
    db.queue = [[org], [{ folio: 14 }]];
    const r = await markClientPaid("org_1", "2026-11-01T00:00:00Z");
    expect(r).toEqual({ folio: 14, duplicate: false });
    expect(ops("values")[0]!.arg).toMatchObject({ reference: null });
  });
});
