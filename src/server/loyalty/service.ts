import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  applyStamps,
  nextReward,
  parseDesign,
  parseRedeemed,
  pendingRewards,
  redeemReward,
  stampDatesFromEvents,
  type CardState,
  type LoyaltyDesign,
} from "@/lib/loyalty";

export type ProgramDto = { id: string; name: string; active: boolean; design: LoyaltyDesign; cards: number };

export type CardDto = {
  id: string;
  programId: string;
  programName: string;
  contactId: string;
  contactName: string;
  contactPhone: string | null;
  token: string;
  stamps: number;
  redeemed: number[];
  cycles: number;
  slots: number;
  pending: { slot: number; label: string }[];
  next: { slot: number; label: string; missing: number } | null;
  lastStampAt: string | null;
  /** Fecha (ISO) de cada sello del ciclo actual, en orden; null = anterior al historial. */
  stampDates: (string | null)[];
};

export async function listPrograms(organizationId: string): Promise<ProgramDto[]> {
  const db = getDb();
  const rows = await db
    .select({
      p: schema.loyaltyProgram,
      // Id CALIFICADO a mano: en una consulta de una sola tabla drizzle pinta `${col}` como `"id"` a secas y, dentro de la
      // subconsulta, eso se resuelve a `c.id` (la tarjeta), no al programa: el conteo salía siempre en 0.
      cards: sql<number>`(select count(*)::int from loyalty_card c where c.program_id = "loyalty_program"."id")`,
    })
    .from(schema.loyaltyProgram)
    .where(scoped(schema.loyaltyProgram.organizationId, organizationId))
    .orderBy(desc(schema.loyaltyProgram.createdAt));
  return rows.map((r) => ({
    id: r.p.id,
    name: r.p.name,
    active: r.p.active,
    design: parseDesign(r.p.design),
    cards: r.cards,
  }));
}

export async function createProgram(organizationId: string, input: { name: string; design: LoyaltyDesign }): Promise<ProgramDto> {
  const db = getDb();
  const [row] = await db
    .insert(schema.loyaltyProgram)
    .values({ id: newId("loyaltyProgram"), organizationId, name: input.name, design: input.design })
    .returning();
  return { id: row!.id, name: row!.name, active: row!.active, design: parseDesign(row!.design), cards: 0 };
}

export async function updateProgram(
  organizationId: string,
  id: string,
  patch: { name?: string; active?: boolean; design?: LoyaltyDesign }
): Promise<boolean> {
  const db = getDb();
  const set: Partial<typeof schema.loyaltyProgram.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.design !== undefined) set.design = patch.design;
  const res = await db
    .update(schema.loyaltyProgram)
    .set(set)
    .where(scoped(schema.loyaltyProgram.organizationId, organizationId, eq(schema.loyaltyProgram.id, id)))
    .returning({ id: schema.loyaltyProgram.id });
  return res.length > 0;
}

export async function deleteProgram(organizationId: string, id: string): Promise<boolean> {
  const db = getDb();
  const res = await db
    .delete(schema.loyaltyProgram)
    .where(scoped(schema.loyaltyProgram.organizationId, organizationId, eq(schema.loyaltyProgram.id, id)))
    .returning({ id: schema.loyaltyProgram.id });
  return res.length > 0;
}

type CardRow = {
  card: typeof schema.loyaltyCard.$inferSelect;
  programName: string;
  design: unknown;
  contactName: string;
  contactPhone: string | null;
};

/** Fechas de los sellos de varias tarjetas con UNA consulta al historial. */
async function stampDatesOf(organizationId: string, rows: CardRow[]): Promise<Map<string, (string | null)[]>> {
  const out = new Map<string, (string | null)[]>();
  if (rows.length === 0) return out;
  const events = await getDb()
    .select({
      cardId: schema.loyaltyEvent.cardId,
      kind: schema.loyaltyEvent.kind,
      amount: schema.loyaltyEvent.amount,
      slot: schema.loyaltyEvent.slot,
      at: schema.loyaltyEvent.createdAt,
    })
    .from(schema.loyaltyEvent)
    .where(
      scoped(
        schema.loyaltyEvent.organizationId,
        organizationId,
        inArray(
          schema.loyaltyEvent.cardId,
          rows.map((r) => r.card.id)
        )
      )
    )
    .orderBy(asc(schema.loyaltyEvent.createdAt));
  const byCard = new Map<string, typeof events>();
  for (const e of events) byCard.set(e.cardId, [...(byCard.get(e.cardId) ?? []), e]);
  for (const r of rows) {
    out.set(r.card.id, stampDatesFromEvents(byCard.get(r.card.id) ?? [], parseDesign(r.design), r.card.stamps));
  }
  return out;
}

async function toCardDtoWithDates(organizationId: string, r: CardRow): Promise<CardDto> {
  const dates = await stampDatesOf(organizationId, [r]);
  return toCardDto(r, dates.get(r.card.id) ?? []);
}

