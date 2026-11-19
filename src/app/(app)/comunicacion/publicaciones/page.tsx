import { PublicationsClient } from "@/components/publications/publications-client";
import { PublicacionesProximamente } from "@/components/publications/publications-soon";
import { getSessionOrNull } from "@/lib/auth/session";
import { isManager } from "@/lib/roles";
import { publicacionesEnabledFor } from "@/server/publications/flag";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function PublicacionesPage() {
  await requirePage("inbox");
  const session = await getSessionOrNull();
  // Publicaciones está en construcción: se ve «Próximamente» hasta quitar esta línea.
  const EN_CONSTRUCCION = true;
  if (EN_CONSTRUCCION || !publicacionesEnabledFor(session?.organizationId)) return <PublicacionesProximamente />;
  return <PublicationsClient canPublish={session ? isManager(session.role) : false} />;
}
