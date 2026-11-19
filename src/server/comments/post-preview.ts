import { graphRequest } from "@/lib/meta/client";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { IG_GRAPH_BASE, IG_GRAPH_VERSION } from "@/server/instagram/send";
import type { CommentChannel, PostPreviewDto } from "@/lib/comments";

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: PostPreviewDto | null }>();

/**
 * Datos de la publicación donde se comentó, para mostrarlos junto al comentario.
 * Si Meta no los da (token sin permiso, publicación borrada) devuelve null: la
 * pantalla simplemente no muestra la vista previa.
 */
export async function getPostPreview(
  organizationId: string,
  channel: CommentChannel,
  postId: string
): Promise<PostPreviewDto | null> {
  const key = `${organizationId}:${channel}:${postId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let value: PostPreviewDto | null = null;
  try {
    value = channel === "facebook" ? await fetchFacebook(organizationId, postId) : await fetchInstagram(organizationId, postId);
  } catch (err) {
    console.warn(`[comentarios] no se pudo leer la publicación ${postId}:`, err instanceof Error ? err.message : err);
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function fetchFacebook(organizationId: string, postId: string): Promise<PostPreviewDto | null> {
  const creds = await getMessengerCredentialsByOrg(organizationId);
  if (!creds || creds.source !== "meta") return null;
  const p = await graphRequest<{
    message?: string;
    story?: string;
    full_picture?: string;
    permalink_url?: string;
    created_time?: string;
  }>(`${postId}?fields=message,story,full_picture,permalink_url,created_time`, { token: creds.token });
  return {
    text: p.message ?? p.story ?? null,
    imageUrl: p.full_picture ?? null,
    permalink: p.permalink_url ?? null,
    createdAt: p.created_time ?? null,
  };
}

async function fetchInstagram(organizationId: string, mediaId: string): Promise<PostPreviewDto | null> {
  const creds = await getInstagramCredentialsByOrg(organizationId);
  if (!creds || creds.source !== "meta") return null;
  const res = await fetch(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${mediaId}?fields=caption,media_type,media_url,thumbnail_url,permalink,timestamp`,
    { headers: { Authorization: `Bearer ${creds.token}` } }
  );
  if (!res.ok) return null;
  const m = (await res.json()) as {
    caption?: string;
    media_type?: string;
    media_url?: string;
    thumbnail_url?: string;
    permalink?: string;
    timestamp?: string;
  };
  return {
    text: m.caption ?? null,
    imageUrl: (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url) ?? null,
    permalink: m.permalink ?? null,
    createdAt: m.timestamp ?? null,
  };
}
