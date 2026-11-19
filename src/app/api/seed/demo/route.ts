import { apiError, withManager } from "@/lib/api";
import { getDb } from "@/lib/db";
import { isDomainEmpty, seedDemo } from "@/server/seed/demo";

export const dynamic = "force-dynamic";

/**
 * Carga el negocio demo (FR-075). Solo para el propietario o un administrador (antes cualquier rol podía) y solo con la
 * organización vacía: sin contactos, sin conocimiento y con el agente sin configurar, porque la demo borra el conocimiento
 * y reescribe el agente. La versión por script (`pnpm seed:demo`) permite recargar con --force.
 */
export const POST = withManager(async (session) => {
  const db = getDb();
  const empty = await isDomainEmpty(db, session.organizationId);
  if (!empty) {
    return apiError(
      409,
      "not_empty",
      "Ya hay datos o un agente configurado en la organización; la demo solo se carga con todo vacío"
    );
  }
  const result = await seedDemo(db, session.organizationId);
  return Response.json({ ok: true, ...result });
});
