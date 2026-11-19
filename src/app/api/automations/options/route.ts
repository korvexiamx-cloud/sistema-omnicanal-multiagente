import { withPage } from "@/lib/api";
import { listAutomationOptions } from "@/server/automations/options";

export const dynamic = "force-dynamic";

/** Los selectores de los editores de macros y flujos (etiquetas, etapas, catálogo, ubicaciones, equipo). */
export const GET = withPage("settings-automations", async (session) =>
  Response.json(await listAutomationOptions(session.organizationId))
);
