import { describe, expect, it } from "vitest";
import { toSettingsDto } from "@/server/comments/settings";
import { DEFAULT_PUBLIC_REPLY_TEXT } from "@/lib/comments";
import { firstNameFor, renderAutoDm } from "@/server/comments/auto-dm-text";

type Row = NonNullable<Parameters<typeof toSettingsDto>[0]>;

const row = (over: Partial<Row>): Row =>
  ({
    id: "cs_1",
    organizationId: "org_1",
    autoDmEnabled: false,
    autoDmFacebook: true,
    autoDmInstagram: true,
    autoDmText: null,
    autoDmKeywords: null,
    aiReplyEnabled: false,
    aiReplyPrompt: null,
    publicReplyMode: "off",
    publicReplyText: null,
    autoDmMode: "fijo",
    updatedAt: new Date(),
    ...over,
  }) as Row;

describe("toSettingsDto — modos fijo / IA", () => {
  it("sin fila: todo apagado y mensaje privado fijo", () => {
    const d = toSettingsDto(null);
    expect(d.publicReplyMode).toBe("off");
    expect(d.aiReplyEnabled).toBe(false);
    expect(d.autoDmMode).toBe("fijo");
    expect(d.defaultPublicReplyText).toBe(DEFAULT_PUBLIC_REPLY_TEXT);
  });

  it("aiReplyEnabled sale del modo (ia = true, fijo = false)", () => {
    expect(toSettingsDto(row({ publicReplyMode: "ia" })).aiReplyEnabled).toBe(true);
    expect(toSettingsDto(row({ publicReplyMode: "fijo", publicReplyText: "Gracias {nombre}" })).aiReplyEnabled).toBe(false);
    expect(toSettingsDto(row({ publicReplyMode: "fijo", publicReplyText: "Gracias {nombre}" })).publicReplyText).toBe(
      "Gracias {nombre}"
    );
  });
});

describe("texto fijo con nombre", () => {
  it("saluda por el nombre y, sin nombre, no deja huecos", () => {
    const t = "¡Gracias por tu comentario, {nombre}! 🙌";
    expect(renderAutoDm(t, "Ana")).toBe("¡Gracias por tu comentario, Ana! 🙌");
    expect(renderAutoDm(t, null)).toBe("¡Gracias por tu comentario! 🙌");
    expect(firstNameFor("instagram", "usuario_123")).toBeNull();
    expect(firstNameFor("facebook", "ana lópez")).toBe("Ana");
  });
});
