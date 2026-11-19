import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

async function usuario(sim: Awaited<ReturnType<typeof createSim>>, id: string) {
  const schema = await import("@/lib/db/schema");
  await sim.db.insert(schema.user).values({ id, name: id, email: `${id}@t.test`, emailVerified: true } as never);
  return schema;
}

describe("tareas: el responsable debe ser de la organización", () => {
  it("rechaza al crear y al editar con un usuario de otra organización", async () => {
    const sim = await createSim({ name: "Tareas" });
    const schema = await usuario(sim, "u_ajeno");
    await usuario(sim, "u_propio");
    const { newId } = await import("@/lib/db/ids");
    await sim.db.insert(schema.member).values({ id: newId("member"), organizationId: sim.organizationId, userId: "u_propio", role: "member" } as never);
    const { createTask, updateTask } = await import("@/server/tasks/service");

    const ajena = await createTask({ organizationId: sim.organizationId, title: "x", assignedToUserId: "u_ajeno", createdByUserId: "u_propio" } as never);
    expect(ajena).toBeNull();
    const propia = await createTask({ organizationId: sim.organizationId, title: "y", assignedToUserId: "u_propio", createdByUserId: "u_propio" } as never);
    expect(propia).not.toBeNull();
    expect(await updateTask(sim.organizationId, propia!.id, { assignedToUserId: "u_ajeno" })).toBe(false);
    expect(await updateTask(sim.organizationId, propia!.id, { assignedToUserId: null })).toBe(true);
  });
});

describe("resolveMembership: siempre la membresía más antigua", () => {
  it("con varias membresías devuelve la primera creada", async () => {
    const sim = await createSim({ name: "Membresías" });
    const schema = await usuario(sim, "u_multi");
    const { newId } = await import("@/lib/db/ids");
    const otra = newId("organization");
    await sim.db.insert(schema.organization).values({ id: otra, name: "Otra", slug: `otra-${otra}` } as never);
    await sim.db.insert(schema.member).values({ id: "m_b", organizationId: otra, userId: "u_multi", role: "member", createdAt: new Date("2026-02-01") } as never);
    await sim.db.insert(schema.member).values({ id: "m_a", organizationId: sim.organizationId, userId: "u_multi", role: "member", createdAt: new Date("2026-01-01") } as never);
    const { resolveMembership } = await import("@/server/auth/on-signup");
    for (let i = 0; i < 3; i++) expect((await resolveMembership("u_multi"))?.organizationId).toBe(sim.organizationId);
  });
});