function toCardDto(r: CardRow, stampDates: (string | null)[] = []): CardDto {
  const design = parseDesign(r.design);
  const state: CardState = { stamps: r.card.stamps, redeemed: parseRedeemed(r.card.redeemed), cycles: r.card.cycles };
  const nxt = nextReward(design, state);
  return {
    id: r.card.id,
    programId: r.card.programId,
    programName: r.programName,
    contactId: r.card.contactId,
    contactName: r.contactName,
    contactPhone: r.contactPhone,
    token: r.card.token,
    stamps: state.stamps,
    redeemed: state.redeemed,
    cycles: state.cycles,
    slots: design.slots,
    pending: pendingRewards(design, state),
    next: nxt ? { slot: nxt.reward.slot, label: nxt.reward.label, missing: nxt.missing } : null,
    lastStampAt: r.card.lastStampAt?.toISOString() ?? null,
    stampDates,
  };
}

const cardSelect = {
  card: schema.loyaltyCard,
  programName: schema.loyaltyProgram.name,
  design: schema.loyaltyProgram.design,
  contactName: schema.contact.name,
  contactPhone: schema.contact.phone,
};

export async function listCards(
  organizationId: string,
  opts: { programId?: string; q?: string; limit?: number } = {}
): Promise<CardDto[]> {
  const db = getDb();
  const q = opts.q?.trim();
  const rows = await db
    .select(cardSelect)
    .from(schema.loyaltyCard)
    .innerJoin(schema.loyaltyProgram, eq(schema.loyaltyProgram.id, schema.loyaltyCard.programId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.loyaltyCard.contactId))
    .where(
      scoped(
        schema.loyaltyCard.organizationId,
        organizationId,
        opts.programId ? eq(schema.loyaltyCard.programId, opts.programId) : undefined,
        q ? or(ilike(schema.contact.name, `%${q}%`), ilike(schema.contact.phone, `%${q}%`)) : undefined
      )
    )
    .orderBy(desc(sql`coalesce(${schema.loyaltyCard.lastStampAt}, ${schema.loyaltyCard.createdAt})`))
    .limit(Math.min(opts.limit ?? 100, 300));
  const dates = await stampDatesOf(organizationId, rows);
  return rows.map((r) => toCardDto(r, dates.get(r.card.id) ?? []));
}

