import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * El enrutador de la voz del agente: según lo que el negocio eligió, habla Fish Audio (con su key y su voz) o OpenAI
 * (con la key de Proveedor de IA). Los proveedores reales están simulados: aquí se fija a CUÁL se llama y con qué.
 */

let profileRow: { provider: "openai" | "fish"; fishVoiceId: string | null; fishModel: string | null } | undefined;
let fishKey: string | null = null;
let voiceSource: "pendiente" | "own" | "operator" | null = null;
let audioResolved = true;

const synthesizeSpeech = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, data: Buffer.from("openai"), mimeType: "audio/opus" }));
const synthesizeWithFish = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, data: Buffer.from("fish"), mimeType: "audio/opus" }));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(profileRow ? [profileRow] : []) }) }) }),
  }),
  schema: {
    agentProfile: { ttsProvider: "ttsProvider", fishVoiceId: "fishVoiceId", fishModel: "fishModel", organizationId: "organizationId" },
  },
}));
vi.mock("@/lib/ai/speech", () => ({ synthesizeSpeech: (...a: unknown[]) => synthesizeSpeech(...a) }));
vi.mock("@/lib/ai/fish-speech", () => ({ synthesizeWithFish: (...a: unknown[]) => synthesizeWithFish(...a) }));
vi.mock("@/server/ai/audio-config", () => ({
  resolveAudioForOrg: async () =>
    audioResolved ? { apiKey: "sk-openai", voiceRepliesEnabled: true, ttsModel: "tts-1", ttsVoice: "nova" } : null,
}));
vi.mock("@/server/ai/source", () => ({
  getOrgSources: async () => ({ aiSource: null, voiceSource }),
}));
vi.mock("@/server/ai/fish-credentials", () => ({ getFishApiKeyByOrg: async () => fishKey }));

describe("voz del agente: OpenAI o Fish Audio según lo elegido", () => {
  beforeEach(() => {
    synthesizeSpeech.mockClear();
    synthesizeWithFish.mockClear();
    fishKey = null;
    profileRow = undefined;
    voiceSource = null;
    audioResolved = true;
  });

  it("por defecto (OpenAI) habla OpenAI con la key y la voz del negocio", async () => {
    profileRow = { provider: "openai", fishVoiceId: null, fishModel: null };
    const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
    const res = await synthesizeForOrg("hola", "org_1");
    expect(res.ok && res.data.toString()).toBe("openai");
    expect(synthesizeSpeech).toHaveBeenCalledWith("hola", "sk-openai", "tts-1", "nova", "org_1");
    expect(synthesizeWithFish).not.toHaveBeenCalled();
  });

  it("sin perfil se comporta como siempre (OpenAI)", async () => {
    const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
    await synthesizeForOrg("hola", "org_1");
    expect(synthesizeSpeech).toHaveBeenCalledOnce();
  });

  it("con Fish Audio elegido habla Fish con SU key, su voz y su modelo, y no toca OpenAI", async () => {
    profileRow = { provider: "fish", fishVoiceId: "voz123", fishModel: "s1" };
    fishKey = "fk_negocio";
    const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
    const res = await synthesizeForOrg("hola", "org_1");
    expect(res.ok && res.data.toString()).toBe("fish");
    expect(synthesizeWithFish).toHaveBeenCalledWith({
      text: "hola",
      apiKey: "fk_negocio",
      voiceId: "voz123",
      model: "s1",
      organizationId: "org_1",
    });
    expect(synthesizeSpeech).not.toHaveBeenCalled();
  });

  it("con Fish Audio elegido pero sin key o sin voz NO cae a OpenAI en silencio: devuelve un error claro", async () => {
    const { synthesizeForOrg } = await import("@/server/ai/voice-synth");

    profileRow = { provider: "fish", fishVoiceId: "voz123", fishModel: null };
    fishKey = null;
    expect(await synthesizeForOrg("hola", "org_1")).toMatchObject({ ok: false, detail: expect.stringContaining("no hay API key") });

    profileRow = { provider: "fish", fishVoiceId: " ", fishModel: null };
    fishKey = "fk_negocio";
    expect(await synthesizeForOrg("hola", "org_1")).toMatchObject({ ok: false, detail: expect.stringContaining("falta el ID de la voz") });

    expect(synthesizeSpeech).not.toHaveBeenCalled();
    expect(synthesizeWithFish).not.toHaveBeenCalled();
  });

  describe("quién paga la voz (negocios de autoservicio)", () => {
    it("pendiente: no hay voz, ni con Fish ni con OpenAI", async () => {
      voiceSource = "pendiente";
      profileRow = { provider: "fish", fishVoiceId: "voz123", fishModel: "s1" };
      fishKey = "fk_negocio";
      const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
      const res = await synthesizeForOrg("hola", "org_1");
      expect(res.ok).toBe(false);
      expect(synthesizeSpeech).not.toHaveBeenCalled();
      expect(synthesizeWithFish).not.toHaveBeenCalled();
    });

    it("su propia llave: no se usa Fish (la key de Fish la cobral operador) y habla OpenAI con la del cliente", async () => {
      voiceSource = "own";
      profileRow = { provider: "fish", fishVoiceId: "voz123", fishModel: "s1" };
      fishKey = "fk_negocio";
      const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
      await synthesizeForOrg("hola", "org_1");
      expect(synthesizeWithFish).not.toHaveBeenCalled();
      expect(synthesizeSpeech).toHaveBeenCalledOnce();
    });

    it("sin llave resuelta no cae a la de la instancia (solo los negocios de siempre lo hacen)", async () => {
      voiceSource = "own";
      audioResolved = false;
      const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
      const res = await synthesizeForOrg("hola", "org_1");
      expect(res.ok).toBe(false);
      expect(synthesizeSpeech).not.toHaveBeenCalled();
    });

    it("negocio de siempre sin llave resuelta: conserva el comportamiento de antes", async () => {
      audioResolved = false;
      const { synthesizeForOrg } = await import("@/server/ai/voice-synth");
      await synthesizeForOrg("hola", "org_1");
      expect(synthesizeSpeech).toHaveBeenCalledOnce();
    });
  });
});
