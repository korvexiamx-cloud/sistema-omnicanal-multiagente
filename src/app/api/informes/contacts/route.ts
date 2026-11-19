import { withPage } from "@/lib/api";
import { searchContacts } from "@/server/reports/forms";

export const dynamic = "force-dynamic";

/** Buscador de contactos para ligar un informe (no exige la página Contactos: solo nombre y teléfono). */
export const GET = withPage("informes", async (session, req: Request) => {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return Response.json({ contacts: await searchContacts(session.organizationId, q) });
});
