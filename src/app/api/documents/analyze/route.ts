import { apiError, withCapability } from "@/lib/api";
import { renderInsightForAgent } from "@/lib/doc-insight";
import { BodyTooLargeError, readBodyCapped } from "@/lib/read-body";
import { MAX_UNDERSTAND_BYTES, understandFile } from "@/server/documents/understand";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * «Probar un archivo»: lo lee el sistema (sin IA) y devuelve lo que entendió y lo que recibiría el agente. No guarda
 * nada. Cuerpo crudo (se lee con tope, en streaming), nombre en `?name=`. Un archivo que no se pudo leer responde 200 con
 * `insight.status = "ilegible"` y el motivo, para que la pantalla lo explique.
 */
export const POST = withCapability("agent_catalog", async (_session, req: Request) => {
  let data: Buffer;
  try {
    data = await readBodyCapped(req, MAX_UNDERSTAND_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return apiError(413, "too_large", `El archivo pesa más de ${Math.round(MAX_UNDERSTAND_BYTES / 1048576)} MB.`);
    }
    return apiError(400, "invalid", "No se pudo recibir el archivo.");
  }
  if (data.byteLength === 0) return apiError(422, "invalid", "El archivo está vacío.");
  const name = (new URL(req.url).searchParams.get("name") ?? "").replace(/[\/\u0000-\u001f]/g, "_").slice(0, 120) || null;
  const insight = await understandFile(data, name);
  return Response.json({ insight, forAgent: renderInsightForAgent(insight, name) });
});
