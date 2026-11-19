import { withPage } from "@/lib/api";
import { agendaEnabled } from "@/server/agenda/flag";
import { listProfessionals } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";
import { todayInOrgTz } from "@/server/reports/data";

export const dynamic = "force-dynamic";

/** Lo que la pantalla de reportes necesita para los filtros: personas que atienden, zona horaria y «hoy» del negocio. */
export const GET = withPage("reports", async (session) => {
  const settings = await getSettings(session.organizationId);
  const professionals = agendaEnabled()
    ? (await listProfessionals(session.organizationId, { onlyActive: true })).map((p) => ({ id: p.id, name: p.name }))
    : [];
  return Response.json({ today: todayInOrgTz(settings.timezone), timezone: settings.timezone, agenda: agendaEnabled(), professionals });
});
