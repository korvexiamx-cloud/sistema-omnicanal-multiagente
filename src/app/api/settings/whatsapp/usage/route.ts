import { withPage } from "@/lib/api";
import { getFreeQuotaUsage } from "@/server/whatsapp/free-quota";

export const dynamic = "force-dynamic";

/** Contador de la bolsa gratis de 1,000 respuestas de servicio del mes (aproximado). */
export const GET = withPage("settings-channels", async (session) => {
  return Response.json(await getFreeQuotaUsage(session.organizationId));
});
