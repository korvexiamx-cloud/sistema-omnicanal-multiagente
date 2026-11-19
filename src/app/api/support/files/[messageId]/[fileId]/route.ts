import { withAuth } from "@/lib/api";
import { serveSupportFile } from "@/server/support/serve";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ messageId: string; fileId: string }> };

/** Adjunto del chat de soporte: solo la gente del negocio dueño del hilo. */
export const GET = withAuth(async (session, _req: Request, ctx: Ctx) => {
  const { messageId, fileId } = await ctx.params;
  return serveSupportFile(session.organizationId, messageId, fileId);
}, { allowLocked: true, platform: "support" });
