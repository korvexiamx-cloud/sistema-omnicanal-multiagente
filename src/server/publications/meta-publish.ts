import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { IG_GRAPH_BASE, IG_GRAPH_VERSION } from "@/server/instagram/send";
import type { InstagramCredentials } from "@/server/instagram/credentials";
import type { MessengerCredentials } from "@/server/messenger/credentials";

/**
 * Frontera de salida de las publicaciones (Constitución II): todo lo que el CRM
 * publica en Facebook e Instagram pasa por aquí. Solo Meta directo.
 *
 * Meta descarga el archivo desde una URL pública (`media.url`, firmada y de
 * vida corta): nunca se sube el binario.
 */

export type PublishedPost = { id: string; permalink: string | null };

export type PublishMedia = { kind: "image" | "video"; url: string };

const IG_POLL_INTERVAL_MS = 5_000;
const IG_POLL_MAX_MS = 6 * 60_000;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ---------- Facebook (Graph API con el token de la página) ---------- */

function fbPage(creds: MessengerCredentials): string {
  if (creds.source !== "meta" || !creds.pageId) {
    throw new MetaApiError(
      "Para publicar, Facebook debe estar conectado directo con Meta (Ajustes → Canales).",
      { status: 400 }
    );
  }
  return creds.pageId;
}

export async function publishFacebookFeed(
  creds: MessengerCredentials,
  input: { text: string; media: PublishMedia | null }
): Promise<PublishedPost> {
  const page = fbPage(creds);
  const { media, text } = input;

  if (!media) {
    const res = await graphRequest<{ id: string }>(`${page}/feed`, {
      method: "POST",
      token: creds.token,
      body: { message: text },
    });
    return { id: res.id, permalink: `https://www.facebook.com/${res.id}` };
  }
  if (media.kind === "image") {
    const res = await graphRequest<{ id: string; post_id?: string }>(`${page}/photos`, {
      method: "POST",
      token: creds.token,
      body: { url: media.url, caption: text },
    });
    const postId = res.post_id ?? res.id;
    return { id: postId, permalink: `https://www.facebook.com/${postId}` };
  }
  const res = await graphRequest<{ id: string }>(`${page}/videos`, {
    method: "POST",
    token: creds.token,
    body: { file_url: media.url, description: text },
  });
  return { id: res.id, permalink: `https://www.facebook.com/${res.id}` };
}

export async function publishFacebookStory(
  creds: MessengerCredentials,
  media: PublishMedia
): Promise<PublishedPost> {
  const page = fbPage(creds);

  if (media.kind === "image") {
    // La foto se sube sin publicar y luego se convierte en historia.
    const photo = await graphRequest<{ id: string }>(`${page}/photos`, {
      method: "POST",
      token: creds.token,
      body: { url: media.url, published: false },
    });
    const res = await graphRequest<{ success?: boolean; post_id?: string }>(`${page}/photo_stories`, {
      method: "POST",
      token: creds.token,
      body: { photo_id: photo.id },
    });
    return {
      id: res.post_id ?? photo.id,
      permalink: res.post_id ? `https://www.facebook.com/${res.post_id}` : null,
    };
  }

  // Video: 3 pasos (start → Meta descarga por URL → finish).
  const start = await graphRequest<{ video_id: string; upload_url: string }>(`${page}/video_stories`, {
    method: "POST",
    token: creds.token,
    body: { upload_phase: "start" },
  });
  const up = await fetch(start.upload_url, {
    method: "POST",
    headers: { Authorization: `OAuth ${creds.token}`, file_url: media.url },
  });
  if (!up.ok) {
    throw new MetaApiError(`Facebook no pudo descargar el video de la historia (${up.status})`, {
      status: up.status,
    });
  }
  const fin = await graphRequest<{ success?: boolean; post_id?: string }>(`${page}/video_stories`, {
    method: "POST",
    token: creds.token,
    body: { upload_phase: "finish", video_id: start.video_id },
  });
  return {
    id: fin.post_id ?? start.video_id,
    permalink: fin.post_id ? `https://www.facebook.com/${fin.post_id}` : null,
  };
}

/* ---------- Instagram (Instagram API with Instagram Login) ---------- */

async function igRequest<T>(
  creds: InstagramCredentials,
  path: string,
  opts: { method?: "GET" | "POST"; body?: Record<string, unknown> } = {}
): Promise<T> {
  if (creds.source !== "meta") {
    throw new MetaApiError(
      "Para publicar, Instagram debe estar conectado directo con Meta (Ajustes → Canales).",
      { status: 400 }
    );
  }
  let res: Response;
  try {
    res = await fetch(`${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${path}`, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${creds.token}`,
        ...(opts.body ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (cause) {
    throw new MetaApiError("No se pudo contactar la API de Instagram", { status: 0, details: cause });
  }
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string; code?: number; type?: string } })
    | null;
  if (!res.ok || !json || json.error) {
    throw new MetaApiError(json?.error?.message ?? `Instagram respondió ${res.status}`, {
      status: res.status,
      code: json?.error?.code ?? null,
      type: json?.error?.type ?? null,
      details: json,
    });
  }
  return json;
}

async function waitForContainer(creds: InstagramCredentials, containerId: string): Promise<void> {
  const deadline = Date.now() + IG_POLL_MAX_MS;
  for (;;) {
    const st = await igRequest<{ status_code?: string; status?: string }>(
      creds,
      `${containerId}?fields=status_code,status`
    );
    if (st.status_code === "FINISHED") return;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
      throw new MetaApiError(`Instagram no pudo procesar el archivo (${st.status ?? st.status_code})`, {
        status: 422,
      });
    }
    if (Date.now() > deadline) {
      throw new MetaApiError("Instagram tardó demasiado en procesar el archivo", { status: 504 });
    }
    await sleep(IG_POLL_INTERVAL_MS);
  }
}

export async function publishInstagram(
  creds: InstagramCredentials,
  input: { kind: "feed" | "story"; text: string; media: PublishMedia }
): Promise<PublishedPost> {
  const { media } = input;
  const body: Record<string, unknown> = {};
  if (input.kind === "story") body.media_type = "STORIES";
  else if (media.kind === "video") body.media_type = "REELS";
  if (media.kind === "image") body.image_url = media.url;
  else body.video_url = media.url;
  if (input.kind === "feed" && input.text) body.caption = input.text;

  const container = await igRequest<{ id: string }>(creds, `${creds.igUserId}/media`, {
    method: "POST",
    body,
  });
  await waitForContainer(creds, container.id);
  const published = await igRequest<{ id: string }>(creds, `${creds.igUserId}/media_publish`, {
    method: "POST",
    body: { creation_id: container.id },
  });

  let permalink: string | null = null;
  try {
    const info = await igRequest<{ permalink?: string }>(creds, `${published.id}?fields=permalink`);
    permalink = info.permalink ?? null;
  } catch {
    // El permalink es cosmético: la publicación ya salió.
  }
  return { id: published.id, permalink };
}

/** Traduce el error de Meta a algo que el negocio entienda y pueda corregir. */
export function describePublishError(err: unknown): string {
  if (err instanceof MetaApiError) {
    if (err.isAuthError) return "La conexión con Meta venció. Reconecta la cuenta en Ajustes → Canales.";
    if (err.code === 10 || err.code === 200 || err.code === 3) {
      return "Meta no dio permiso para publicar. Reconecta la cuenta y acepta el permiso de publicar.";
    }
    return err.message;
  }
  return err instanceof Error ? err.message : "Error desconocido";
}
