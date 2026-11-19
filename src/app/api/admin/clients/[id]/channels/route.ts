import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { isChannel } from "@/lib/channels";
import { updateClientChannels } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  // null = hereda todos los canales que la instancia tenga encendidos.
  channels: z
    .array(z.string().refine(isChannel, "Canal desconocido"))
    .nullable(),
});

/**
 * Qué canales puede usar este cliente. WhatsApp siempre está disponible y no
 * hace falta mandarlo; lo que se mande aquí solo puede recortar lo que la
 * instancia ya tiene encendido con `CHANNELS`, nunca ampliarlo.
 */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  await updateClientChannels(id, body.data.channels);
  return Response.json({ ok: true });
});
