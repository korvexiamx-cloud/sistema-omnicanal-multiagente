import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getAccess } from "@/server/roles/service";
import type { SessionContext } from "@/lib/auth/session";

/**
 * Quién puede MODIFICAR qué en la agenda. Ver es de todos (el equipo comparte
 * calendario); mover, cancelar o crear a nombre de alguien es del propietario,
 * del administrador y de cada profesional sobre su propia agenda.
 */

/** Ids de profesional que le pertenecen a esta sesión. */
async function ownProfessionalIds(session: SessionContext): Promise<string[]> {
  const rows = await getDb()
    .select({ id: schema.agendaProfessional.id })
    .from(schema.agendaProfessional)
    .where(
      scoped(
        schema.agendaProfessional.organizationId,
        session.organizationId,
        eq(schema.agendaProfessional.userId, session.userId)
      )
    );
  return rows.map((r) => r.id);
}

/** ¿Puede esta sesión operar sobre una cita de ese profesional (null = sin asignar)? */
export async function canManageProfessional(
  session: SessionContext,
  professionalId: string | null
): Promise<boolean> {
  const access = await getAccess(session);
  // La agenda de otras personas exige «Editar la agenda de otros miembros»; la propia, «Editar agenda».
  if (access.capabilities.has("agenda_edit_others")) return true;
  if (!professionalId || !access.capabilities.has("agenda_edit")) return false;
  return (await ownProfessionalIds(session)).includes(professionalId);
}

/** ¿Puede operar sobre esta cita? Devuelve null si la cita no existe. */
export async function canManageBooking(
  session: SessionContext,
  bookingId: string
): Promise<boolean | null> {
  const rows = await getDb()
    .select({ professionalId: schema.booking.professionalId })
    .from(schema.booking)
    .where(
      and(
        eq(schema.booking.id, bookingId),
        eq(schema.booking.organizationId, session.organizationId)
      )
    )
    .limit(1);
  if (!rows[0]) return null;
  return canManageProfessional(session, rows[0].professionalId);
}

/**
 * ¿Puede esta sesión editar la AGENDA (horario, bloqueos, servicios) de ese
 * profesional? Cada quien la suya; propietario y administradores la de todos.
 * (Punto único: los permisos por rol configurables se enchufan aquí.)
 */
export async function canEditProfessionalAgenda(
  session: SessionContext,
  professionalId: string
): Promise<boolean> {
  return canManageProfessional(session, professionalId);
}
