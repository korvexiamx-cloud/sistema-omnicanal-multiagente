import { and, eq } from "drizzle-orm";
import { withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensureMemberProfiles } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

/**
 * Equipo para el modo staff del agente: cada cuenta del equipo con su perfil
 * (Telegram ID, teléfono, instrucciones). A diferencia de /api/calendar/*, NO
 * depende de la bandera AGENDA: el modo staff funciona igual sin agenda (ver
 * `findStaffProfessional`), así que su pantalla tampoco puede depender de ella.
 */
export const GET = withPage("agent", async (session) => {
  await ensureMemberProfiles(session.organizationId);
  const staff = await getDb()
    .select({
      id: schema.agendaProfessional.id,
      userId: schema.agendaProfessional.userId,
      telegramId: schema.agendaProfessional.telegramId,
      messengerId: schema.agendaProfessional.messengerId,
      instagramId: schema.agendaProfessional.instagramId,
      phone: schema.agendaProfessional.phone,
      staffPrompt: schema.agendaProfessional.staffPrompt,
      name: schema.user.name,
      email: schema.user.email,
      role: schema.member.role,
    })
    .from(schema.agendaProfessional)
    .innerJoin(schema.user, eq(schema.agendaProfessional.userId, schema.user.id))
    .innerJoin(
      schema.member,
      and(
        eq(schema.member.userId, schema.agendaProfessional.userId),
        eq(schema.member.organizationId, schema.agendaProfessional.organizationId)
      )
    )
    .where(scoped(schema.agendaProfessional.organizationId, session.organizationId))
    .orderBy(schema.agendaProfessional.createdAt);
  return Response.json({ staff });
});
