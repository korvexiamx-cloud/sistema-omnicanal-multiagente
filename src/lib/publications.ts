/** Publicaciones en redes — tipos, etiquetas y reglas compartidos por servidor y pantalla. */

export const PUBLICATION_DESTINATIONS = [
  "facebook_feed",
  "instagram_feed",
  "facebook_story",
  "instagram_story",
] as const;
export type PublicationDestination = (typeof PUBLICATION_DESTINATIONS)[number];

export const DESTINATION_LABEL: Record<PublicationDestination, string> = {
  facebook_feed: "Facebook · publicación",
  instagram_feed: "Instagram · publicación o reel",
  facebook_story: "Facebook · historia",
  instagram_story: "Instagram · historia",
};

export const DESTINATION_DETAIL: Record<PublicationDestination, string> = {
  facebook_feed: "En tu página: texto, foto o video",
  instagram_feed: "Foto en el feed; si es video sale como reel",
  facebook_story: "Foto o video por 24 h",
  instagram_story: "Foto o video por 24 h",
};

export function destinationPlatform(d: PublicationDestination): "facebook" | "instagram" {
  return d.startsWith("facebook") ? "facebook" : "instagram";
}

/** Destinos que no se pueden publicar sin foto o video. */
export function destinationNeedsMedia(d: PublicationDestination): boolean {
  return d !== "facebook_feed";
}

export type PublicationStatus = "scheduled" | "publishing" | "published" | "partial" | "failed";
export type TargetStatus = "pending" | "publishing" | "published" | "failed";
export type PublicationMediaKind = "none" | "image" | "video";

export const PUBLICATION_STATUS_LABEL: Record<PublicationStatus, string> = {
  scheduled: "Programada",
  publishing: "Publicando…",
  published: "Publicada",
  partial: "Parcial",
  failed: "Con errores",
};

export const TARGET_STATUS_LABEL: Record<TargetStatus, string> = {
  pending: "En espera",
  publishing: "Publicando…",
  published: "Publicada",
  failed: "Falló",
};

/** Instagram corta el pie a 2,200 caracteres; Facebook admite mucho más. */
export const PUBLICATION_TEXT_MAX = 2200;

export const PUBLICATION_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const PUBLICATION_VIDEO_MAX_BYTES = 300 * 1024 * 1024;
export const PUBLICATION_IMAGE_MIMES = ["image/jpeg", "image/png"];
export const PUBLICATION_VIDEO_MIMES = ["video/mp4", "video/quicktime"];

type PublicationTargetDto = {
  destination: PublicationDestination;
  status: TargetStatus;
  permalink: string | null;
  error: string | null;
};

export type PublicationDto = {
  id: string;
  text: string;
  mediaAssetId: string | null;
  mediaKind: PublicationMediaKind;
  status: PublicationStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  targets: PublicationTargetDto[];
};

type PublicationConnectionDto = {
  connected: boolean;
  name: string | null;
  /** Conectado de otra forma: no sirve para publicar. */
  direct: boolean;
  needsReconnect: boolean;
};

export type PublicationConnectionsDto = {
  facebook: PublicationConnectionDto;
  instagram: PublicationConnectionDto;
};
