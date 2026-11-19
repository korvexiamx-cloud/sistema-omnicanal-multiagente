import { describe, expect, it, vi } from "vitest";

/**
 * Multi-tenant, como Chatwoot: el primer usuario de una instancia vacía se
 * vuelve súper-admin solo. Si ya hay una organización, un usuario nuevo
 * (cuenta de equipo, cliente creado por /admin/clientes) NO se toca.
 */

type Call = { table: string; op: "insert" | "update"; values?: unknown };

function makeTx(orgCount: number, calls: Call[]) {
  return {
    execute: vi.fn().mockResolvedValue(undefined),
    select: () => ({
      from: () => Promise.resolve([{ n: orgCount }]),
    }),
    insert: (table: { [Symbol.toStringTag]?: string } & Record<string, unknown>) => ({
      values: (values: unknown) => {
        calls.push({ table: tableName(table), op: "insert", values });
        return Promise.resolve();
      },
    }),
    update: (table: { [Symbol.toStringTag]?: string } & Record<string, unknown>) => ({
      set: (values: unknown) => ({
        where: () => {
          calls.push({ table: tableName(table), op: "update", values });
          return Promise.resolve();
        },
      }),
    }),
  };
}

// Las tablas mockeadas abajo son objetos simples con un nombre propio para
// poder distinguirlas sin depender del esquema real de drizzle.
function tableName(table: Record<string, unknown>): string {
  return (table as { __name?: string }).__name ?? "unknown";
}

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      const calls: Call[] = [];
      const tx = makeTx((globalThis as unknown as { __orgCount: number }).__orgCount, calls);
      await fn(tx);
      (globalThis as unknown as { __calls: Call[] }).__calls = calls;
    },
  }),
  schema: {
    organization: { __name: "organization" },
    member: { __name: "member" },
    user: { __name: "user" },
    pipelineStage: { __name: "pipelineStage" },
    agentProfile: { __name: "agentProfile" },
  },
}));

vi.mock("@/lib/db/ids", () => ({
  newId: (kind: string) => `${kind}_test`,
}));

import { onUserCreated } from "@/server/auth/on-signup";

describe("onUserCreated — súper-admin automático del primer usuario", () => {
  it("instancia vacía → crea la organización y marca al usuario súper-admin", async () => {
    (globalThis as unknown as { __orgCount: number }).__orgCount = 0;
    await onUserCreated("user_1", "Mario");
    const calls = (globalThis as unknown as { __calls: Call[] }).__calls;

    const orgInsert = calls.find(
      (c) => c.table === "organization" && c.op === "insert"
    );
    expect(orgInsert).toBeTruthy();

    const superAdminUpdate = calls.find(
      (c) => c.table === "user" && c.op === "update"
    );
    expect(superAdminUpdate).toBeTruthy();
    expect(superAdminUpdate?.values).toMatchObject({ isSuperAdmin: true });
  });

  it("ya existe una organización → NO crea otra ni toca is_super_admin", async () => {
    (globalThis as unknown as { __orgCount: number }).__orgCount = 1;
    await onUserCreated("user_2", "Otro");
    const calls = (globalThis as unknown as { __calls: Call[] }).__calls;

    expect(calls.find((c) => c.table === "organization")).toBeUndefined();
    expect(calls.find((c) => c.table === "user")).toBeUndefined();
  });
});
