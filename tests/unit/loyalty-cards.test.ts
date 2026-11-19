import { describe, expect, it } from "vitest";
import {
  DEFAULT_DESIGN,
  EMPTY_CARD,
  applyStamps,
  nextReward,
  normalizeDesign,
  parseDesign,
  pendingRewards,
  redeemReward,
  slotViews,
  type LoyaltyDesign,
} from "@/lib/loyalty";

const design: LoyaltyDesign = {
  ...DEFAULT_DESIGN,
  slots: 8,
  rewards: [
    { slot: 4, label: "10%" },
    { slot: 6, label: "Labial gratis" },
    { slot: 8, label: "30%" },
  ],
};

describe("normalizeDesign", () => {
  it("quita premios fuera de las casillas y repetidos, y ordena", () => {
    const d = normalizeDesign({
      ...design,
      rewards: [
        { slot: 8, label: "Final" },
        { slot: 12, label: "Fuera" },
        { slot: 3, label: "A" },
        { slot: 3, label: "Repetido" },
      ],
    });
    expect(d.rewards).toEqual([
      { slot: 3, label: "A" },
      { slot: 8, label: "Final" },
    ]);
  });
  it("siempre deja premio en la última casilla", () => {
    const d = normalizeDesign({ ...design, rewards: [{ slot: 2, label: "A" }] });
    expect(d.rewards.at(-1)).toEqual({ slot: 8, label: "Premio final" });
  });
});

describe("sellos y premios", () => {
  it("suma sin pasar de las casillas ni bajar de cero", () => {
    expect(applyStamps(design, EMPTY_CARD, 3).stamps).toBe(3);
    expect(applyStamps(design, { ...EMPTY_CARD, stamps: 7 }, 5).stamps).toBe(8);
    expect(applyStamps(design, { ...EMPTY_CARD, stamps: 1 }, -4).stamps).toBe(0);
  });

  it("el premio está pendiente al llegar a su casilla y no antes", () => {
    expect(pendingRewards(design, { ...EMPTY_CARD, stamps: 3 })).toEqual([]);
    expect(pendingRewards(design, { ...EMPTY_CARD, stamps: 4 }).map((r) => r.slot)).toEqual([4]);
    expect(pendingRewards(design, { ...EMPTY_CARD, stamps: 7 }).map((r) => r.slot)).toEqual([4, 6]);
  });

  it("dice cuánto falta para el siguiente premio", () => {
    expect(nextReward(design, { ...EMPTY_CARD, stamps: 1 })).toMatchObject({ missing: 3, reward: { slot: 4 } });
    expect(nextReward(design, { stamps: 8, redeemed: [4, 6, 8], cycles: 0 })).toBeNull();
  });

  it("no deja canjear un premio que no se alcanza ni dos veces el mismo", () => {
    expect(redeemReward(design, { ...EMPTY_CARD, stamps: 3 }, 4)).toEqual({ ok: false, reason: "not_reached" });
    expect(redeemReward(design, { ...EMPTY_CARD, stamps: 5, redeemed: [4] }, 4)).toEqual({ ok: false, reason: "already_redeemed" });
    expect(redeemReward(design, EMPTY_CARD, 5)).toEqual({ ok: false, reason: "no_such_reward" });
  });

  it("canjear uno intermedio conserva los sellos; el último cierra el ciclo y empieza otro", () => {
    const mid = redeemReward(design, { ...EMPTY_CARD, stamps: 4 }, 4);
    expect(mid).toMatchObject({ ok: true, cycleCompleted: false, card: { stamps: 4, redeemed: [4], cycles: 0 } });

    const last = redeemReward(design, { stamps: 8, redeemed: [4, 6], cycles: 2 }, 8);
    expect(last).toMatchObject({ ok: true, cycleCompleted: true, card: { stamps: 0, redeemed: [], cycles: 3 } });
  });

  it("una tarjeta llena con premios sin entregar NO empieza otro ciclo todavía", () => {
    const r = redeemReward(design, { stamps: 8, redeemed: [], cycles: 0 }, 8);
    expect(r).toMatchObject({ ok: true, cycleCompleted: false });
    if (r.ok) expect(r.card.stamps).toBe(8);
  });
});

describe("slotViews y parseDesign", () => {
  it("dibuja sellos, premios y entregados", () => {
    const v = slotViews(design, { stamps: 5, redeemed: [4], cycles: 0 });
    expect(v).toHaveLength(8);
    expect(v[3]).toMatchObject({ n: 4, stamped: true, reward: "10%", redeemed: true });
    expect(v[5]).toMatchObject({ n: 6, stamped: false, reward: "Labial gratis", redeemed: false });
  });

  it("lo guardado inválido vuelve al diseño de fábrica", () => {
    expect(parseDesign({ basura: true })).toEqual(DEFAULT_DESIGN);
    expect(parseDesign(null)).toEqual(DEFAULT_DESIGN);
  });
});
