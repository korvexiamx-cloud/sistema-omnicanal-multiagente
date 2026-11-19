import { describe, expect, it } from "vitest";
import {
  SILENCE_MAX_AGE_MS,
  SILENCE_RETRY_GRACE_MS,
  SILENCE_WAIT_MS,
  silenceDecision,
} from "@/server/ai/silence-policy";

const NOW = 1_800_000_000_000;
const base = {
  now: NOW,
  lastInboundAt: NOW - 120_000,
  lastOutboundAt: null as number | null,
  lastInboundHasText: true,
  busy: false,
  attempts: 0,
  lastAttemptAt: null as number | null,
};

describe("silenceDecision", () => {
  it("si ya se contestó, no hace nada", () => {
    expect(silenceDecision({ ...base, lastOutboundAt: NOW - 100_000 })).toBe("skip");
  });

  it("espera mientras el mensaje es reciente o hay un turno corriendo", () => {
    expect(silenceDecision({ ...base, lastInboundAt: NOW - (SILENCE_WAIT_MS - 1000) })).toBe("wait");
    expect(silenceDecision({ ...base, busy: true })).toBe("wait");
  });

  it("sin respuesta pasado el plazo: reintenta una vez", () => {
    expect(silenceDecision(base)).toBe("retry");
    // salida anterior a la entrada = sigue sin contestar
    expect(silenceDecision({ ...base, lastOutboundAt: NOW - 500_000 })).toBe("retry");
  });

  it("tras el reintento da un margen y luego escala", () => {
    const after = { ...base, attempts: 1 };
    expect(silenceDecision({ ...after, lastAttemptAt: NOW - (SILENCE_RETRY_GRACE_MS - 1000) })).toBe("wait");
    expect(silenceDecision({ ...after, lastAttemptAt: NOW - SILENCE_RETRY_GRACE_MS })).toBe("escalate");
  });

  it("no resucita conversaciones viejas ni mensajes sin nada que contestar", () => {
    expect(silenceDecision({ ...base, lastInboundAt: NOW - SILENCE_MAX_AGE_MS - 1 })).toBe("skip");
    expect(silenceDecision({ ...base, lastInboundHasText: false })).toBe("skip");
  });
});
