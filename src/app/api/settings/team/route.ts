import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { listProfessionals } from "@/server/agenda/resources";
import { listRoles } from "@/server/roles/service";
import { getMemberPhotoMap } from "@/server/team/photos";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const db = getDb();
  const members = await db
    .select({
      id: schema.member.id,
      userId: schema.member.userId,
      role: schema.member.role,
      roleId: schema.member.roleId,
      createdAt: schema.member.createdAt,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    .where(scoped(schema.member.organizationId, session.organizationId));
  const org = await db
    .select({
      sign: schema.organization.signHumanMessages,
      signAi: schema.organization.signAiMessages,
      auto: schema.organization.autoAssign,
      assignMode: schema.organization.assignMode,
      assignFixedUserId: schema.organization.assignFixedUserId,
      bookingAssignMode: schema.organization.bookingAssignMode,
      firstVisitIds: schema.organization.firstVisitProfessionalIds,
      maxUsers: schema.organization.maxUsers,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  const photos = await getMemberPhotoMap(session.organizationId);
  const roles = await listRoles(session.organizationId);
  const roleLabel = (m: { role: string; roleId: string | null }) =>
    (m.roleId ? roles.find((r) => r.id === m.roleId)?.name : null) ??
    roles.find((r) => r.key === (m.role === "owner" || m.role === "admin" ? m.role : "member"))?.name ??
    m.role;
  return Response.json({
    me: session.userId,
    signHumanMessages: org[0]?.sign ?? true,
    signAiMessages: org[0]?.signAi ?? true,
    autoAssign: org[0]?.auto ?? false,
    assignMode: org[0]?.assignMode ?? "turnos",
    assignFixedUserId: org[0]?.assignFixedUserId ?? null,
    bookingAssignMode: org[0]?.bookingAssignMode ?? "menos_citas_dia",
    // Primera visita: quiénes atienden primero a un cliente nuevo ([] = sin regla) y las personas entre las que elegir.
    firstVisitProfessionalIds: Array.isArray(org[0]?.firstVisitIds) ? org[0]!.firstVisitIds : [],
    professionals: (await listProfessionals(session.organizationId, { onlyActive: true }).catch(() => [])).map((p) => ({
      id: p.id,
      name: p.name,
    })),
    maxUsers: org[0]?.maxUsers ?? null,
    members: members.map((m) => ({
      id: m.id,
      userId: m.userId,
      role: m.role,
      roleId: m.roleId ?? roles.find((r) => r.key === (m.role === "owner" || m.role === "admin" ? m.role : "member"))?.id ?? null,
      roleName: roleLabel(m),
      name: m.name,
      email: m.email,
      photoUrl: photos.get(m.userId) ?? null,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

const patchSchema = z.object({
  signHumanMessages: z.boolean().optional(),
  signAiMessages: z.boolean().optional(),
  autoAssign: z.boolean().optional(),
  assignMode: z.enum(["turnos", "menos_asignadas", "aleatorio", "con_cita", "fijo"]).optional(),
  assignFixedUserId: z.string().min(1).nullable().optional(),
  /** Primera visita: ids de profesionales que atienden primero a los clientes nuevos; [] o null = sin regla. */
  firstVisitProfessionalIds: z.array(z.string().min(1)).max(100).nullable().optional(),
  bookingAssignMode: z
    .enum([
      "menos_citas_dia",
      "menos_citas_semana",
      "menos_tiempo_dia",
      "cliente_habitual",
      "turnos",
      "orden",
      "aleatorio",
    ])
    .optional(),
});

/** Firmar con el nombre del agente los mensajes que salen del CRM (owner only). */
export const PATCH = withCapability("company_config", async (session, req: Request) => {
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const { firstVisitProfessionalIds, ...rest } = body.data;
  // Solo se guardan personas de ESTE negocio (un id de otro negocio o inventado se descarta).
  let firstVisit: string[] | null | undefined;
  if (firstVisitProfessionalIds !== undefined) {
    const valid = new Set((await listProfessionals(session.organizationId)).map((p) => p.id));
    const ids = [...new Set(firstVisitProfessionalIds ?? [])].filter((id) => valid.has(id));
    firstVisit = ids.length > 0 ? ids : null;
  }
  if (Object.keys(rest).length > 0 || firstVisit !== undefined) {
    await getDb()
      .update(schema.organization)
      .set({ ...rest, ...(firstVisit !== undefined ? { firstVisitProfessionalIds: firstVisit } : {}) })
      .where(eq(schema.organization.id, session.organizationId));
  }
  return Response.json({ ok: true });
});
