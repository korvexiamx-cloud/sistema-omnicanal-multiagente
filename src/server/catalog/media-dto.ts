import type { MediaRow } from "@/server/catalog/media";

export type CatalogMediaDto = {
  id: string;
  kind: "image" | "video";
  mime: string;
  source: "upload" | "link";
  sourceUrl: string | null;
  position: number;
  /** Ruta autenticada del archivo (con versión para no servir uno viejo). */
  url: string;
};

export function toMediaDto(itemId: string, r: MediaRow): CatalogMediaDto {
  return {
    id: r.id,
    kind: r.kind,
    mime: r.mime,
    source: r.source,
    sourceUrl: r.sourceUrl,
    position: r.position,
    url: `/api/catalog/${itemId}/media/${r.id}`,
  };
}
