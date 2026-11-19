import { withAuth } from "@/lib/api";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { getBusinessType } from "@/server/business-type";

export const dynamic = "force-dynamic";

/**
 * Giro del negocio y el catálogo de giros (con lo que cada uno activa). Lo lee cualquiera con sesión. El giro lo fija
 * el administrador del operador por cliente (`PATCH /api/admin/clients/[id]/business-type`); el negocio no lo cambia.
 */
export const GET = withAuth(async (session) => {
  return Response.json({
    businessType: await getBusinessType(session.organizationId),
    // En orden alfabético: son muchos giros y así se encuentra el propio.
    types: [...BUSINESS_TYPES]
      .sort((a, b) => a.label.localeCompare(b.label, "es"))
      .map((b) => ({
      id: b.id,
      label: b.label,
      examples: b.examples,
      utilities: b.utilities.map((u) => ({ id: u.id, name: u.name, description: u.description })),
    })),
  });
});
