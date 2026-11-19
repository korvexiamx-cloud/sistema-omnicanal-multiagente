import { apiError, withAuth } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { canEditProfessionalAgenda } from "@/server/agenda/access";
import { GcalError, exchangeCode, probeCalendar } from "@/server/agenda/gcal/client";
import { gcalConfigured } from "@/server/agenda/gcal/config";
import { readState } from "@/server/agenda/gcal/connect";
import { syncLink } from "@/server/agenda/gcal/import";
import { saveLink } from "@/server/agenda/gcal/links";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getAccess } from "@/server/roles/service";
import { listLocations, listProfessionals } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

function backTo(path: string, status: string): Response {
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const sep = path.includes("?") ? "&" : "?";
  return Response.redirect(`${base}${path}${sep}google=${status}`);
}

/**
 * Vuelta del consentimiento de Google. Se vuelven a comprobar los permisos de
 * quien vuelve (la cookie de estado no es una autorización): una persona solo
 * conecta SU calendario; la ubicación, quien edita la agenda de otros.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!gcalConfigured()) return apiError(404, "not_configured", "Google Calendar no está configurado en esta instancia");

  const url = new URL(req.url);
  const state = await readState(url.searchParams.get("state"));
  if (!state) return apiError(400, "invalid_state", "La conexión expiró; vuelve a intentarlo");
  if (url.searchParams.get("error")) return backTo(state.back, "cancelled");
  const code = url.searchParams.get("code");
  if (!code) return backTo(state.back, "error");

  try {
    if (state.kind === "pro") {
      const pro = (await listProfessionals(session.organizationId)).find((p) => p.id === state.id);
      if (!pro || !(await canEditProfessionalAgenda(session, pro.id))) return backTo(state.back, "forbidden");
    } else {
      const access = await getAccess(session);
      const loc = (await listLocations(session.organizationId)).find((l) => l.id === state.id);
      if (!loc || !access.capabilities.has("agenda_edit_others")) return backTo(state.back, "forbidden");
    }

    const { refreshToken } = await exchangeCode(code);
    const email = await probeCalendar({ id: "probe", refreshToken, calendarId: "primary" });
    const link = await saveLink({
      organizationId: session.organizationId,
      professionalId: state.kind === "pro" ? state.id : null,
      locationId: state.kind === "loc" ? state.id : null,
      googleEmail: email,
      refreshToken,
    });
    // Primera sincronización de inmediato (no espera al barrido): sin bloquear la vuelta si tarda.
    void syncLink(link);
    return backTo(state.back, "ok");
  } catch (err) {
    console.warn(`[gcal] conexión falló: ${err}`);
    return backTo(state.back, err instanceof GcalError && err.authBroken ? "denied" : "error");
  }
});
