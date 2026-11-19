import { withAuth } from "@/lib/api";
import { can } from "@/server/roles/service";
import { getProProfileConfig, listCatalogChoices, listProfiles } from "@/server/team/profile";

export const dynamic = "force-dynamic";

/**
 * Perfiles profesionales: propietario/admin ven todos; un miembro, solo el
 * suyo. Trae también la configuración de etiquetas
 * que se pueden elegir como «servicios». No depende de la bandera AGENDA.
 */
export const GET = withAuth(async (session) => {
  const manager = await can(session, "team");
  const [profiles, config, catalog] = await Promise.all([
    listProfiles(session.organizationId, manager ? undefined : session.userId),
    getProProfileConfig(session.organizationId),
    listCatalogChoices(session.organizationId),
  ]);
  return Response.json({ profiles, config, catalog, canManage: manager });
});
