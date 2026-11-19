import { withAuth } from "@/lib/api";
import { markReadByClient } from "@/server/support/service";

export const dynamic = "force-dynamic";

/** Marca lo del operador como visto (el chat abierto lo llama al llegar un mensaje nuevo). */
export const POST = withAuth(async (session) => {
  await markReadByClient(session.organizationId);
  return Response.json({ ok: true });
}, { allowLocked: true, platform: "support" });
