import { withPage } from "@/lib/api";
import { nocodbEnabled } from "@/server/kb/flag";

export const dynamic = "force-dynamic";

/** Le dice al cliente si mostrar el bloque "Conectar NocoDB" (bandera `NOCODB`). */
export const GET = withPage("agent", async () => {
  return Response.json({ enabled: nocodbEnabled() });
});
