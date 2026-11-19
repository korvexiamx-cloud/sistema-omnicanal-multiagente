import { withCapability } from "@/lib/api";
import { refreshContactProfile } from "@/server/contacts/profile-refresh";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * «Actualizar nombre y foto» de un contacto de Messenger o Instagram: vuelve a preguntarle a Meta y devuelve el motivo real
 * si no lo entrega. Responde 200 con `ok: false` y el mensaje (no es un error del sistema: es lo que Meta permite).
 */
export const POST = withCapability("contacts_edit", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json(await refreshContactProfile(session.organizationId, id));
});
