import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getAccess } from "@/server/roles/service";
import { FormError } from "@/server/reports/forms";

/** Un error de validación de un informe/formato → respuesta con la lista de lo que falta. */
export function formErrorResponse(err: unknown): Response | null {
  if (!(err instanceof FormError)) return null;
  return Response.json(
    { error: { code: err.status === 404 ? "not_found" : "invalid", message: err.message, details: err.details ?? [] } },
    { status: err.status }
  );
}

export async function userDisplayName(userId: string): Promise<string> {
  const [u] = await getDb().select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId)).limit(1);
  return u?.name ?? "Usuario";
}

/** ¿Puede esta persona editar o borrar un informe? Su autor, o quien administra los formatos. */
export async function canTouchEntry(
  session: { organizationId: string; userId: string; role: string; roleId?: string | null },
  authorUserId: string | null
): Promise<boolean> {
  if (authorUserId && authorUserId === session.userId) return true;
  return (await getAccess(session)).capabilities.has("reports_templates");
}
