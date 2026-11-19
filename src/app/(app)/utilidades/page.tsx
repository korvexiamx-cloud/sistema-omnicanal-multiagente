import Link from "next/link";
import { UtilityOverview, type OverviewUtility } from "@/components/utilidades/utility-overview";
import { getSessionOrNull } from "@/lib/auth/session";
import { businessTypeById, FEATURED_BUSINESS_TYPES } from "@/lib/business-types";
import { getBusinessType } from "@/server/business-type";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

/**
 * Resumen de las herramientas del giro (la primera pestaña; las demás son las herramientas). Sin giro, explica dónde
 * elegirlo.
 */
export default async function UtilidadesPage() {
  await requirePage("informes");
  const session = await getSessionOrNull();
  const type = session ? businessTypeById(await getBusinessType(session.organizationId)) : null;

  if (type && type.utilities.length > 0) {
    const utilities: OverviewUtility[] = type.utilities.map((u) => ({
      id: u.id,
      name: u.name,
      description: u.description,
      icon: u.icon,
      kind: u.tool ? "calculadora" : "formato",
      fields: u.tool ? 0 : u.fields.filter((f) => f.type !== "heading").length,
    }));
    const giro = FEATURED_BUSINESS_TYPES.find((f) => f.id === type.id)?.label ?? type.label;
    return (
      <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
        <div className="p-4 sm:p-6">
          <UtilityOverview giro={giro} examples={type.examples} utilities={utilities} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="space-y-4 p-4 sm:p-6">
        <h1 className="text-xl font-bold tracking-tight">Utilidades</h1>
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-text-3">
          Aún no elegiste el giro de tu negocio. Elígelo en{" "}
          <Link href="/negocio/marca" className="font-semibold text-brand-text underline">
            Negocio → Marca
          </Link>{" "}
          y aquí aparecerán las herramientas propias de tu giro.
        </div>
      </div>
    </div>
  );
}
