import { describe, expect, it } from "vitest";
import { buildAgentSystemPrompt, renderCatalog } from "@/server/ai/prompts";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "producto",
    name: "Consulta general",
    description: null,
    category: null,
    priceCents: null,
    offerPriceCents: null,
    taxRateBp: null,
    currency: null,
    imageMime: null,
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: null,
    available: true,
    bookable: false,
    videoCall: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const profile = {
  id: "agp_1",
  organizationId: "org_1",
  enabled: true,
  name: "Asistente",
  tone: null,
  instructions: null,
  escalationRules: null,
  greeting: null,
  voiceNotesEnabled: null,
  voiceNotesFallbackText: null,
  persona: null,
  objective: null,
  keyInfo: null,
  doNot: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as unknown as typeof schema.agentProfile.$inferSelect;

describe("renderCatalog", () => {
  it("catálogo vacío lo dice explícitamente", () => {
    expect(renderCatalog([])).toBe("(catálogo vacío)");
  });

  it("un artículo pausado (available=false) no aparece", () => {
    const texto = renderCatalog([item({ available: false })]);
    expect(texto).toBe("(catálogo vacío)");
  });

  it("incluye nombre, precio formateado y descripción", () => {
    const texto = renderCatalog([
      item({
        name: "Consulta general",
        priceCents: 35000,
        currency: "MXN",
        category: "Servicios",
        description: "30 minutos con el especialista",
      }),
    ]);
    expect(texto).toContain("Consulta general");
    expect(texto).toContain("[Servicios]");
    expect(texto).toContain("350");
    expect(texto).toContain("30 minutos con el especialista");
  });

  it("con oferta, el agente ve el precio de oferta como el que paga el cliente", () => {
    const texto = renderCatalog([item({ priceCents: 150000, offerPriceCents: 100000 })]);
    expect(texto).toContain("EN OFERTA");
    expect(texto).toContain("el cliente paga $1,000.00");
    expect(texto).toContain("precio normal $1,500.00");
  });

  it("con IVA en el artículo, el agente ve el TOTAL A COBRAR en centavos", () => {
    const texto = renderCatalog([item({ priceCents: 150000, taxRateBp: 1600 })]);
    expect(texto).toContain("+ IVA 16%");
    expect(texto).toContain("TOTAL A COBRAR con IVA: $1,740.00 = 174000 centavos");
  });

  it("artículos con tasas distintas muestran cada uno la suya", () => {
    const texto = renderCatalog([
      item({ id: "a", name: "Servicio A", priceCents: 150000, taxRateBp: 1600 }),
      item({ id: "b", name: "Servicio B", priceCents: 150000, taxRateBp: 800 }),
      item({ id: "c", name: "Servicio C", priceCents: 150000, taxRateBp: 0 }),
    ]);
    expect(texto).toContain("= 174000 centavos");
    expect(texto).toContain("= 162000 centavos");
    // el que no lleva IVA no menciona IVA
    const lineaC = texto.split("\n").find((l) => l.includes("Servicio C"))!;
    expect(lineaC).not.toContain("IVA");
  });

  it("con oferta e IVA, el total sale del precio de oferta", () => {
    const texto = renderCatalog([item({ priceCents: 150000, offerPriceCents: 100000, taxRateBp: 1600 })]);
    expect(texto).toContain("TOTAL A COBRAR con IVA: $1,160.00 = 116000 centavos");
    expect(texto).toContain("más IVA");
  });

  it("sin IVA definido, no aparece ninguna mención de IVA", () => {
    expect(renderCatalog([item({ priceCents: 150000, taxRateBp: null })])).not.toContain("IVA");
  });

  it("sin oferta, el precio se muestra normal", () => {
    const texto = renderCatalog([item({ priceCents: 150000, offerPriceCents: null })]);
    expect(texto).not.toContain("OFERTA");
    expect(texto).toContain("1,500");
  });

  it("sin precio, dice 'precio a consultar' en vez de inventar un monto", () => {
    const texto = renderCatalog([item({ priceCents: null })]);
    expect(texto).toContain("precio a consultar");
  });

  it("con stock definido, incluye el cupo restante", () => {
    const texto = renderCatalog([item({ stock: 3 })]);
    expect(texto).toContain("3 cupos disponibles");
  });

  it("con stock en 0, el artículo desaparece aunque available siga en true", () => {
    expect(renderCatalog([item({ stock: 0, available: true })])).toBe(
      "(catálogo vacío)"
    );
  });

  it("sin stock (NULL), no menciona cupos", () => {
    expect(renderCatalog([item({ stock: null })])).not.toContain("cupo");
  });

  it("con enlace, lo incluye para compartir", () => {
    const texto = renderCatalog([
      item({ linkUrl: "https://tienda.example.com/producto" }),
    ]);
    expect(texto).toContain("https://tienda.example.com/producto");
  });

  it("sin enlace, no inventa uno", () => {
    expect(renderCatalog([item({ linkUrl: null })])).not.toContain("http");
  });

  it("con atributos de sección (producto), los lista como vienen", () => {
    const texto = renderCatalog([
      item({
        kind: "producto",
        name: "Gamma 300",
        attributes: { marca: "Marca C", modelo: "Modelo 300", garantia: "2 años" },
      }),
    ]);
    expect(texto).toContain("Marca: Marca C");
    expect(texto).toContain("Garantía: 2 años");
  });

  it("con unidad de precio (suscripción), la pega al precio y no la repite como atributo", () => {
    const texto = renderCatalog([
      item({
        kind: "suscripcion",
        name: "Paquete 5 días",
        priceCents: 1200000,
        currency: "MXN",
        attributes: { vigencia: "30 días", precio_unidad: "por persona" },
      }),
    ]);
    expect(texto).toContain("$12,000.00 por persona");
    expect(texto).toContain("Vigencia mínima: 30 días");
    expect(texto).not.toContain("precio_unidad");
  });

  it("sin atributos, no agrega paréntesis vacíos", () => {
    const texto = renderCatalog([item({ attributes: null })]);
    expect(texto).not.toMatch(/\(\)/);
  });
});

describe("buildAgentSystemPrompt — catálogo", () => {
  it("sin `catalog`, el prompt no menciona productos", () => {
    const prompt = buildAgentSystemPrompt({ profile, kb: [], stages: [] });
    expect(prompt).not.toContain("CATÁLOGO DE PRODUCTOS");
  });

  it("con `catalog`, el prompt incluye el bloque y sus artículos", () => {
    const prompt = buildAgentSystemPrompt({
      profile,
      kb: [],
      stages: [],
      catalog: [item({ name: "Consulta general", priceCents: 35000 })],
    });
    expect(prompt).toContain("CATÁLOGO DE PRODUCTOS");
    expect(prompt).toContain("Consulta general");
  });
});

describe("buildAgentSystemPrompt — rechazo del cliente", () => {
  it("con etapa perdida, al rechazar despide sin mover: el cierre lo hace el código (también en modo raw)", () => {
    const raw = { ...profile, promptMode: "raw" as const, rawPrompt: "Eres un agente." };
    const prompt = buildAgentSystemPrompt({
      profile: raw,
      kb: [],
      stages: [{ name: "Nuevo", kind: "open" }, { name: "Perdido", kind: "lost" }],
    });
    expect(prompt).not.toContain('move_stage a "Perdido"');
    expect(prompt).toContain("NO uses move_stage para eso");
    expect(prompt).toContain("sin ficha, foto, precio ni link de pago");
  });

  it("sin etapa perdida, no menciona la regla", () => {
    const prompt = buildAgentSystemPrompt({ profile, kb: [], stages: [{ name: "Nuevo", kind: "open" }] });
    expect(prompt).not.toContain("RECHAZO");
  });
});

describe("renderCatalog: quién atiende", () => {
  const base = {
    id: "cat_blanq",
    organizationId: "org_1",
    kind: "servicio",
    name: "Servicio B",
    description: null,
    category: null,
    priceCents: 250000,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: null,
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: null,
    available: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Parameters<typeof renderCatalog>[0][number];

  it("dice quiénes lo atienden cuando son solo algunas personas", () => {
    const text = renderCatalog([base], { cat_blanq: ["Dra. Ana", "Dr. Luis", "Dra. Sofía"] });
    expect(text).toContain("lo atienden solo: Dra. Ana, Dr. Luis, Dra. Sofía");
  });

  it("no menciona nada si lo atiende todo el equipo", () => {
    expect(renderCatalog([base], {})).not.toContain("lo atienden");
    expect(renderCatalog([base])).not.toContain("lo atienden");
  });
});

describe("facturable en el catálogo del agente", () => {
  it("de fábrica no dice nada; un artículo NO facturable lo advierte", () => {
    expect(renderCatalog([item({ name: "Consulta" })])).not.toMatch(/FACTURABLE/i);
    expect(renderCatalog([item({ name: "Consulta", invoiceable: false })])).toMatch(/NO FACTURABLE/);
  });
});
