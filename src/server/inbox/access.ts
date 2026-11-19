import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isManager } from "@/lib/roles";
import { getAccess } from "@/server/roles/service";

/**
 * Qué conversaciones puede ver quien mira la bandeja. Propietario y
 * administradores ven todas; un agente ("member") ve las que le asignaron, las
 * de un equipo suyo sin agente puesto, y las que nadie tomó.
 */
export type Viewer = {
  userId: string;
  restricted: boolean;
  teamIds: string[];
};

export async function getViewer(session: {
  userId: string;
  role: string;
  organizationId: string;
}): Promise<Viewer> {
  // Propietario, administrador y quien puede «Manejar equipo» ven todas las conversaciones.
  if (isManager(session.role) || (await getAccess(session)).capabilities.has("team")) {
    return { userId: session.userId, restricted: false, teamIds: [] };
  }
  const rows = await getDb()
    .select({ teamId: schema.teamMember.teamId })
    .from(schema.teamMember)
    .where(eq(schema.teamMember.userId, session.userId));
  return {
    userId: session.userId,
    restricted: true,
    teamIds: rows.map((r) => r.teamId),
  };
}

/** Pura, sin BD: la regla de visibilidad de una conversación. */
export function canSee(
  viewer: Viewer,
  conv: { assignedUserId: string | null; assignedTeamId: string | null }
): boolean {
  if (!viewer.restricted) return true;
  if (conv.assignedUserId) return conv.assignedUserId === viewer.userId;
  if (conv.assignedTeamId) return viewer.teamIds.includes(conv.assignedTeamId);
  return true;
}
