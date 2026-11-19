import { notFound } from "next/navigation";
import { CatalogPageClient } from "@/components/agent/catalog-page-client";
import { catalogEnabled } from "@/server/catalog/flag";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  await requirePage("catalog");
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!catalogEnabled()) notFound();
  return <CatalogPageClient />;
}
