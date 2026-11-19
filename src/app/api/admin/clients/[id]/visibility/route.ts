import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientVisibility } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  whatsappEnabled: z.boolean().optional(),
  aiSettingsEnabled: z.boolean().optional(),
});

/** Muestra u oculta WhatsApp y la pestaña IA de este cliente. */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await updateClientVisibility(id, body.data);
  return Response.json({ ok: true });
});
