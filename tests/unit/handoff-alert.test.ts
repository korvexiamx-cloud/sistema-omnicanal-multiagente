import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: vi.fn(), schema: {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_BASE_URL: "https://x.test" }) }));
vi.mock("@/lib/ai", () => ({ chatJson: vi.fn() }));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn() }));

import { claimHandoffAlert, HANDOFF_ALERT_COOLDOWN_MS } from "@/server/notify/handoff-alert";

describe("claimHandoffAlert (anti-spam)", () => {
  it("deja pasar el primero y bloquea repetidos dentro de la ventana", () => {
    const t = 1_000_000;
    expect(claimHandoffAlert("org:ct_1", t)).toBe(true);
    expect(claimHandoffAlert("org:ct_1", t + 60_000)).toBe(false);
    expect(claimHandoffAlert("org:ct_2", t + 60_000)).toBe(true);
  });
  it("vuelve a avisar pasada la ventana", () => {
    const t = 5_000_000;
    expect(claimHandoffAlert("org:ct_9", t)).toBe(true);
    expect(claimHandoffAlert("org:ct_9", t + HANDOFF_ALERT_COOLDOWN_MS)).toBe(true);
  });
});
