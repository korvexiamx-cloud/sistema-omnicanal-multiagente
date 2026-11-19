import { describe, expect, it } from "vitest";
import {
  baseMime,
  formatClock,
  needsVoiceTranscode,
  pickRecorderMime,
  voiceFileName,
} from "@/lib/voice-recorder";

describe("pickRecorderMime", () => {
  it("prefiere Ogg/Opus, luego MP4 y por último WebM", () => {
    expect(pickRecorderMime(() => true)).toBe("audio/ogg;codecs=opus");
    expect(pickRecorderMime((m) => m.startsWith("audio/mp4") || m.startsWith("audio/webm"))).toBe("audio/mp4");
    expect(pickRecorderMime((m) => m.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
  });
  it("sin formatos soportados (o un navegador que lanza) devuelve null", () => {
    expect(pickRecorderMime(() => false)).toBeNull();
    expect(
      pickRecorderMime(() => {
        throw new Error("boom");
      })
    ).toBeNull();
  });
});

describe("needsVoiceTranscode / baseMime", () => {
  it("solo el WebM se convierte (con o sin parámetros)", () => {
    expect(needsVoiceTranscode("audio/webm;codecs=opus")).toBe(true);
    expect(needsVoiceTranscode("audio/webm")).toBe(true);
    expect(needsVoiceTranscode("video/webm")).toBe(true);
    expect(needsVoiceTranscode("audio/ogg;codecs=opus")).toBe(false);
    expect(needsVoiceTranscode("audio/mp4")).toBe(false);
  });
  it("quita los parámetros del tipo", () => {
    expect(baseMime("Audio/OGG; codecs=opus")).toBe("audio/ogg");
  });
});

describe("voiceFileName / formatClock", () => {
  it("nombre con fecha y extensión según el formato", () => {
    const at = new Date(2026, 9, 10, 8, 5);
    expect(voiceFileName("audio/webm;codecs=opus", at)).toBe("nota-de-voz-20261010-0805.webm");
    expect(voiceFileName("audio/mp4", at)).toBe("nota-de-voz-20261010-0805.m4a");
    expect(voiceFileName("audio/ogg;codecs=opus", at)).toBe("nota-de-voz-20261010-0805.ogg");
  });
  it("reloj m:ss", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(7)).toBe("0:07");
    expect(formatClock(65.9)).toBe("1:05");
  });
});
