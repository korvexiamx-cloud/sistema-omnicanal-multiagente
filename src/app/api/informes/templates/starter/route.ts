import { withCapability } from "@/lib/api";
import { addStarterTemplates } from "@/server/reports/forms";

export const dynamic = "force-dynamic";

/** Agrega los formatos sugeridos que todavía no existen (por nombre). */
export const POST = withCapability("reports_templates", async (session) => {
  const created = await addStarterTemplates(session.organizationId, session.userId);
  return Response.json({ created }, { status: 201 });
});
