import { notFound, redirect } from "next/navigation";
import { InformesClient } from "@/components/informes/informes-client";
import { UtilityToolView } from "@/components/utilidades/utility-tool";
import { getSessionOrNull } from "@/lib/auth/session";
import { utilityOf } from "@/lib/business-types";
import { ensureUtilityTemplate, getBusinessType } from "@/server/business-type";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

/** Una utilidad del giro: un formato de Informes fijo (se crea la primera vez que se abre). */
export default async function UtilidadPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("informes");
  const session = await getSessionOrNull();
  if (!session) return null;
  const { id } = await params;
  const type = await getBusinessType(session.organizationId);
  // Sin giro (o cambió): a la lista, que explica dónde elegirlo.
  if (!type) redirect("/utilidades");
  const utility = utilityOf(type, id);
  if (!utility) notFound();
  // Una calculadora no guarda nada: se arma en el navegador.
  if (utility.tool) {
    return (
      <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        <div className="p-4 sm:p-6">
          <UtilityToolView toolId={utility.tool} title={utility.name} description={utility.description} />
        </div>
      </div>
    );
  }
  const template = await ensureUtilityTemplate(session.organizationId, session.userId, utility);

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:p-6">
        <InformesClient utility={{ templateId: template.id, label: utility.name, description: utility.description }} />
      </div>
    </div>
  );
}
