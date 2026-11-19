import { publicacionesDisabledResponse, publicacionesEnabledFor } from "@/server/publications/flag";
import { z } from "zod";
import { apiError, parseBody, withManager, withPage } from "@/lib/api";
import { PUBLICATION_DESTINATIONS, PUBLICATION_TEXT_MAX } from "@/lib/publications";
import {
  createPublication,
  getConnections,
  listPublications,
  PublicationInputError,
} from "@/server/publications/service";

export const dynamic = "force-dynamic";

/** Lista de publicaciones recientes + qué redes están listas para publicar. */
export const GET = withPage("inbox", async (session) => {
  if (!publicacionesEnabledFor(session.organizationId)) return publicacionesDisabledResponse();
  const [publications, connections] = await Promise.all([
    listPublications(session.organizationId),
    getConnections(session.organizationId),
  ]);
  return Response.json({ publications, connections });
});

const createSchema = z.object({
  text: z.string().max(PUBLICATION_TEXT_MAX),
  mediaAssetId: z.string().min(1).max(64).nullable(),
  destinations: z.array(z.enum(PUBLICATION_DESTINATIONS)).min(1),
  /** ISO; ausente = publicar ahora. */
  scheduledAt: z.string().datetime().nullable(),
});

/** Publica ahora (202: sigue en segundo plano) o programa. Solo propietario/administrador. */
export const POST = withManager(async (session, req: Request) => {
  if (!publicacionesEnabledFor(session.organizationId)) return publicacionesDisabledResponse();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  let scheduledAt: Date | null = null;
  if (body.data.scheduledAt) {
    scheduledAt = new Date(body.data.scheduledAt);
    if (scheduledAt.getTime() < Date.now() + 60_000) {
      return apiError(422, "invalid", "Programa la publicación al menos 1 minuto en el futuro");
    }
  }
  try {
    const id = await createPublication({
      organizationId: session.organizationId,
      userId: session.userId,
      text: body.data.text,
      mediaAssetId: body.data.mediaAssetId,
      destinations: body.data.destinations,
      scheduledAt,
    });
    return Response.json({ id }, { status: 202 });
  } catch (err) {
    if (err instanceof PublicationInputError) return apiError(422, "invalid", err.message);
    throw err;
  }
});
