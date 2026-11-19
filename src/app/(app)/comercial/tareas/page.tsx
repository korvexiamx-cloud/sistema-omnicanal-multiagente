import { TasksClient } from "@/components/tasks/tasks-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  await requirePage("tasks");
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <TasksClient />
      </div>
    </div>
  );
}
