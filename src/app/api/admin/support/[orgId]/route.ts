import { apiError, withSuperAdmin } from "@/lib/api";
import { parseSupportRequest } from "@/server/support/request";
import {
  adminFileUrl,
  listSupportMessages,
  markReadByStaff,
  organizationExists,
  postStaffMessage,
} from "@/server/support/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orgId: string }> };

/** El hilo de un negocio. Abrirlo marca lo que escribió el negocio como visto por el operador. */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Ctx) => {
  const { orgId } = await ctx.params;
  if (!(await organizationExists(orgId))) return apiError(404, "not_found", "Negocio no encontrado");
  await markReadByStaff(orgId);
  return Response.json({ messages: await listSupportMessages(orgId, adminFileUrl(orgId)) });
});

/** el operador contesta en el hilo del negocio (JSON o multipart con archivos; `name` = con qué nombre firma, vacío = «SOPORTE»). */
export const POST = withSuperAdmin(async (_admin, req: Request, ctx: Ctx) => {
  const { orgId } = await ctx.params;
  if (!(await organizationExists(orgId))) return apiError(404, "not_found", "Negocio no encontrado");
  const parsed = await parseSupportRequest(req);
  if (!parsed.ok) return parsed.response;
  const message = await postStaffMessage(orgId, parsed.name, { text: parsed.text, sticker: parsed.sticker, files: parsed.files });
  return Response.json({ message }, { status: 201 });
});
