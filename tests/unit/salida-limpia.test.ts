import { describe, expect, it } from "vitest";
import { renderCatalogCaption, wantsFullDetails } from "@/server/catalog/caption";
import {
  clipAtBoundary,
  composeCaption,
  dedupeReplyAcrossCards,
  catalogMediaFiles,
  WHATSAPP_CAPTION_LIMIT,
} from "@/server/catalog/media-files";
import { condenseReply, stripFiller, tidyReply, tidyText } from "@/lib/reply-tidy";
import { collectMediaFiles, priceCardText } from "@/server/ai/pipeline";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem> = {}): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "producto",
    name: "Producto Alfa 100",
    description: "Ideal para uso diario, resistente y de bajo mantenimiento, con empaque reciclable y manual incluido. Entrega inmediata.",
    category: "Estándar",
    priceCents: 23900000,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: null,
    videoMime: null,
    linkUrl: null,
    stock: null,
    // El orden de las claves a propósito mezclado (así las devuelve jsonb: por largo y alfabeto).
    attributes: {
      color: "Gris",
      marca: "Marca A",
      modelo: "Modelo 100",
      sku: "PRD-001",
      garantia: "1 año",
      medida: "30 x 20 cm",
      material: "Metal",
      ubicacion: "Sucursal Centro",
      "{'presentacion'}": "Caja de 12 piezas",
      envio: "Gratis en tu ciudad",
      etiquetas: "oferta, temporada",
      "{'devoluciones'}": "15 días con ticket",
    },
    available: true,
    bookable: false,
    videoCall: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("ficha: orden y versión corta", () => {
  it("la ficha completa sigue el orden de la sección (marca, modelo, medidas…), no el de la base de datos", () => {
    const lines = renderCatalogCaption(item()).split("\n");
    const idx = (s: string) => lines.findIndex((l) => l.includes(s));
    expect(idx("Marca")).toBeLessThan(idx("Modelo"));
    expect(idx("Modelo")).toBeLessThan(idx("Medidas"));
    expect(idx("Medidas")).toBeLessThan(idx("Color"));
  });

  it("la ficha corta lleva lo esencial y deja fuera políticas y datos secundarios", () => {
    const card = renderCatalogCaption(item(), { compact: true });
    expect(card).toContain("📦 Producto: Producto Alfa 100");
    expect(card).toContain("💰 Precio: $239,000.00");
    expect(card).toContain("Marca: Marca A");
    expect(card).toContain("Color / variantes: Gris");
    expect(card).not.toContain("Palabras clave");
    expect(card).not.toContain("Cambios y devoluciones");
    expect(card).not.toContain("Categoría");
    expect(card).not.toContain("✅ Disponible");
    // Cinco datos como máximo (+ nombre, precio y descripción).
    expect(card.split("\n").filter((l) => /^\S+ [^:]+: /.test(l)).length).toBeLessThanOrEqual(7);
  });

  it("en la corta sí avisa cuando NO está disponible", () => {
    expect(renderCatalogCaption(item({ available: false }), { compact: true })).toContain("🚫 No disponible");
  });

  it("detecta cuándo el cliente pide el detalle completo", () => {
    expect(wantsFullDetails("¿Me das más información?")).toBe(true);
    expect(wantsFullDetails("qué incluye")).toBe(true);
    expect(wantsFullDetails("cuáles son las características")).toBe(true);
    expect(wantsFullDetails("¿cuánto cuesta?")).toBe(false);
    expect(wantsFullDetails("hola")).toBe(false);
  });

  it("al preguntar el precio sin pedir detalle, la ficha de texto sale corta", () => {
    const text = priceCardText("Te cuento del Producto Alfa 100", "cuánto cuesta el alfa", [item()], true);
    expect(text).toContain("Precio: $239,000.00");
    expect(text).not.toContain("Palabras clave");
  });
});