async function loadCard(organizationId: string, cardId: string) {
  const db = getDb();
  const rows = await db
    .select(cardSelect)
    .from(schema.loyaltyCard)
    .innerJoin(schema.loyaltyProgram, eq(schema.loyaltyProgram.id, schema.loyaltyCard.programId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.loyaltyCard.contactId))
    .where(scoped(schema.loyaltyCard.organizationId, organizationId, eq(schema.loyaltyCard.id, cardId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Crea la tarjeta del contacto en el programa (o devuelve la que ya tenía). */
export async function issueCard(
  organizationId: string,
  input: { programId: string; contactId: string }
): Promise<CardDto | "program_not_found" | "contact_not_found"> {
  const db = getDb();
  const [program] = await db
    .select({ id: schema.loyaltyProgram.id })
    .from(schema.loyaltyProgram)
    .where(scoped(schema.loyaltyProgram.organizationId, organizationId, eq(schema.loyaltyProgram.id, input.programId)))
    .limit(1);
  if (!program) return "program_not_found";
  const [ct] = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.contactId)))
    .limit(1);
  if (!ct) return "contact_not_found";

  await db
    .insert(schema.loyaltyCard)
    .values({
      id: newId("loyaltyCard"),
      organizationId,
      programId: input.programId,
      contactId: input.contactId,
      token: randomBytes(18).toString("base64url"),
    })
    .onConflictDoNothing({ target: [schema.loyaltyCard.programId, schema.loyaltyCard.contactId] });
  const [row] = await db
    .select({ id: schema.loyaltyCard.id })
    .from(schema.loyaltyCard)
    .where(
      scoped(
        schema.loyaltyCard.organizationId,
        organizationId,
        and(eq(schema.loyaltyCard.programId, input.programId), eq(schema.loyaltyCard.contactId, input.contactId))
      )
    )
    .limit(1);
  const full = await loadCard(organizationId, row!.id);
  return toCardDtoWithDates(organizationId, full!);
}

/** Pone o quita sellos (`count` negativo quita). Una tarjeta ya llena no sigue sumando. */
export async function stampCard(
  organizationId: string,
  cardId: string,
  input: { count: number; note?: string; actorUserId: string; /** Día en que se puso (por omisión, ahora). */ at?: Date }
): Promise<CardDto | "not_found" | "program_inactive"> {
  const db = getDb();
  const row = await loadCard(organizationId, cardId);
  if (!row) return "not_found";
  const [prog] = await db
    .select({ active: schema.loyaltyProgram.active })
    .from(schema.loyaltyProgram)
    .where(eq(schema.loyaltyProgram.id, row.card.programId))
    .limit(1);
  if (input.count > 0 && !prog?.active) return "program_inactive";
  const design = parseDesign(row.design);
  const before: CardState = { stamps: row.card.stamps, redeemed: parseRedeemed(row.card.redeemed), cycles: row.card.cycles };
  const after = applyStamps(design, before, input.count);
  const delta = after.stamps - before.stamps;
  if (delta !== 0) {
    // Condición sobre el valor leído: dos cajeros a la vez no se pisan (el segundo reintenta con lo nuevo).
    const res = await db
      .update(schema.loyaltyCard)
      .set({
        stamps: after.stamps,
        ...(delta > 0
          ? {
              lastStampAt:
                input.at && row.card.lastStampAt && row.card.lastStampAt > input.at ? row.card.lastStampAt : (input.at ?? new Date()),
            }
          : {}),
      })
      .where(and(eq(schema.loyaltyCard.id, cardId), eq(schema.loyaltyCard.stamps, before.stamps)))
      .returning({ id: schema.loyaltyCard.id });
    if (res.length === 0) return stampCard(organizationId, cardId, input);
    await db.insert(schema.loyaltyEvent).values({
      id: newId("loyaltyEvent"),
      organizationId,
      cardId,
      kind: delta > 0 ? "stamp" : "unstamp",
      amount: Math.abs(delta),
      note: input.note?.trim() || null,
      actorUserId: input.actorUserId,
      ...(input.at ? { createdAt: input.at } : {}),
    });
  }
  return toCardDtoWithDates(organizationId, (await loadCard(organizationId, cardId))!);
}

export async function redeemCard(
  organizationId: string,
  cardId: string,
  input: { slot: number; actorUserId: string }
): Promise<CardDto | "not_found" | "not_reached" | "already_redeemed" | "no_such_reward"> {
  const db = getDb();
  const row = await loadCard(organizationId, cardId);
  if (!row) return "not_found";
  const design = parseDesign(row.design);
  const before: CardState = { stamps: row.card.stamps, redeemed: parseRedeemed(row.card.redeemed), cycles: row.card.cycles };
  const r = redeemReward(design, before, input.slot);
  if (!r.ok) return r.reason;
  const res = await db
    .update(schema.loyaltyCard)
    .set({ stamps: r.card.stamps, redeemed: r.card.redeemed, cycles: r.card.cycles })
    .where(
      and(
        eq(schema.loyaltyCard.id, cardId),
        eq(schema.loyaltyCard.stamps, before.stamps),
        sql`${schema.loyaltyCard.redeemed} = ${JSON.stringify(before.redeemed)}::jsonb`
      )
    )
    .returning({ id: schema.loyaltyCard.id });
  // Alguien más la cambió justo ahora: se vuelve a evaluar con lo nuevo (si ya estaba entregado, lo dirá).
  if (res.length === 0) return redeemCard(organizationId, cardId, input);
  await db.insert(schema.loyaltyEvent).values({
    id: newId("loyaltyEvent"),
    organizationId,
    cardId,
    kind: "redeem",
    amount: 0,
    slot: input.slot,
    note: r.reward.label,
    actorUserId: input.actorUserId,
  });
  return toCardDtoWithDates(organizationId, (await loadCard(organizationId, cardId))!);
}

/** Lo que ve el cliente en su link público: SOLO su tarjeta, sin teléfono ni datos internos. */
export type PublicCard = {
  orgName: string;
  holder: string;
  programName: string;
  design: LoyaltyDesign;
  stamps: number;
  redeemed: number[];
  cycles: number;
  /** Fecha (ISO) de cada sello del ciclo actual (null = anterior al historial). */
  stampDates: (string | null)[];
};

export async function getPublicCard(token: string): Promise<PublicCard | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const db = getDb();
  const rows = await db
    .select({
      card: schema.loyaltyCard,
      design: schema.loyaltyProgram.design,
      programName: schema.loyaltyProgram.name,
      contactName: schema.contact.name,
      orgName: schema.organization.name,
    })
    .from(schema.loyaltyCard)
    .innerJoin(schema.loyaltyProgram, eq(schema.loyaltyProgram.id, schema.loyaltyCard.programId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.loyaltyCard.contactId))
    .innerJoin(schema.organization, eq(schema.organization.id, schema.loyaltyCard.organizationId))
    .where(eq(schema.loyaltyCard.token, token))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const events = await db
    .select({
      kind: schema.loyaltyEvent.kind,
      amount: schema.loyaltyEvent.amount,
      slot: schema.loyaltyEvent.slot,
      at: schema.loyaltyEvent.createdAt,
    })
    .from(schema.loyaltyEvent)
    .where(eq(schema.loyaltyEvent.cardId, r.card.id))
    .orderBy(asc(schema.loyaltyEvent.createdAt));
  const design = parseDesign(r.design);
  return {
    orgName: r.orgName,
    holder: r.contactName.trim().split(/\s+/)[0] ?? "",
    programName: r.programName,
    design: parseDesign(r.design),
    stamps: r.card.stamps,
    redeemed: parseRedeemed(r.card.redeemed),
    cycles: r.card.cycles,
    stampDates: stampDatesFromEvents(events, design, r.card.stamps),
  };
}
