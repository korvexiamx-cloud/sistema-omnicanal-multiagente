import { requirePage } from "@/server/roles/guard";
import { InvoicingClient } from "@/components/invoicing/invoicing-client";

export const dynamic = "force-dynamic";

export default async function InvoicingPage() {
  await requirePage("invoicing");
  // Documentos con datos fiscales y montos: como Reportes, solo para quien administra.
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="p-4 sm:px-6 sm:py-4">
        <InvoicingClient />
      </div>
    </div>
  );
}
