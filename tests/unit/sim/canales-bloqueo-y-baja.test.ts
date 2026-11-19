import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));
const privateReply = vi.hoisted(() => vi.fn(async () => ({ recipientId: "u1", messageId: "m1" })));
vi.mock("@/server/comments/private-reply", () => ({ sendInstagramPrivateReply: privateReply, sendFacebookPrivateReply: privateReply }));

beforeAll(warmUp, 180_000);

describe("auto-DM de comentarios", () => {
  it("no manda nada a un contacto bloqueado en el CRM", async () => {
    const sim = await createSim({ name: "Comentarios" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { eq } = await import("drizzle-orm");
    const { IG_PREFIX } = await import("@/server/inbox/identity");
    await sim.db.insert(schema.commentSettings).values({ id: newId("commentSettings"), organizationId: sim.organizationId, autoDmEnabled: true } as never);
    await sim.db.insert(schema.contact).values({
      id: newId("contact"), organizationId: sim.organizationId, channel: "instagram", waIdentity: `${IG_PREFIX}u_bloq`, name: "Bloqueado", blockedAt: new Date(),
    } as never);
    const id = newId("comment");
    await sim.db.insert(schema.comment).values({
      id, organizationId: sim.organizationId, channel: "instagram", externalId: "c1", postId: "p1", authorId: "u_bloq", authorName: "bloq", text: "precio?",
    } as never);
    const [row] = await sim.db.select().from(schema.comment).where(eq(schema.comment.id, id));
    const { maybeSendAutoDm } = await import("@/server/comments/auto-dm");
    await maybeSendAutoDm(row!);
    expect(privateReply).not.toHaveBeenCalled();
    const [after] = await sim.db.select().from(schema.comment).where(eq(schema.comment.id, id));
    expect(after!.autoDmStatus).toBe("skipped");
  });
});

describe("difusión masiva", () => {
  it("se salta a quien pidió que no le escribieran (seguimientos pausados)", async () => {
    const sim = await createSim({ name: "Difusión" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { eq } = await import("drizzle-orm");
    const conv = await sim.conversation();
    await sim.db.update(schema.contact).set({ phone: "5216861234567" }).where(eq(schema.contact.id, conv.contactId));
    await sim.db.update(schema.conversation).set({ followupsPausedAt: new Date(), lastInboundAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(schema.conversation.id, conv.id ?? (conv as never as { conversationId: string }).conversationId));
    await sim.db.insert(schema.user).values({ id: "u_dif", name: "Dueño", email: "dif@t.test", emailVerified: true } as never);
    const templateId = newId("template");
    await sim.db.insert(schema.template).values({ id: templateId, organizationId: sim.organizationId, name: "promo", language: "es_MX", category: "MARKETING", body: "Hola, tenemos una promo", status: "approved" } as never);

    const { createAndRunCampaign } = await import("@/server/bulk-messages/service");
    const { campaignId } = await createAndRunCampaign({ organizationId: sim.organizationId, createdByUserId: "u_dif", templateId, name: "Promo", contactIds: [conv.contactId] } as never);
    let rec: { status: string } | undefined;
    for (let i = 0; i < 40 && (!rec || rec.status === "pending"); i++) {
      await new Promise((r) => setTimeout(r, 100));
      [rec] = await sim.db.select().from(schema.bulkMessageRecipient).where(eq(schema.bulkMessageRecipient.campaignId, campaignId));
    }
    expect(rec!.status).toBe("skipped");
  });
});
