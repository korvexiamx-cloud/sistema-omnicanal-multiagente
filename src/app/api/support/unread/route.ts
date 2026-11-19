import { withAuth } from "@/lib/api";
import { unreadForClient } from "@/server/support/service";

export const dynamic = "force-dynamic";

/**
 * Respuestas de Soporte sin ver. Es lo ÚNICO que cuenta el menú de una cuenta bloqueada (sin plan o pago vencido):
 * `/api/nav/counters` le responde 402, y sin esto no se enteraría de que el operador le contestó.
 */
export const GET = withAuth(async (session) => {
  return Response.json({ unread: await unreadForClient(session.organizationId) });
}, { allowLocked: true, platform: "support" });
