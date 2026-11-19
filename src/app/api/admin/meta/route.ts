import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { getMetaConfigStatus, saveStoredMetaConfig } from "@/server/platform/meta-config";

export const dynamic = "force-dynamic";

/** Estado de la app de Meta de la instancia. Nunca devuelve los secretos. */
export const GET = withSuperAdmin(async () => {
  return Response.json(await getMetaConfigStatus());
});

// Cadena vacía = borrar el campo (vuelve al respaldo de variables de entorno);
// campo ausente = conservar. Por eso los secretos en blanco no pisan lo guardado.
const field = z.string().trim().max(500).optional();
const putSchema = z.object({
  appId: field,
  appSecret: field,
  whatsappConfigId: field,
  facebookLoginConfigId: field,
  instagramAppId: field,
  instagramAppSecret: field,
});

export const PUT = withSuperAdmin(async (_admin, req: Request) => {
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  await saveStoredMetaConfig(body.data);
  return Response.json(await getMetaConfigStatus());
});
