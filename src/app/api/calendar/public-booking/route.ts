import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getLinkForOrg, saveLinkForOrg, type PublicLink } from "@/server/agenda/public-booking";

export const dynamic = "force-dynamic";

function dto(link: PublicLink | null) {
  if (!link) return { exists: false, enabled: false, title: "Agenda tu cita", intro: "", url: null };
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  return { exists: true, enabled: link.enabled, title: link.title, intro: link.intro, url: `${base}/reservar/${link.linkKey}` };
}

/** El enlace de reserva pública del negocio (para copiarlo y compartirlo). Solo quien edita la agenda de otros. */
export const GET = withCapability("agenda_edit_others", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json(dto(await getLinkForOrg(session.organizationId)));
});

const putSchema = z.object({
  enabled: z.boolean().optional(),
  title: z.string().max(200).optional(),
  intro: z.string().max(1000).optional(),
  /** true = genera una llave nueva: el enlace anterior deja de funcionar. */
  rotate: z.boolean().optional(),
});

export const PUT = withCapability("agenda_edit_others", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json(dto(await saveLinkForOrg(session.organizationId, body.data)));
  } catch {
    return apiError(500, "save_failed", "No se pudo guardar");
  }
});
