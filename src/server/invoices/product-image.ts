import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { listMedia } from "@/server/catalog/media";

/**
 * La foto principal de un artículo (la primera imagen de su multimedia; en artículos de antes, la foto única). Sin
 * imagen, null. Solo artículos de la organización.
 */
export async function catalogPrimaryImage(
  organizationId: string,
  itemId: string
): Promise<{ assetId: string; mime: string } | null> {
  const first = (await listMedia(organizationId, itemId)).find((r) => r.kind === "image");
  if (first) return { assetId: first.assetId, mime: first.mime };
  const item = (
    await getDb()
      .select({ id: schema.catalogItem.id, imageMime: schema.catalogItem.imageMime })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
      .limit(1)
  )[0];
  return item?.imageMime ? { assetId: `catalog-${item.id}`, mime: item.imageMime } : null;
}
