import { describe, expect, it } from "vitest";
import { estimateCostMicroUsd } from "@/lib/ai/pricing";

describe("estimateCostMicroUsd", () => {
  it("calcula chat con tarifa por millón de tokens", () => {
    // gpt-4o-mini: 1M entrada = $0.15, 1M salida = $0.60 → $0.75
    expect(
      estimateCostMicroUsd({ kind: "chat", model: "gpt-4o-mini", inputTokens: 1e6, outputTokens: 1e6 })
    ).toBe(750_000);
  });
  it("reconoce versiones con fecha", () => {
    expect(
      estimateCostMicroUsd({ kind: "chat", model: "gpt-4o-mini-2024-07-18", inputTokens: 1e6 })
    ).toBe(150_000);
  });
  it("gpt-4o no se confunde con gpt-4o-mini", () => {
    expect(estimateCostMicroUsd({ kind: "chat", model: "gpt-4o", inputTokens: 1e6 })).toBe(2_500_000);
  });
  it("modelo desconocido y stt → null", () => {
    expect(estimateCostMicroUsd({ kind: "chat", model: "x-nuevo", inputTokens: 5 })).toBeNull();
    expect(estimateCostMicroUsd({ kind: "stt", model: "whisper-1" })).toBeNull();
    expect(estimateCostMicroUsd({ kind: "stt", model: "modelo-nuevo", seconds: 60 })).toBeNull();
  });
  it("tts por caracteres", () => {
    expect(estimateCostMicroUsd({ kind: "tts", model: "tts-1", chars: 1e6 })).toBe(15_000_000);
  });
  it("gpt-4o-mini-tts ya tiene tarifa", () => {
    expect(estimateCostMicroUsd({ kind: "tts", model: "gpt-4o-mini-tts", chars: 1e6 })).toBe(15_000_000);
  });
  it("Fish Audio cobra $15 por millón de bytes", () => {
    expect(estimateCostMicroUsd({ kind: "tts", provider: "fish", model: "s2.1-pro", chars: 10, bytes: 1e6 })).toBe(
      15_000_000
    );
  });
  it("transcripción por minuto de audio", () => {
    expect(estimateCostMicroUsd({ kind: "stt", model: "whisper-1", seconds: 60 })).toBe(6_000);
    expect(estimateCostMicroUsd({ kind: "stt", model: "gpt-4o-mini-transcribe", seconds: 60 })).toBe(3_000);
  });
});
