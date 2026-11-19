/**
 * Lo que el operador le cobra a un cliente por IA y voz en un mes (pantalla «API de IA» del panel). PURA y probada.
 * Solo se cobra lo que cargó el operador: la API de IA si la key es suya (`aiKeyMode = operator`) y la voz si cargó la key
 * de Fish Audio. Cada una con su multiplicador (nunca menor a 1).
 */

export type BillingClient = {
  aiKeyMode: "own" | "operator";
  aiCostMultiplier: number;
  fishKeyConfigured: boolean;
  voiceCostMultiplier: number;
};

export type MonthUsage = { calls: number; costUsd: number; voiceCalls?: number; voiceCostUsd?: number };

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** ¿Este cliente le debe algo al operador por IA o voz? */
export const owes = (c: BillingClient): boolean => c.aiKeyMode === "operator" || c.fishKeyConfigured;

export const aiBilled = (c: BillingClient, u: MonthUsage | undefined): number =>
  c.aiKeyMode === "operator" ? round2((u?.costUsd ?? 0) * Math.max(1, c.aiCostMultiplier)) : 0;

export const voiceBilled = (c: BillingClient, u: MonthUsage | undefined): number =>
  c.fishKeyConfigured ? round2((u?.voiceCostUsd ?? 0) * Math.max(1, c.voiceCostMultiplier)) : 0;

export const billed = (c: BillingClient, u: MonthUsage | undefined): number => round2(aiBilled(c, u) + voiceBilled(c, u));

/** Costo real que el operador paga por este cliente (solo lo que cargó él). */
export const realCost = (c: BillingClient, u: MonthUsage | undefined): number =>
  (c.aiKeyMode === "operator" ? (u?.costUsd ?? 0) : 0) + (c.fishKeyConfigured ? (u?.voiceCostUsd ?? 0) : 0);

export const profit = (c: BillingClient, u: MonthUsage | undefined): number => (owes(c) ? round2(billed(c, u) - realCost(c, u)) : 0);

/** Los últimos `n` meses (YYYY-MM), el actual primero. */
export function lastMonths(n = 12, now = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
}
