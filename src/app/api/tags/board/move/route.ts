import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { moveContactBetweenTags, tagsBelongToOrg } from "@/server/tags/board";

export const dynamic = "force-dynamic";

const moveSchema = z.object({
  contactId: z.string().min(1),
  /** `null` = venía de «Sin etiqueta». */
  fromTagId: z.string().min(1).nullable(),
  /** `null` = lo soltó en «Sin etiqueta»: solo se le quita la etiqueta de origen. */
  toTagId: z.string().min(1).nullable(),
});

/** Arrastrar un contacto entre columnas del tablero de etiquetas (quita la de origen, pone la de destino). */
export const POST = withCapability("contacts_edit", async (session, req: Request) => {
  const body = await parseBody(req, moveSchema);
  if (!body.ok) return body.response;
  const { contactId, fromTagId, toTagId } = body.data;
  const ids = [fromTagId, toTagId].filter((x): x is string => Boolean(x));
  if (!(await tagsBelongToOrg(session.organizationId, ids))) {
    return apiError(422, "invalid_tag", "Etiqueta inexistente");
  }
  const tags = await moveContactBetweenTags(session.organizationId, { contactId, fromTagId, toTagId });
  if (!tags) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json({ tags });
});
