import { withPage } from "@/lib/api";
import { taskSummary } from "@/server/tasks/service";

export const dynamic = "force-dynamic";

/** Para el menú y la alerta: tareas abiertas y vencidas (mías y del equipo). */
export const GET = withPage("tasks", async (session) => {
  return Response.json(await taskSummary(session.organizationId, session.userId));
});
