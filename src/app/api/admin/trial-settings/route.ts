import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { getTrialConfig, saveTrialConfig } from "@/server/platform/trial-config";

export const dynamic = "force-dynamic";

/** Días de la prueba de autoservicio (el administrador los edita). La prueba no regala consumo de IA/voz. */
export const GET = withSuperAdmin(async () => Response.json(await getTrialConfig()));

const bodySchema = z.object({
  days: z.number().int().min(1).max(90),
});

export const PUT = withSuperAdmin(async (_admin, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  return Response.json(await saveTrialConfig(body.data));
});
