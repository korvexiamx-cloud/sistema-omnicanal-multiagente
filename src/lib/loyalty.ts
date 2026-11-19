/**
 * Tarjetas de cliente frecuente (lealtad). Parte PURA: sin base de datos ni red.
 *
 * Un programa define el diseño y las reglas (casillas, premios en ciertas casillas, colores);
 * cada contacto tiene su tarjeta con los sellos que lleva. Al canjear el premio de la última
 * casilla la tarjeta empieza otro ciclo.
 */
import { z } from "zod";

export const MIN_SLOTS = 2;
export const MAX_SLOTS = 20;
export const MAX_REWARDS = 12;

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido (usa #rrggbb)");

const rewardSchema = z.object({
  slot: z.number().int().min(1).max(MAX_SLOTS),
  label: z.string().trim().min(1).max(40),
});

export const designSchema = z.object({
  title: z.string().trim().min(1).max(60),
  subtitle: z.string().trim().max(120),
  rule: z.string().trim().max(120),
  terms: z.string().trim().max(300),
  slots: z.number().int().min(MIN_SLOTS).max(MAX_SLOTS),
  rewards: z.array(rewardSchema).max(MAX_REWARDS),
  /** Lo que se dibuja en una casilla sellada (un emoji o símbolo corto). */
  stampIcon: z.string().trim().min(1).max(4),
  bg: hex,
  fg: hex,
  accent: hex,
});

export type LoyaltyDesign = z.infer<typeof designSchema>;
export type LoyaltyReward = z.infer<typeof rewardSchema>;

export const DEFAULT_DESIGN: LoyaltyDesign = {
  title: "Tarjeta de cliente frecuente",
  subtitle: "Gracias por tu preferencia",
  rule: "Un sello por cada compra",
  terms: "",
  slots: 8,
  rewards: [
    { slot: 4, label: "10% de descuento" },
    { slot: 8, label: "Premio gratis" },
  ],
  stampIcon: "★",
  bg: "#1f1f24",
  fg: "#ffffff",
  accent: "#e8a0a8",
};

/**
 * Deja el diseño en un estado válido: premios dentro de las casillas, uno por casilla,
 * ordenados y SIEMPRE con premio en la última casilla (así el ciclo cierra al canjearlo).
 */
export function normalizeDesign(input: LoyaltyDesign): LoyaltyDesign {
  const bySlot = new Map<number, string>();
  for (const r of input.rewards) {
    if (r.slot >= 1 && r.slot <= input.slots && !bySlot.has(r.slot)) bySlot.set(r.slot, r.label);
  }
  if (!bySlot.has(input.slots)) bySlot.set(input.slots, "Premio final");
  const rewards = [...bySlot.entries()].sort((a, b) => a[0] - b[0]).map(([slot, label]) => ({ slot, label }));
  return { ...input, rewards };
}

export type CardState = {
  /** Sellos del ciclo actual. */
  stamps: number;
  /** Fecha (ISO) de cada sello del ciclo, en orden; null = no se sabe (sellos anteriores al historial). */
  stampDates?: (string | null)[];
  /** Casillas con premio que ya se entregaron en este ciclo. */
  redeemed: number[];
  /** Ciclos completos (tarjetas llenas y canjeadas). */
  cycles: number;
};

export const EMPTY_CARD: CardState = { stamps: 0, redeemed: [], cycles: 0 };

/** Premios alcanzados que todavía no se entregan, de la casilla menor a la mayor. */
export function pendingRewards(design: LoyaltyDesign, card: CardState): LoyaltyReward[] {
  return design.rewards.filter((r) => r.slot <= card.stamps && !card.redeemed.includes(r.slot));
}

/** El siguiente premio por alcanzar y cuántos sellos faltan (null si ya los alcanzó todos). */
export function nextReward(design: LoyaltyDesign, card: CardState): { reward: LoyaltyReward; missing: number } | null {
  const r = design.rewards.find((x) => x.slot > card.stamps && !card.redeemed.includes(x.slot));
  return r ? { reward: r, missing: r.slot - card.stamps } : null;
}

/** Suma (o quita, con un número negativo) sellos sin pasar de las casillas ni bajar de cero. */
export function applyStamps(design: LoyaltyDesign, card: CardState, count: number): CardState {
  const stamps = Math.max(0, Math.min(design.slots, card.stamps + count));
  return { ...card, stamps };
}

export type RedeemResult =
  | { ok: true; card: CardState; reward: LoyaltyReward; cycleCompleted: boolean }
  | { ok: false; reason: "not_reached" | "already_redeemed" | "no_such_reward" };

/** Entrega el premio de una casilla. Si era el último pendiente de una tarjeta llena, empieza otro ciclo. */
export function redeemReward(design: LoyaltyDesign, card: CardState, slot: number): RedeemResult {
  const reward = design.rewards.find((r) => r.slot === slot);
  if (!reward) return { ok: false, reason: "no_such_reward" };
  if (card.redeemed.includes(slot)) return { ok: false, reason: "already_redeemed" };
  if (card.stamps < slot) return { ok: false, reason: "not_reached" };
  const redeemed = [...card.redeemed, slot].sort((a, b) => a - b);
  const next: CardState = { ...card, redeemed };
  const complete = card.stamps >= design.slots && pendingRewards(design, next).length === 0;
  if (complete) return { ok: true, reward, cycleCompleted: true, card: { stamps: 0, redeemed: [], cycles: card.cycles + 1 } };
  return { ok: true, reward, cycleCompleted: false, card: next };
}

/** Qué se dibuja en cada casilla: sellada, con premio entregado o vacía. */
export type SlotView = { n: number; stamped: boolean; reward: string | null; redeemed: boolean; date: string | null };

export function slotViews(design: LoyaltyDesign, card: CardState): SlotView[] {
  return Array.from({ length: design.slots }, (_, i) => {
    const n = i + 1;
    const r = design.rewards.find((x) => x.slot === n);
    return {
      n,
      stamped: n <= card.stamps,
      reward: r?.label ?? null,
      redeemed: card.redeemed.includes(n),
      date: n <= card.stamps ? (card.stampDates?.[i] ?? null) : null,
    };
  });
}

/** Un movimiento del historial de la tarjeta (lo que hace falta para saber en qué fecha se puso cada sello). */
export type StampEventLite = { kind: "stamp" | "unstamp" | "redeem"; amount: number; slot: number | null; at: Date | string };

/**
 * La fecha de cada sello del ciclo actual, reconstruida del historial (sin columna nueva): un sello suma su fecha,
 * quitar sellos descarta los últimos y entregar el último premio de una tarjeta llena cierra el ciclo (empieza vacía).
 * Devuelve exactamente `stamps` valores; si el historial no alcanza (tarjetas antiguas), los primeros van en null.
 */
export function stampDatesFromEvents(events: StampEventLite[], design: LoyaltyDesign, stamps: number): (string | null)[] {
  const sorted = [...events].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  let dates: string[] = [];
  let redeemed = new Set<number>();
  const rewardSlots = design.rewards.map((r) => r.slot);
  for (const e of sorted) {
    const iso = new Date(e.at).toISOString();
    if (e.kind === "stamp") {
      for (let i = 0; i < e.amount; i++) dates.push(iso);
    } else if (e.kind === "unstamp") {
      dates = dates.slice(0, Math.max(0, dates.length - e.amount));
    } else if (e.slot !== null) {
      redeemed.add(e.slot);
      if (dates.length >= design.slots && rewardSlots.every((s) => redeemed.has(s))) {
        dates = [];
        redeemed = new Set<number>();
      }
    }
  }
  const base = stamps > 0 ? dates.slice(Math.max(0, dates.length - stamps)) : [];
  return [...Array<null>(Math.max(0, stamps - base.length)).fill(null), ...base];
}

/** Lee lo guardado en la columna JSON sin confiar en ella: lo inválido vuelve al diseño de fábrica. */
export function parseDesign(raw: unknown): LoyaltyDesign {
  const r = designSchema.safeParse(raw);
  return r.success ? normalizeDesign(r.data) : DEFAULT_DESIGN;
}

export function parseRedeemed(raw: unknown): number[] {
  return Array.isArray(raw) ? raw.filter((x): x is number => Number.isInteger(x)) : [];
}
