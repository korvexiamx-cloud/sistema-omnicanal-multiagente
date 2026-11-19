import { withAuth } from "@/lib/api";
import { loadTagBoard } from "@/server/tags/board";

export const dynamic = "force-dynamic";

/** Datos del tablero de etiquetas: columnas por etiqueta + «Sin etiqueta». */
export const GET = withAuth(async (session) => {
  return Response.json(await loadTagBoard(session.organizationId));
});
