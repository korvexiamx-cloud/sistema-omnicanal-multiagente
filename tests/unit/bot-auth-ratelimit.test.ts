import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: () => ({}), schema: {} }));

import { requireBotKey } from "@/server/bot/auth";
import { resetRateLimit } from "@/lib/rate-limit";

const KEY = "k".repeat(32);
const req = (headers: Record<string, string>) =>
  new Request("http://x/api/bot/context", { headers });

describe("requireBotKey", () => {
  beforeEach(() => {
    process.env.BOT_API_KEY = KEY;
    resetRateLimit();
  });

  it("acepta la llave correcta", () => {
    expect(requireBotKey(req({ "x-api-key": KEY, "x-real-ip": "1.1.1.1" }))).toBeNull();
  });

  it("rotar x-forwarded-for NO evade el límite de fallos", async () => {
    let last = 0;
    for (let i = 0; i < 40; i++) {
      const r = requireBotKey(
        req({ "x-api-key": "mala", "x-forwarded-for": `10.0.0.${i}, 5.5.5.5` })
      );
      last = r ? r.status : 200;
    }
    expect(last).toBe(429);
  });

  it("un atacante bloqueado no bloquea a otra IP", () => {
    for (let i = 0; i < 30; i++) requireBotKey(req({ "x-api-key": "mala", "x-real-ip": "6.6.6.6" }));
    expect(requireBotKey(req({ "x-api-key": KEY, "x-real-ip": "1.1.1.1" }))).toBeNull();
  });
});
