import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { redeemCard } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ slot: z.number().int().min(1).max(20) });

const MESSAGES = {
  not_found: [404, "No existe esa tarjeta"],
  not_reached: [409, "Todavía no llega a esa casilla"],
  already_redeemed: [409, "Ese premio ya se entregó"],
  no_such_reward: [404, "Esa casilla no tiene premio"],
} as const;

export const POST = withCapability("contacts_edit", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await redeemCard(session.organizationId, id, { slot: body.data.slot, actorUserId: session.userId });
  if (typeof r === "string") {
    const [status, msg] = MESSAGES[r];
    return apiError(status, r, msg);
  }
  return Response.json({ card: r });
});
