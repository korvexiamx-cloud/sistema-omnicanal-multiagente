import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { blockBodySchema } from "@/lib/contact-block";
import { BlockError, blockContact, listBlockHistory, unblockContact } from "@/server/contacts/block";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Historial de bloqueos y desbloqueos del contacto. */
export const GET = withPage("contacts", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json({ events: await listBlockHistory(session.organizationId, id) });
});

/** Bloquea al contacto DENTRO del CRM (no toca WhatsApp, Instagram, Messenger ni Telegram). */
export const POST = withCapability("contacts_block", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, blockBodySchema);
  if (!body.ok) return body.response;
  try {
    await blockContact({
      organizationId: session.organizationId,
      contactId: id,
      actorUserId: session.userId,
      reason: body.data.reason,
      note: body.data.note,
    });
  } catch (err) {
    if (err instanceof BlockError) return apiError(err.status, "block_failed", err.message);
    throw err;
  }
  return Response.json({ ok: true });
});

/** Desbloquea: se conserva el historial y todo lo normal se reanuda. */
export const DELETE = withCapability("contacts_block", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    await unblockContact({ organizationId: session.organizationId, contactId: id, actorUserId: session.userId });
  } catch (err) {
    if (err instanceof BlockError) return apiError(err.status, "unblock_failed", err.message);
    throw err;
  }
  return Response.json({ ok: true });
});
