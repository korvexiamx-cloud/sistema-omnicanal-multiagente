import { eq } from "drizzle-orm";
import { safeMediaHeaders } from "@/lib/safe-media";
import { getDb, schema } from "@/lib/db";
import { verifyVoiceMediaToken } from "@/lib/meta/public-media-token";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ assetId: string }> };

/**
 * Única ruta SIN sesión de todo el CRM — a propósito: Instagram/Messenger
 * exigen que `payload.url` de un adjunto saliente sea alcanzable por sus
 * propios servidores (a diferencia de WhatsApp/Telegram, que aceptan el
 * binario subido directo). Protegida por un token HMAC de vida corta atado
 * al assetId exacto (`signVoiceMediaToken` — el nombre viene de cuando solo
 * servía notas de voz; hoy sirve cualquier `mediaAsset`: audio, imagen o
 * video); sin token válido, 404 — nunca se revela si el asset existe.
 */
export const GET = async (req: Request, ctx: Params) => {
  const { assetId } = await ctx.params;
  if (!/^[\w.-]{1,64}$/.test(assetId)) {
    return new Response("not found", { status: 404 });
  }
  const token = new URL(req.url).searchParams.get("token");
  if (!token || !verifyVoiceMediaToken(assetId, token)) {
    return new Response("not found", { status: 404 });
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(schema.mediaAsset)
    .where(eq(schema.mediaAsset.id, assetId))
    .limit(1);
  const asset = rows[0];
  if (!asset || asset.fetchStatus !== "available") {
    return new Response("not found", { status: 404 });
  }

  try {
    const data = await readMediaFile(asset.organizationId, assetId);
    return new Response(new Uint8Array(data), {
      headers: {
        ...safeMediaHeaders(asset.mimeType, asset.fileName),
        "content-length": String(data.byteLength),
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return new Response("not found", { status: 404 });
  }
};
