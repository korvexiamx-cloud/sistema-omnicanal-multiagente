import { redirect } from "next/navigation";
import { resolveSessionResult } from "@/lib/auth/session";
import { getAccess } from "@/server/roles/service";

export const dynamic = "force-dynamic";

// Orden de las pestañas; entra a la primera que el rol puede ver.
const ORDER = [
  ["contacts", "/comercial/contactos"],
  ["pipeline", "/comercial/pipeline"],
  ["bookings", "/comercial/citas"],
  ["tasks", "/comercial/tareas"],
  ["tickets", "/comercial/tickets"],
  ["informes", "/comercial/informes"],
  ["tags", "/comercial/etiquetas"],
] as const;

export default async function ComercialIndexPage() {
  const result = await resolveSessionResult();
  if (result.kind !== "ok") redirect("/login");
  const access = await getAccess(result.session);
  const first = ORDER.find(([page]) => access.pages.has(page));
  redirect(first ? first[1] : "/dashboard");
}
