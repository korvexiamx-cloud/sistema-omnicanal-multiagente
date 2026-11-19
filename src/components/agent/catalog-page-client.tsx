"use client";

import { CatalogSalesToggle } from "@/components/agent/catalog-sales-toggle";
import { CatalogClient } from "@/components/settings/catalog-client";

/**
 * Catálogo como pestaña de Negocio: la lista de artículos y nada más. Los artículos se capturan a mano (con sus
 * fotos y videos): el agente responde con ellos, no con un texto de prompt.
 */
export function CatalogPageClient() {
  return (
    <div className="-mx-4 sm:-mx-6">
      <CatalogSalesToggle />
      <CatalogClient />
    </div>
  );
}