describe("pie de foto: nunca a media frase", () => {
  it("recorta en la última línea completa", () => {
    const long = Array.from({ length: 60 }, (_, i) => `Línea número ${i} con algo de texto`).join("\n");
    const out = clipAtBoundary(long, 300);
    expect(out.length).toBeLessThanOrEqual(300);
    expect(out.endsWith("texto")).toBe(true);
  });

  it("sin saltos de línea recorta en fin de frase, y si no en una palabra con «…»", () => {
    const prose = "Esta es la primera frase completa. Esta es la segunda frase que ya no cabe porque es muy larga y sigue y sigue.";
    expect(clipAtBoundary(prose, 60)).toBe("Esta es la primera frase completa.");
    const oneRun = "palabra ".repeat(40).trim();
    const cut = clipAtBoundary(oneRun, 50);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(51);
  });

  it("ficha y texto caben juntos: van en el mismo pie", () => {
    const r = composeCaption("📦 Producto: Alfa\n💰 Precio: $1", "Te comparto esta opción.");
    expect(r.replyIncluded).toBe(true);
    expect(r.caption).toContain("Te comparto esta opción.");
  });

  it("no caben: el pie es la ficha completa y el texto sale aparte (no se parte)", () => {
    const card = "📦 Producto: Alfa\n💰 Precio: $1\n" + "dato\n".repeat(50);
    const reply = "Tenemos opciones increíbles para aventura, como el recorrido guiado con personal local. ".repeat(10);
    const r = composeCaption(card, reply);
    expect(r.replyIncluded).toBe(false);
    expect(r.caption.length).toBeLessThanOrEqual(WHATSAPP_CAPTION_LIMIT);
    expect(r.caption).not.toContain("Tenemos opciones");
  });

  it("con varias fichas, el texto del modelo va solo en la primera", () => {
    const a = item({ id: "a", imageMime: "image/jpeg", name: "Producto Beta 200" });
    const b = item({ id: "b", imageMime: "image/jpeg", name: "Producto Gamma 300" });
    const reply = "Claro, aquí te presento un par de opciones: Producto Beta 200 y Producto Gamma 300.";
    const files = collectMediaFiles(reply, undefined, [], [a, b], new Set(), undefined, undefined, true);
    const captioned = files.filter((f) => f.caption);
    expect(captioned).toHaveLength(2);
    expect(captioned[0]!.caption).toContain("aquí te presento");
    expect(captioned[1]!.caption).not.toContain("aquí te presento");
    expect(captioned[1]!.caption).toContain("Producto Gamma 300");
  });

  it("dedupeReplyAcrossCards no toca archivos sin pie", () => {
    const out = dedupeReplyAcrossCards([{ assetId: "x", mime: "image/jpeg" }]);
    expect(out).toEqual([{ assetId: "x", mime: "image/jpeg" }]);
  });

  it("catalogMediaFiles marca replyIncluded=false cuando el texto no cabe", () => {
    const files = catalogMediaFiles(item({ imageMime: "image/jpeg" }), "texto largo ".repeat(120), undefined, { compact: false });
    expect(files[0]!.replyIncluded).toBe(false);
    expect(files[0]!.caption!.length).toBeLessThanOrEqual(WHATSAPP_CAPTION_LIMIT);
  });
});

describe("respuesta limpia y corta (plan de mensajes limitado)", () => {
  it("quita el relleno «Un momento, por favor»", () => {
    expect(stripFiller("Claro, te ofrezco horarios para la revisión técnica. Un momento, por favor.")).toBe(
      "Claro, te ofrezco horarios para la revisión técnica."
    );
    expect(tidyText("Un momento, por favor.")).toBe("Un momento, por favor.");
  });

  it("una sola pregunta por turno: la segunda burbuja con pregunta se descarta", () => {
    // Negocio Ejemplo: «¿Qué servicio necesitas?» ×2 + «¿Qué día y horario te gustaría?»
    const r = tidyReply("Atendemos de lunes a sábado de 10:00 a 18:00. ¿Te gustaría agendar una cita?", [
      "¿Qué servicio necesitas?",
      "Recuerda que atendemos tanto a niños como a adultos.",
    ]);
    expect(r.followUps).toEqual([]);
    expect(r.text).toContain("¿Te gustaría agendar una cita?");
    expect(r.text).not.toContain("¿Qué servicio necesitas?");
    expect(r.text).toContain("niños como a adultos");
    expect((r.text.match(/\?/g) ?? []).length).toBe(1);
  });

  it("descarta la burbuja que repite lo ya dicho antes", () => {
    const r = tidyReply("El servicio A cuesta $650.00 por sesión.", [
      "El servicio A cuesta $650 por sesión.",
    ], ["¡Hola! Soy Dani, asistente de Negocio Ejemplo"]);
    expect(r.followUps).toEqual([]);
    expect(r.text).toBe("El servicio A cuesta $650.00 por sesión.");
  });

  it("funde burbujas cortas y sin lista en UN solo mensaje", () => {
    const r = tidyReply("Sí, atendemos a niños y adultos.", ["El costo es el mismo.", "¿Qué día te acomoda?"]);
    expect(r.followUps).toEqual([]);
    expect(r.text).toBe("Sí, atendemos a niños y adultos.\n\nEl costo es el mismo.\n\n¿Qué día te acomoda?");
  });

  it("no funde cuando hay una lista: conserva las burbujas (máximo 2)", () => {
    const r = tidyReply("Estas son las opciones:", ["➡️ Opción A\n➡️ Opción B", "➡️ Opción C", "➡️ Opción D", "➡️ Opción E"]);
    expect(r.followUps.length).toBeLessThanOrEqual(2);
    expect(r.followUps[0]).toContain("Opción A");
  });

  it("acorta una respuesta larga sin cortar frases y conserva la pregunta final", () => {
    const long =
      "Claro que sí, con mucho gusto te explico todo lo que necesitas saber. " +
      "Contamos con servicio de servicio A profundo con ultrasonido y pulido. " +
      "También ofrecemos servicio B, servicio D y restauraciones con resina de alta calidad. " +
      "Todos nuestros tratamientos son realizados por especialistas certificados con años de experiencia. " +
      "Además trabajamos con materiales de primera y esterilización completa en cada consulta. " +
      "¿Te gustaría agendar una valoración?";
    const out = condenseReply(long);
    expect(out.length).toBeLessThan(long.length);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(out.endsWith("¿Te gustaría agendar una valoración?")).toBe(true);
    expect(out.startsWith("Claro que sí")).toBe(true);
  });

  it("un texto con lista de horarios no se recorta", () => {
    const list = "Tengo estos horarios:\n" + Array.from({ length: 12 }, (_, i) => `➡️ ${10 + i}:00`).join("\n");
    expect(condenseReply(list)).toBe(list);
  });
});

