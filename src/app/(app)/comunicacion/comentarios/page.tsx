import { redirect } from "next/navigation";
import { requirePage } from "@/server/roles/guard";
import { getSessionOrNull } from "@/lib/auth/session";
import { CommentsClient } from "@/components/comments/comments-client";
import { commentsAvailable } from "@/server/comments/access";

export const dynamic = "force-dynamic";

export default async function CommentsPage() {
  await requirePage("comments");
  const session = await getSessionOrNull();
  // Sin Facebook ni Instagram asignados, esta sección no existe para el negocio.
  if (session && !(await commentsAvailable(session.organizationId))) redirect("/comunicacion/bandeja");
  return <CommentsClient />;
}
