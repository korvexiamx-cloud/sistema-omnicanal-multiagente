import { redirect } from "next/navigation";
import { resolveSessionResult } from "@/lib/auth/session";
import { getAccess } from "@/server/roles/service";

export const dynamic = "force-dynamic";

// Orden de las pestañas; entra a la primera que el rol puede ver.
const ORDER = [
  ["inbox", "/comunicacion/bandeja"],
  ["team-chat", "/comunicacion/chat-de-equipo"],
  ["comments", "/comunicacion/comentarios"],
  ["bulk-messages", "/comunicacion/mensajeria-masiva"],
] as const;

export default async function ComunicacionIndexPage() {
  const result = await resolveSessionResult();
  if (result.kind !== "ok") redirect("/login");
  const access = await getAccess(result.session);
  const first = ORDER.find(([page]) => access.pages.has(page));
  redirect(first ? first[1] : "/dashboard");
}
