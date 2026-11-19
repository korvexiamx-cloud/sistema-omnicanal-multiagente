import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { proProfileConfigSchema } from "@/lib/pro-profile";
import { getProProfileConfig, setProProfileConfig } from "@/server/team/profile";

export const dynamic = "force-dynamic";

/** Nombres de campos y del rol de los perfiles; solo propietario/admin. */
export const GET = withPage("settings-company", async (session) => {
  return Response.json({ config: await getProProfileConfig(session.organizationId) });
});

export const PUT = withCapability("company_config", async (session, req: Request) => {
  const body = await parseBody(req, proProfileConfigSchema);
  if (!body.ok) return body.response;
  const config = await setProProfileConfig(session.organizationId, body.data);
  if (!config) return apiError(500, "internal", "No se pudo guardar");
  return Response.json({ config });
});
