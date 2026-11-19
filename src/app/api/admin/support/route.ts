import { withSuperAdmin } from "@/lib/api";
import { listSupportThreads } from "@/server/support/service";

export const dynamic = "force-dynamic";

/** «Chat de clientes de app»: todos los negocios con conversación de soporte, el más reciente primero. */
export const GET = withSuperAdmin(async () => {
  return Response.json({ threads: await listSupportThreads() });
});
