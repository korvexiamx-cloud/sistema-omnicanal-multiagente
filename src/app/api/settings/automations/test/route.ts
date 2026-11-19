import { apiError, withCapability } from "@/lib/api";
import { sendTestEvent } from "@/server/automations/webhook";

export const dynamic = "force-dynamic";

export const POST = withCapability("channels", async (session) => {
  const result = await sendTestEvent(session.organizationId);
  if (!result) return apiError(404, "not_found", "Configura primero el webhook");
  return Response.json(result);
});
