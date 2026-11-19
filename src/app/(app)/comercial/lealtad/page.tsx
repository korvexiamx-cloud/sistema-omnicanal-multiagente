import { eq } from "drizzle-orm";
import { LoyaltyClient } from "@/components/loyalty/loyalty-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function LoyaltyPage() {
  const access = await requirePage("loyalty");
  const session = await getSessionOrNull();
  let orgName = "Mi negocio";
  let businessType: string | null = null;
  if (session) {
    const [org] = await getDb()
      .select({ name: schema.organization.name, businessType: schema.organization.businessType })
      .from(schema.organization)
      .where(eq(schema.organization.id, session.organizationId))
      .limit(1);
    if (org?.name) orgName = org.name;
    businessType = org?.businessType ?? null;
  }
  // El layout de Comercial es `bare` (overflow-hidden): cada página pone su propio scroll, si no los premios
  // y todo lo que queda debajo del diseño no se alcanzan.
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <LoyaltyClient
        orgName={orgName}
        businessType={businessType}
        canManage={access?.capabilities.has("company_config") ?? false}
        canStamp={access?.capabilities.has("contacts_edit") ?? false}
      />
    </div>
  );
}
