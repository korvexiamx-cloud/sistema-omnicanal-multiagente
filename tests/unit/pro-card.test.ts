import { describe, expect, it } from "vitest";
import { agentActionSchema, degradeAction } from "@/server/ai/actions";
import { buildCardFields, cardAllowed, renderCardText, type ProfileSource } from "@/lib/pro-profile";

const base: ProfileSource = {
  name: "Ana Pérez",
  photoUrl: null,
  publicName: "Dra. Ana",
  title: "Directora",
  specialty: "Área comercial",
  yearsExperience: 8,
  credentials: "Cert. 99",
  bio: "Acompaña a cada cliente.",
  bioLong: null,
  languages: [],
  links: [{ label: "Web", url: "https://ana.mx" }],
  serviceItemIds: [],
  hiddenFields: [],
  showToClients: true,
  gallery: [],
};

describe("cardAllowed", () => {
  it("al confirmar cita sale por defecto; los otros disparadores quedan apagados", () => {
    expect(cardAllowed({}, "booking")).toBe(true);
    expect(cardAllowed({}, "question")).toBe(false);
    expect(cardAllowed({}, "handoff")).toBe(false);
  });
  it("al confirmar cita se puede apagar", () => {
    expect(cardAllowed({ card: { enabled: false } }, "booking")).toBe(false);
    expect(cardAllowed({ card: { onBooking: false } }, "booking")).toBe(false);
  });
  it("pregunta y toma de chat exigen el interruptor general Y el del disparador", () => {
    expect(cardAllowed({ card: { onQuestion: true } }, "question")).toBe(false);
    expect(cardAllowed({ card: { enabled: true } }, "question")).toBe(false);
    expect(cardAllowed({ card: { enabled: true, onQuestion: true } }, "question")).toBe(true);
    expect(cardAllowed({ card: { enabled: true, onQuestion: true } }, "handoff")).toBe(false);
  });
});

describe("renderCardText", () => {
  it("nombre primero, cargo sin etiqueta, descripción y enlaces al final", () => {
    const text = renderCardText(buildCardFields(base, {}), null);
    expect(text.startsWith("Dra. Ana")).toBe(true);
    expect(text).toContain("Directora");
    expect(text).toContain("Años de experiencia: 8");
    expect(text).toContain("Web: https://ana.mx");
    expect(text.indexOf("Acompaña")).toBeLessThan(text.indexOf("Web:"));
  });
  it("no incluye lo oculto", () => {
    const text = renderCardText(buildCardFields({ ...base, hiddenFields: ["credentials"] }, {}), null);
    expect(text).not.toContain("Cert. 99");
  });
  it("respeta el límite de bytes del canal", () => {
    const long = { ...base, bio: "á".repeat(500), bioLong: "é".repeat(2000) };
    const text = renderCardText(buildCardFields(long, {}), 1000);
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(1000);
    expect(text.startsWith("Dra. Ana")).toBe(true);
  });
});

describe("acción share_professional", () => {
  const on = agentActionSchema({ agenda: false, pagos: false, proCards: true });
  const off = agentActionSchema({ agenda: false, pagos: false });
  const act = { action: "share_professional", professional: "Dra. Ana" };
  it("solo existe si el negocio activó el disparador", () => {
    expect(on.safeParse(act).success).toBe(true);
    expect(off.safeParse(act).success).toBe(false);
  });
  it("se degrada a su reply (o a nada), nunca queda sin salida", () => {
    expect(degradeAction({ ...act, reply: "Con gusto" } as never)).toEqual({ action: "reply", text: "Con gusto" });
    expect(degradeAction(act as never)).toEqual({ action: "none" });
  });
});
