import { LabClient } from "@/components/lab/lab-client";
import { requirePage } from "@/server/roles/guard";

import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { isLabEnabled } from "@/server/org-features";

export const dynamic = "force-dynamic";

export default async function LabPage() {
  await requirePage("lab");
  const session = await getSessionOrNull();
  // Sin Laboratorio para este negocio (lo decide el súper-admin): no existe.
  if (session && !(await isLabEnabled(session.organizationId))) redirect("/comunicacion/bandeja");
  return <LabClient />;
}