describe("anuncio sin entrega (Casas Neo: «te presento un par de casas…» y no llegaba ninguna)", () => {
  it("detecta el anuncio vacío", async () => {
    const { announcesContent } = await import("@/lib/announce-guard");
    expect(announcesContent("Claro, aquí te presento un par de casas que podrían interesarte dentro de ese presupuesto:")).toBe(true);
    expect(announcesContent("Te muestro algunas opciones para tu presupuesto")).toBe(true);
    expect(announcesContent("Estas son las opciones disponibles:")).toBe(true);
  });

  it("una pregunta o un dato no es un anuncio", async () => {
    const { announcesContent } = await import("@/lib/announce-guard");
    expect(announcesContent("¿Te muestro las opciones de hasta 1.5 millones?")).toBe(false);
    expect(announcesContent("El servicio A cuesta $650 por sesión.")).toBe(false);
    expect(announcesContent("Te recomiendo la limpieza, es lo más común.")).toBe(false);
  });

  it("quita solo la frase que anuncia y conserva el resto", async () => {
    const { dropAnnouncement } = await import("@/lib/announce-guard");
    expect(dropAnnouncement("Con ese presupuesto hay varias. Te presento un par de casas:")).toBe("Con ese presupuesto hay varias.");
    expect(dropAnnouncement("Te presento un par de casas:")).toBeNull();
  });

  it("pedir opinión sobre «estas opciones» sin haberlas mandado cuenta como referencia vacía (autos: «¿Qué opinas de estas opciones?»)", async () => {
    const { announcesContent, refersToUnshown } = await import("@/lib/announce-guard");
    for (const text of [
      "¿Qué opinas de estas opciones?",
      "¿Qué te parecen estas camionetas?",
      "¿Qué te parecen estos autos?",
      "¿Te gustan estas casas?",
      "¿Qué tal estas opciones?",
      "¿Qué opinas de ellas?",
      "Mira, ¿qué piensas de estos paquetes?",
    ]) {
      expect(refersToUnshown(text), text).toBe(true);
      expect(announcesContent(text), text).toBe(true);
    }
  });

  it("funciona igual para cualquier giro, no solo autos", async () => {
    const { refersToUnshown } = await import("@/lib/announce-guard");
    for (const text of [
      "¿Qué te parecen estos platillos?",
      "¿Qué opinas de estos arreglos?",
      "¿Qué te parecen estas membresías?",
      "¿Qué opinas de estas dos habitaciones?",
      "¿Te interesan estos tratamientos?",
      "¿Qué piensas de estos presupuestos?",
      "¿Qué tal estas flores?",
      "¿Qué te parecen estas opciones de crédito?",
    ]) {
      expect(refersToUnshown(text), text).toBe(true);
    }
  });

  it("la frase suelta de opinión se quita y deja lo demás (la otra burbuja del mismo turno)", async () => {
    const { dropAnnouncement } = await import("@/lib/announce-guard");
    expect(dropAnnouncement("¿Qué opinas de estas opciones?")).toBeNull();
    expect(dropAnnouncement("La CR-V es muy cómoda para la familia. ¿Qué opinas de estas opciones?")).toBe(
      "La CR-V es muy cómoda para la familia."
    );
  });

  it("no confunde una opinión sobre algo que SÍ se nombra o una pregunta normal", async () => {
    const { refersToUnshown } = await import("@/lib/announce-guard");
    for (const text of [
      "¿Qué opinas de la Honda CR-V 2020?",
      "¿Qué te parece el precio?",
      "¿Te gustaría agendar una prueba de manejo?",
      "¿Cuál es tu presupuesto aproximado?",
      "Tengo la CR-V y la Hilux. ¿Cuál prefieres?",
      "Tenemos financiamiento y recibimos tu auto a cuenta.",
      "Las opciones disponibles cuestan entre $300,000 y $400,000.",
    ]) {
      expect(refersToUnshown(text), text).toBe(false);
    }
  });
});
