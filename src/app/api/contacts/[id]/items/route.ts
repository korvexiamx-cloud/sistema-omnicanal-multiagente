import { withAuth } from "@/lib/api";
import { getBranding } from "@/server/branding";
import { listLeadItems } from "@/server/leads/items";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Historial de servicios/compras de un contacto (lo mismo que el cajón del trato, pero por contacto, para la
 * pantalla de Contactos). Va acotado a la organización: un contacto de otra no devuelve nada.
 */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const [items, branding] = await Promise.all([
    listLeadItems(session.organizationId, id),
    getBranding(session.organizationId),
  ]);
  return Response.json({ items, currency: branding.currency });
});
