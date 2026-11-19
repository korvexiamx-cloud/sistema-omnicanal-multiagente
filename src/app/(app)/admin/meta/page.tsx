import { redirect } from "next/navigation";
import { isCurrentUserSuperAdmin } from "@/lib/auth/session";
import { MetaAdminClient } from "@/components/admin/meta-client";
import { ConnectionsCard } from "@/components/admin/connections-card";
import { InstagramClient } from "@/components/settings/instagram-client";
import { MessengerClient } from "@/components/settings/messenger-client";
import { WhatsappWizard } from "@/components/settings/whatsapp-wizard";
import { CollapsibleSection } from "@/components/ui/collapsible-section";

export const dynamic = "force-dynamic";

export default async function AdminMetaPage() {
  if (!(await isCurrentUserSuperAdmin())) redirect("/comunicacion/bandeja");
  return (
    <div className="flex h-full w-full flex-col">
      <nav aria-label="App de Meta" className="flex h-16 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-subtle px-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span
          aria-current="page"
          className="flex items-center rounded-t-md border-b-2 border-brand px-4 py-2 text-[15px] font-semibold uppercase text-brand-text"
        >
          App de Meta
        </span>
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="space-y-6 p-4 sm:px-6 sm:py-4">
          <MetaAdminClient>
            <ConnectionsCard />
          </MetaAdminClient>
          <CollapsibleSection
            title="Conexión manual de este negocio"
          >
            <CollapsibleSection title="WhatsApp · reconectar / actualizar el número" className="bg-background">
              <WhatsappWizard tech />
            </CollapsibleSection>
            <CollapsibleSection title="Instagram · app propia" className="bg-background">
              <InstagramClient tech />
            </CollapsibleSection>
            <CollapsibleSection title="Messenger · app propia" className="bg-background">
              <MessengerClient tech />
            </CollapsibleSection>
          </CollapsibleSection>
        </div>
      </div>
    </div>
  );
}
