import { apiError, withCapability } from "@/lib/api";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { syncFacebookComments } from "@/server/comments/sync-facebook";
import { syncInstagramComments } from "@/server/comments/sync-instagram";

export const dynamic = "force-dynamic";

/** Lee de la API de Instagram o Facebook los comentarios recientes y guarda los que faltan. */
export const POST = withCapability("messages", async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const channel = new URL(req.url).searchParams.get("channel") === "facebook" ? "facebook" : "instagram";
  const result =
    channel === "facebook"
      ? await syncFacebookComments(session.organizationId)
      : await syncInstagramComments(session.organizationId);
  if (!result.ok) return apiError(result.status, "sync_failed", result.message);
  return Response.json({ ok: true, scanned: result.scanned, imported: result.imported });
});
