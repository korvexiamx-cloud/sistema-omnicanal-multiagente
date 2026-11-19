import { withSuperAdmin } from "@/lib/api";
import { listBusinessTypeOptions } from "@/server/admin/ops";

export const dynamic = "force-dynamic";

/**
 * Giros que el administrador puede fijarle a un cliente: los principales (`types`) y, aparte, los anteriores (`legacy`)
 * que solo se muestran si el cliente ya tiene uno guardado.
 */
export const GET = withSuperAdmin(async () => Response.json(listBusinessTypeOptions()));
