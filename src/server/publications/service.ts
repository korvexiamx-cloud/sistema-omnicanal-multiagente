import { and, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { signVoiceMediaToken } from "@/lib/meta/public-media-token";
import {
  destinationNeedsMedia,
  type PublicationConnectionsDto,
  type PublicationDestination,
  type PublicationDto,
  type PublicationMediaKind,
  type PublicationStatus,
} from "@/lib/publications";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import {
  describePublishError,
  publishFacebookFeed,
  publishFacebookStory,
  publishInstagram,
  type PublishedPost,
  type PublishMedia,
} from "@/server/publications/meta-publish";

/**
 * Publicaciones en redes. Todo corre IN-PROCESS (Constitución II, sin cola
 * externa): "publicar ahora" lanza el trabajo sin bloquear la respuesta y un
 * barrido periódico saca las programadas cuando les toca.
 */

/** Meta descarga el archivo una vez; un video grande puede tardar, así que la URL dura más que la de voz. */
const MEDIA_URL_TTL_MS = 60 * 60 * 1000;
/** Una publicación que lleva tanto "publicando" se quedó huérfana (reinicio del servidor). */
const STALE_PUBLISHING_MS = 20 * 60 * 1000;

export async function getConnections(organizationId: string): Promise<PublicationConnectionsDto> {
  const [fb, ig] = await Promise.all([
    getMessengerCredentialsByOrg(organizationId),
    getInstagramCredentialsByOrg(organizationId),
  ]);
  return {
    facebook: {
      connected: Boolean(fb),
      name: fb?.pageName ?? null,
      direct: fb?.source === "meta" && Boolean(fb.pageId),
      needsReconnect: fb?.status === "reconnect_required",
    },
    instagram: {
      connected: Boolean(ig),
      name: ig?.username ? `@${ig.username}` : null,
      direct: ig?.source === "meta",
      needsReconnect: ig?.status === "reconnect_required",
    },
  };
}

export class PublicationInputError extends Error {}

export async function createPublication(input: {
  organizationId: string;
  userId: string;
  text: string;
  mediaAssetId: string | null;
  destinations: PublicationDestination[];
  scheduledAt: Date | null;
}): Promise<string> {
  const db = getDb();
  const destinations = [...new Set(input.destinations)];
  if (destinations.length === 0) throw new PublicationInputError("Elige al menos un destino");

  let mediaKind: PublicationMediaKind = "none";
  if (input.mediaAssetId) {
    const rows = await db
      .select()
      .from(schema.mediaAsset)
      .where(scoped(schema.mediaAsset.organizationId, input.organizationId, eq(schema.mediaAsset.id, input.mediaAssetId)))
      .limit(1);
    const asset = rows[0];
    if (!asset || asset.fetchStatus !== "available" || (asset.kind !== "image" && asset.kind !== "video")) {
      throw new PublicationInputError("El archivo no existe o no es una foto/video");
    }
    mediaKind = asset.kind;
  }
  if (mediaKind === "none" && destinations.some(destinationNeedsMedia)) {
    throw new PublicationInputError("Instagram y las historias necesitan una foto o un video");
  }
  if (mediaKind === "none" && !input.text.trim()) {
    throw new PublicationInputError("Escribe un texto o agrega una foto o video");
  }

  const conn = await getConnections(input.organizationId);
  for (const d of destinations) {
    const c = d.startsWith("facebook") ? conn.facebook : conn.instagram;
    const name = d.startsWith("facebook") ? "Facebook" : "Instagram";
    if (!c.connected) throw new PublicationInputError(`${name} no está conectado (Ajustes → Canales)`);
    if (!c.direct) throw new PublicationInputError(`${name} debe estar conectado directo con Meta para publicar`);
    if (c.needsReconnect) throw new PublicationInputError(`Reconecta ${name} para poder publicar`);
  }

  const id = newId("publication");
  const now = new Date();
  await db.insert(schema.publication).values({
    id,
    organizationId: input.organizationId,
    createdByUserId: input.userId,
    text: input.text.trim(),
    mediaAssetId: input.mediaAssetId,
    mediaKind,
    status: input.scheduledAt ? "scheduled" : "publishing",
    scheduledAt: input.scheduledAt,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.publicationTarget).values(
    destinations.map((destination) => ({ id: newId("publicationTarget"), publicationId: id, destination }))
  );

  if (!input.scheduledAt) startRun(id);
  return id;
}

/** Lanza la publicación sin esperar: el resultado se ve por la lista. */
function startRun(publicationId: string): void {
  void runPublication(publicationId).catch((err) => console.error("[publications] corrida falló:", err));
}

async function runPublication(publicationId: string): Promise<void> {
  const db = getDb();
  const pubRows = await db.select().from(schema.publication).where(eq(schema.publication.id, publicationId)).limit(1);
  const pub = pubRows[0];
  if (!pub) return;

  const targets = await db
    .select()
    .from(schema.publicationTarget)
    .where(
      and(
        eq(schema.publicationTarget.publicationId, publicationId),
        inArray(schema.publicationTarget.status, ["pending", "failed"])
      )
    );

  let media: PublishMedia | null = null;
  if (pub.mediaAssetId && pub.mediaKind !== "none") {
    const { token } = signVoiceMediaToken(pub.mediaAssetId, MEDIA_URL_TTL_MS);
    media = {
      kind: pub.mediaKind,
      url: `${getEnv().APP_BASE_URL.replace(/\/$/, "")}/api/public/media/${pub.mediaAssetId}?token=${encodeURIComponent(token)}`,
    };
  }

  // Facebook e Instagram en paralelo; los destinos de una misma red, en serie.
  await Promise.all(
    (["facebook", "instagram"] as const).map(async (platform) => {
      for (const t of targets.filter((x) => x.destination.startsWith(platform))) {
        await db
          .update(schema.publicationTarget)
          .set({ status: "publishing", error: null, attempts: sql`${schema.publicationTarget.attempts} + 1`, updatedAt: new Date() })
          .where(eq(schema.publicationTarget.id, t.id));
        try {
          const post = await publishOne(pub.organizationId, t.destination, pub.text, media);
          await db
            .update(schema.publicationTarget)
            .set({ status: "published", platformPostId: post.id, permalink: post.permalink, publishedAt: new Date(), updatedAt: new Date() })
            .where(eq(schema.publicationTarget.id, t.id));
        } catch (err) {
          console.error(`[publications] ${t.destination} falló:`, err);
          await db
            .update(schema.publicationTarget)
            .set({ status: "failed", error: describePublishError(err).slice(0, 500), updatedAt: new Date() })
            .where(eq(schema.publicationTarget.id, t.id));
        }
      }
    })
  );

  await refreshStatus(publicationId);
}

async function publishOne(
  organizationId: string,
  destination: PublicationDestination,
  text: string,
  media: PublishMedia | null
): Promise<PublishedPost> {
  if (destination === "facebook_feed" || destination === "facebook_story") {
    const creds = await getMessengerCredentialsByOrg(organizationId);
    if (!creds) throw new Error("Facebook no está conectado");
    if (destination === "facebook_feed") return publishFacebookFeed(creds, { text, media });
    if (!media) throw new Error("La historia necesita foto o video");
    return publishFacebookStory(creds, media);
  }
  const creds = await getInstagramCredentialsByOrg(organizationId);
  if (!creds) throw new Error("Instagram no está conectado");
  if (!media) throw new Error("Instagram necesita foto o video");
  return publishInstagram(creds, { kind: destination === "instagram_story" ? "story" : "feed", text, media });
}

async function refreshStatus(publicationId: string): Promise<void> {
  const db = getDb();
  const targets = await db
    .select({ status: schema.publicationTarget.status })
    .from(schema.publicationTarget)
    .where(eq(schema.publicationTarget.publicationId, publicationId));
  const ok = targets.filter((t) => t.status === "published").length;
  const status: PublicationStatus =
    ok === targets.length ? "published" : ok === 0 ? "failed" : "partial";
  await db
    .update(schema.publication)
    .set({ status, publishedAt: ok > 0 ? new Date() : null, updatedAt: new Date() })
    .where(eq(schema.publication.id, publicationId));
}

/** Reintenta los destinos que fallaron. */
export async function retryPublication(organizationId: string, id: string): Promise<boolean> {
  const db = getDb();
  const claimed = await db
    .update(schema.publication)
    .set({ status: "publishing", updatedAt: new Date() })
    .where(
      scoped(schema.publication.organizationId, organizationId, eq(schema.publication.id, id), inArray(schema.publication.status, ["failed", "partial"]))
    )
    .returning({ id: schema.publication.id });
  if (claimed.length === 0) return false;
  startRun(id);
  return true;
}

/** Borra el registro (no lo que ya salió en la red). No se puede mientras publica. */
export async function deletePublication(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.publication)
    .where(
      scoped(schema.publication.organizationId, organizationId, eq(schema.publication.id, id), sql`${schema.publication.status} <> 'publishing'`)
    )
    .returning({ id: schema.publication.id });
  return rows.length > 0;
}

export async function listPublications(organizationId: string, limit = 30): Promise<PublicationDto[]> {
  const db = getDb();
  const pubs = await db
    .select()
    .from(schema.publication)
    .where(scoped(schema.publication.organizationId, organizationId))
    .orderBy(desc(schema.publication.createdAt))
    .limit(limit);
  if (pubs.length === 0) return [];
  const targets = await db
    .select()
    .from(schema.publicationTarget)
    .where(inArray(schema.publicationTarget.publicationId, pubs.map((p) => p.id)));
  return pubs.map((p) => ({
    id: p.id,
    text: p.text,
    mediaAssetId: p.mediaAssetId,
    mediaKind: p.mediaKind,
    status: p.status,
    scheduledAt: p.scheduledAt?.toISOString() ?? null,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    targets: targets
      .filter((t) => t.publicationId === p.id)
      .map((t) => ({ destination: t.destination, status: t.status, permalink: t.permalink, error: t.error })),
  }));
}

/* ---------- Barrido de programadas ---------- */

const SWEEP_INTERVAL_MS = 30 * 1000;
let sweeping = false;

export function startPublicationSweeper(): void {
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runPublicationSweep()
      .catch((err) => console.error("[publications] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runPublicationSweep(): Promise<void> {
  const db = getDb();

  // Huérfanas por un reinicio: sus destinos "publicando" pasan a fallidos para poder reintentar.
  const cutoff = new Date(Date.now() - STALE_PUBLISHING_MS);
  const stale = await db
    .update(schema.publication)
    .set({ status: "failed", updatedAt: new Date() })
    .where(and(eq(schema.publication.status, "publishing"), lt(schema.publication.updatedAt, cutoff)))
    .returning({ id: schema.publication.id });
  if (stale.length > 0) {
    await db
      .update(schema.publicationTarget)
      .set({ status: "failed", error: "Se interrumpió (el servidor se reinició). Reintenta.", updatedAt: new Date() })
      .where(
        and(
          inArray(schema.publicationTarget.publicationId, stale.map((s) => s.id)),
          inArray(schema.publicationTarget.status, ["publishing", "pending"])
        )
      );
  }

  // Programadas que ya les toca: se reclaman de forma atómica para no salir dos veces.
  const due = await db
    .update(schema.publication)
    .set({ status: "publishing", updatedAt: new Date() })
    .where(and(eq(schema.publication.status, "scheduled"), lte(schema.publication.scheduledAt, new Date())))
    .returning({ id: schema.publication.id });
  for (const p of due) startRun(p.id);
}
