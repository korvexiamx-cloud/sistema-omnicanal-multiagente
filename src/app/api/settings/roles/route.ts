import { z } from "zod";
import { apiError, parseBody, withManager } from "@/lib/api";
import { CAPABILITIES, PAGES, PAGE_SECTIONS } from "@/lib/permissions";
import { logAudit } from "@/server/audit/log";
import { createRole, duplicateRole, listRoles } from "@/server/roles/service";

export const dynamic = "force-dynamic";

/**
 * Roles y permisos: SOLO propietario y administrador (withManager). Ningún otro
 * rol —ni siquiera de solo lectura— ve esta superficie.
 */
export const GET = withManager(async (session) => {
  return Response.json({
    roles: await listRoles(session.organizationId),
    capabilities: CAPABILITIES,
    // Las páginas que ya no existen (Ayúdame, Atiéndelo) no se ofrecen para activar.
    pages: PAGES.filter((p) => !("hidden" in p && p.hidden)),
    sections: PAGE_SECTIONS,
    canChangeAdmins: session.role === "owner",
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200).nullish(),
  capabilities: z.array(z.string()).max(60).optional(),
  pages: z.array(z.string()).max(100).optional(),
  /** Duplica este rol (copia nombre, capacidades y páginas). */
  duplicateOf: z.string().min(1).optional(),
});

export const POST = withManager(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const role = d.duplicateOf
    ? await duplicateRole(session.organizationId, d.duplicateOf)
    : await createRole(session.organizationId, d);
  if (!role) return apiError(404, "not_found", "Rol no encontrado");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: d.duplicateOf ? "role.duplicated" : "role.created",
    entityType: "role",
    entityId: role.id,
    metadata: { name: role.name, capabilities: role.capabilities, pages: role.pages },
  });
  return Response.json({ role }, { status: 201 });
});
