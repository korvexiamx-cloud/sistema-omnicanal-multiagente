import { getMemberPhotosFor } from "@/server/team/photos";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  ONLINE_WINDOW_MS,
  extractMentions,
  normalizeChatBody,
  type ChatAttachment,
  type ChatMember,
  type ChatRef,
  type TeamChatMessage,
  type TeamChatRoom,
} from "@/lib/team-chat";
import type { Access } from "@/lib/permissions";
import { publish } from "@/server/events/bus";
import { resolveCards } from "@/server/team-chat/refs";
import { saveAttachments, type processAttachments } from "@/server/team-chat/files";

/**
 * Chat interno por equipo. La regla de oro: el acceso a un chat es SOLO para
 * los miembros de ese equipo (`team_member`), verificado en cada llamada —
 * ni siquiera un administrador lee un equipo al que no pertenece.
 */

/** ¿Esta persona es miembro de este equipo (de esta organización)? */
export async function isTeamMember(
  organizationId: string,
  userId: string,
  teamId: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ teamId: schema.teamMember.teamId })
    .from(schema.teamMember)
    .innerJoin(schema.team, eq(schema.team.id, schema.teamMember.teamId))
    .where(
      and(
        eq(schema.teamMember.userId, userId),
        eq(schema.teamMember.teamId, teamId),
        eq(schema.team.organizationId, organizationId)
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** Los equipos de la persona, cada uno con su último mensaje y los no leídos. */
export async function listRooms(
  organizationId: string,
  userId: string
): Promise<{ rooms: TeamChatRoom[]; unread: number; mentions: number }> {
  const db = getDb();
  const teams = await db
    .select({ id: schema.team.id, name: schema.team.name, kind: schema.team.kind, photoUrl: schema.team.photoUrl })
    .from(schema.teamMember)
    .innerJoin(schema.team, eq(schema.team.id, schema.teamMember.teamId))
    .where(
      and(
        eq(schema.teamMember.userId, userId),
        eq(schema.team.organizationId, organizationId)
      )
    )
    .orderBy(schema.team.name);
  if (teams.length === 0) return { rooms: [], unread: 0, mentions: 0 };
  const ids = teams.map((t) => t.id);

  const [counts, lasts, unreadRows, mentionRows] = await Promise.all([
    db
      .select({ teamId: schema.teamMember.teamId, n: sql<number>`count(*)::int` })
      .from(schema.teamMember)
      .where(inArray(schema.teamMember.teamId, ids))
      .groupBy(schema.teamMember.teamId),
    // Último mensaje de cada equipo.
    db
      .selectDistinctOn([schema.teamMessage.teamId], {
        teamId: schema.teamMessage.teamId,
        body: schema.teamMessage.body,
        createdAt: schema.teamMessage.createdAt,
        authorName: schema.user.name,
      })
      .from(schema.teamMessage)
      .leftJoin(schema.user, eq(schema.user.id, schema.teamMessage.authorUserId))
      .where(inArray(schema.teamMessage.teamId, ids))
      .orderBy(schema.teamMessage.teamId, desc(schema.teamMessage.createdAt)),
    // No leídos: mensajes ajenos posteriores a lo último que leyó (o todos, si nunca abrió el chat).
    db
      .select({ teamId: schema.teamMessage.teamId, n: sql<number>`count(*)::int` })
      .from(schema.teamMessage)
      .leftJoin(
        schema.teamChatRead,
        and(
          eq(schema.teamChatRead.teamId, schema.teamMessage.teamId),
          eq(schema.teamChatRead.userId, userId)
        )
      )
      .where(
        and(
          inArray(schema.teamMessage.teamId, ids),
          sql`${schema.teamMessage.authorUserId} is distinct from ${userId}`,
          sql`(${schema.teamChatRead.lastReadAt} is null or ${schema.teamMessage.createdAt} > ${schema.teamChatRead.lastReadAt})`
        )
      )
      .groupBy(schema.teamMessage.teamId),
    // Lo mismo, pero solo los mensajes que te nombran con @.
    db
      .select({ teamId: schema.teamMessage.teamId, n: sql<number>`count(*)::int` })
      .from(schema.teamMessage)
      .leftJoin(
        schema.teamChatRead,
        and(
          eq(schema.teamChatRead.teamId, schema.teamMessage.teamId),
          eq(schema.teamChatRead.userId, userId)
        )
      )
      .where(
        and(
          inArray(schema.teamMessage.teamId, ids),
          sql`${schema.teamMessage.authorUserId} is distinct from ${userId}`,
          sql`(${schema.teamChatRead.lastReadAt} is null or ${schema.teamMessage.createdAt} > ${schema.teamChatRead.lastReadAt})`,
          sql`${schema.teamMessage.mentionedUserIds} @> ${JSON.stringify([userId])}::jsonb`
        )
      )
      .groupBy(schema.teamMessage.teamId),
  ]);

  const memberCount = new Map(counts.map((c) => [c.teamId, c.n]));
  const last = new Map(lasts.map((l) => [l.teamId, l]));
  const unreadBy = new Map(unreadRows.map((u) => [u.teamId, u.n]));
  const mentionBy = new Map(mentionRows.map((u) => [u.teamId, u.n]));

  // Mensajes privados: la «sala» se muestra con el nombre, foto y estado de la otra persona.
  const directIds = teams.filter((t) => t.kind === "direct").map((t) => t.id);
  const others = new Map<string, ChatMember>();
  if (directIds.length > 0) {
    const links = await db
      .select({ teamId: schema.teamMember.teamId, userId: schema.teamMember.userId })
      .from(schema.teamMember)
      .where(and(inArray(schema.teamMember.teamId, directIds), sql`${schema.teamMember.userId} <> ${userId}`));
    const people = await listOrgPeople(organizationId, userId, links.map((l) => l.userId));
    for (const l of links) {
      const person = people.find((p) => p.userId === l.userId);
      if (person) others.set(l.teamId, person);
    }
  }

  const rooms: TeamChatRoom[] = teams.flatMap((t): TeamChatRoom[] => {
    const l = last.get(t.id);
    const other = others.get(t.id);
    // Un mensaje privado cuya otra persona ya no está en la organización no se muestra.
    if (t.kind === "direct" && !other) return [];
    return [{
      teamId: t.id,
      name: other?.name ?? t.name,
      photoUrl: other ? null : t.photoUrl,
      ...(other ? { direct: other } : {}),
      memberCount: memberCount.get(t.id) ?? 0,
      unread: unreadBy.get(t.id) ?? 0,
      mentions: mentionBy.get(t.id) ?? 0,
      last: l
        ? { body: l.body, authorName: l.authorName ?? null, createdAt: l.createdAt.toISOString() }
        : null,
    }];
  });
  // Los equipos con actividad reciente primero; sin mensajes, por nombre.
  rooms.sort((a, b) => (b.last?.createdAt ?? "").localeCompare(a.last?.createdAt ?? "") || a.name.localeCompare(b.name, "es"));
  return {
    rooms,
    unread: rooms.reduce((s, r) => s + r.unread, 0),
    mentions: rooms.reduce((s, r) => s + r.mentions, 0),
  };
}

/** Mensajes del equipo, del más viejo al más nuevo; `before` pagina hacia atrás. */
export async function listMessages(
  organizationId: string,
  teamId: string,
  opts: { before?: Date; limit?: number } = {},
  access?: Access
): Promise<TeamChatMessage[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const rows = await getDb()
    .select({
      id: schema.teamMessage.id,
      teamId: schema.teamMessage.teamId,
      authorUserId: schema.teamMessage.authorUserId,
      authorName: schema.user.name,
      body: schema.teamMessage.body,
      mentionedUserIds: schema.teamMessage.mentionedUserIds,
      refs: schema.teamMessage.refs,
      attachments: schema.teamMessage.attachments,
      createdAt: schema.teamMessage.createdAt,
    })
    .from(schema.teamMessage)
    .leftJoin(schema.user, eq(schema.user.id, schema.teamMessage.authorUserId))
    .where(
      scoped(
        schema.teamMessage.organizationId,
        organizationId,
        eq(schema.teamMessage.teamId, teamId),
        opts.before ? lt(schema.teamMessage.createdAt, opts.before) : undefined
      )
    )
    .orderBy(desc(schema.teamMessage.createdAt))
    .limit(limit);
  // Solo las fotos de quienes escribieron estos mensajes (no la de todo el equipo).
  const photos = await getMemberPhotosFor(
    organizationId,
    [...new Set(rows.map((r) => r.authorUserId).filter((x): x is string => Boolean(x)))]
  );
  // Las referencias se resuelven por QUIEN mira: un rol sin acceso a Facturas no ve el contenido de una factura.
  const allRefs = rows.flatMap((r) => (r.refs ?? []) as ChatRef[]);
  const cards = access ? await resolveCards(organizationId, access, allRefs) : [];
  const cardKey = (c: { type: string; id: string }) => `${c.type}:${c.id}`;
  const cardMap = new Map(cards.map((c) => [cardKey(c), c]));
  return rows.reverse().map((r) => {
    const { refs, attachments, ...rest } = r;
    return {
      ...rest,
      authorName: r.authorName ?? null,
      authorPhotoUrl: (r.authorUserId && photos.get(r.authorUserId)) || null,
      refs: ((refs ?? []) as ChatRef[]).map((x) => cardMap.get(cardKey(x))).filter((c): c is NonNullable<typeof c> => Boolean(c)),
      attachments: attachmentDtos(r.teamId, r.id, attachments ?? []),
      createdAt: r.createdAt.toISOString(),
    };
  });
}

type StoredAttachment = { id: string; name: string; mime: string; size: number; kind: "image" | "video" | "file" };

function attachmentDtos(teamId: string, messageId: string, stored: StoredAttachment[]): ChatAttachment[] {
  return stored.map((a) => ({ ...a, url: `/api/team-chat/${teamId}/messages/${messageId}/files/${a.id}` }));
}

/** Guarda un mensaje y avisa en vivo (solo ids) a quien tenga la app abierta. */
export async function postMessage(input: {
  organizationId: string;
  userId: string;
  teamId: string;
  body: string;
  /** Referencias ya validadas (existen y quien escribe puede verlas). */
  refs?: ChatRef[];
  /** Archivos ya validados y reducidos (`processAttachments`). */
  files?: Awaited<ReturnType<typeof processAttachments>>;
  access?: Access;
}): Promise<TeamChatMessage | null> {
  const body = normalizeChatBody(input.body) ?? "";
  const refs = input.refs ?? [];
  const files = input.files ?? [];
  // Un mensaje puede ser solo una referencia o solo archivos; vacío del todo no.
  if (!body && refs.length === 0 && files.length === 0) return null;
  const db = getDb();
  // A quién se nombra con @ (entre los miembros de ESTE equipo).
  const members = await db
    .select({ userId: schema.user.id, name: schema.user.name })
    .from(schema.teamMember)
    .innerJoin(schema.user, eq(schema.user.id, schema.teamMember.userId))
    .where(eq(schema.teamMember.teamId, input.teamId));
  const mentionedUserIds = extractMentions(body, members, input.userId);
  const [row] = await db
    .insert(schema.teamMessage)
    .values({
      id: newId("teamMessage"),
      mentionedUserIds,
      organizationId: input.organizationId,
      teamId: input.teamId,
      authorUserId: input.userId,
      body,
      refs,
      attachments: files.map((f) => f.attachment),
    })
    .returning();
  await saveAttachments(input.organizationId, row!.id, files);
  const [author] = await db
    .select({ name: schema.user.name })
    .from(schema.user)
    .where(eq(schema.user.id, input.userId));
  // Quien escribe ya leyó hasta aquí.
  await markRead(input.teamId, input.userId);
  publish(input.organizationId, {
    type: "team.message",
    data: { teamId: input.teamId, messageId: row!.id },
  });
  return {
    id: row!.id,
    teamId: row!.teamId,
    authorUserId: row!.authorUserId,
    authorName: author?.name ?? null,
    body: row!.body,
    mentionedUserIds: row!.mentionedUserIds,
    refs: input.access ? await resolveCards(input.organizationId, input.access, refs) : [],
    attachments: attachmentDtos(row!.teamId, row!.id, files.map((f) => f.attachment)),
    createdAt: row!.createdAt.toISOString(),
  };
}

/**
 * Los miembros de un equipo, para el menú de @ y el panel «Usuarios del
 * sistema»: foto, nombre de su rol y si están en línea (la app avisó que sigue
 * abierta hace menos de 2 minutos).
 */
export async function listTeamMembers(teamId: string, organizationId?: string): Promise<ChatMember[]> {
  const db = getDb();
  const rows = await db
    .select({
      userId: schema.user.id,
      name: schema.user.name,
      role: schema.member.role,
      roleId: schema.member.roleId,
      lastSeenAt: schema.member.lastSeenAt,
      orgId: schema.member.organizationId,
    })
    .from(schema.teamMember)
    .innerJoin(schema.user, eq(schema.user.id, schema.teamMember.userId))
    .leftJoin(schema.member, eq(schema.member.userId, schema.user.id))
    .where(eq(schema.teamMember.teamId, teamId))
    .orderBy(schema.user.name);
  const org = organizationId ?? rows.find((r) => r.orgId)?.orgId;
  // Una persona de varias organizaciones aparece una vez (la de este equipo).
  const seen = new Set<string>();
  const unique = rows.filter((r) => (org ? r.orgId === org : true) && !seen.has(r.userId) && seen.add(r.userId));
  return org ? decorate(org, unique) : unique.map((r) => ({ userId: r.userId, name: r.name }));
}

/** Nombre del rol, foto y «en línea» de personas de una organización (compartido por equipos y mensajes privados). */
async function decorate(
  org: string,
  rows: { userId: string; name: string; role: string | null; roleId: string | null; lastSeenAt: Date | null }[]
): Promise<ChatMember[]> {
  const db = getDb();
  const photos = await getMemberPhotosFor(org, rows.map((r) => r.userId));
  const roleRows = await db
    .select({ id: schema.roleDefinition.id, key: schema.roleDefinition.key, name: schema.roleDefinition.name })
    .from(schema.roleDefinition)
    .where(eq(schema.roleDefinition.organizationId, org));
  const roleName = (r: { role: string | null; roleId: string | null }) =>
    (r.roleId ? roleRows.find((x) => x.id === r.roleId)?.name : null) ??
    roleRows.find((x) => x.key === (r.role === "owner" || r.role === "admin" ? r.role : "member"))?.name ??
    (r.role === "owner" ? "Propietario" : r.role === "admin" ? "Administrador" : "Agente");
  const now = Date.now();
  return rows.map((r) => ({
    userId: r.userId,
    name: r.name,
    photoUrl: photos.get(r.userId) ?? null,
    roleName: roleName(r),
    online: Boolean(r.lastSeenAt && now - r.lastSeenAt.getTime() < ONLINE_WINDOW_MS),
  }));
}

/** Toda la gente de la organización (menos quien pregunta; `only` acota a ciertos ids): a quién se le puede escribir en privado. */
export async function listOrgPeople(organizationId: string, selfUserId: string, only?: string[]): Promise<ChatMember[]> {
  if (only && only.length === 0) return [];
  const rows = await getDb()
    .select({
      userId: schema.user.id,
      name: schema.user.name,
      role: schema.member.role,
      roleId: schema.member.roleId,
      lastSeenAt: schema.member.lastSeenAt,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        sql`${schema.member.userId} <> ${selfUserId}`,
        only ? inArray(schema.member.userId, only) : undefined
      )
    )
    .orderBy(schema.user.name);
  return decorate(organizationId, rows);
}

/**
 * La sala de mensajes privados entre dos personas de la organización; se crea
 * la primera vez. `null` si la otra persona no pertenece a la organización (o
 * es uno mismo). El nombre `dm:<idA>:<idB>` (ids ordenados) es único por
 * organización, así que dos clics a la vez no duplican la sala.
 */
export async function getOrCreateDirectRoom(
  organizationId: string,
  userId: string,
  otherUserId: string
): Promise<string | null> {
  if (userId === otherUserId) return null;
  const db = getDb();
  const [other] = await db
    .select({ userId: schema.member.userId })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, otherUserId)))
    .limit(1);
  if (!other) return null;
  const name = `dm:${[userId, otherUserId].sort().join(":")}`;
  await db
    .insert(schema.team)
    .values({ id: newId("team"), organizationId, name, kind: "direct" })
    .onConflictDoNothing();
  const [room] = await db
    .select({ id: schema.team.id })
    .from(schema.team)
    .where(and(eq(schema.team.organizationId, organizationId), eq(schema.team.name, name), eq(schema.team.kind, "direct")))
    .limit(1);
  if (!room) return null;
  await db
    .insert(schema.teamMember)
    .values([
      { teamId: room.id, userId },
      { teamId: room.id, userId: otherUserId },
    ])
    .onConflictDoNothing();
  return room.id;
}

/** Latido de presencia: la persona tiene la app abierta ahora. */
export async function touchPresence(organizationId: string, userId: string): Promise<void> {
  await getDb()
    .update(schema.member)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)));
}

/** Marca el chat como leído hasta ahora. */
export async function markRead(teamId: string, userId: string): Promise<void> {
  await getDb()
    .insert(schema.teamChatRead)
    .values({ id: newId("teamChatRead"), teamId, userId, lastReadAt: new Date() })
    .onConflictDoUpdate({
      target: [schema.teamChatRead.teamId, schema.teamChatRead.userId],
      set: { lastReadAt: new Date() },
    });
}
