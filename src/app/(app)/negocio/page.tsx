import { redirect } from "next/navigation";
import { resolveSessionResult } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { catalogEnabled } from "@/server/catalog/flag";
import { pagosEnabled } from "@/server/payments/flag";
import { getAccess } from "@/server/roles/service";

export const dynamic = "force-dynamic";

// Mismo orden que las pestañas de la sección; entra a la primera que la instancia y el rol permiten.
export default async function NegocioIndexPage() {
  const result = await resolveSessionResult();
  if (result.kind !== "ok") redirect("/login");
  const access = await getAccess(result.session);
  type Page = Parameters<typeof access.pages.has>[0];
  const order: Array<[Page, string, boolean]> = [
    ["catalog", "/negocio/catalogo", catalogEnabled()],
    ["settings-agenda", "/negocio/agenda", agendaEnabled()],
    ["settings-templates", "/negocio/plantillas", true],
    ["settings-payments", "/negocio/metodos-de-pago", pagosEnabled()],
    ["settings-company", "/negocio/marca", true],
  ];
  const first = order.find(([page, , on]) => on && access.pages.has(page));
  redirect(first ? first[1] : "/dashboard");
}
