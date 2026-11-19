import { PipelineClient } from "@/components/pipeline/pipeline-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  await requirePage("pipeline");
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <PipelineClient />
      </div>
    </div>
  );
}
