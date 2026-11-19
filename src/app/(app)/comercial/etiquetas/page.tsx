import { TagsClient } from "@/components/tags/tags-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function TagsPage() {
  await requirePage("tags");
  return <TagsClient />;
}
