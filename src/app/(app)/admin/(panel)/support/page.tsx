import type { Metadata } from "next";
import SupportConsole from "@/components/admin-panel/support-console";
import { PageBody } from "@/components/admin-panel/ui";
import { getPlatform } from "@/lib/platform-mode";

import { requirePanelPage } from "@/server/admin/guard";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat de clientes" };

export default async function SupportPage() {
  await requirePanelPage(); // el layout no se re-ejecuta al navegar: cada página se protege sola
  return (
    <PageBody>
      {!getPlatform().support && (
        <p className="rounded-md bg-warning-tint p-3 text-sm text-warning-text">
          El chat de Soporte está apagado en esta instancia (PLATFORM_SUPPORT=off): los negocios no pueden escribirte desde su CRM.
        </p>
      )}
      <SupportConsole />
    </PageBody>
  );
}
