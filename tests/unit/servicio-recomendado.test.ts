import { describe, expect, it } from "vitest";
import { ASK_SERVICE, recommendedFromOutbound } from "@/server/agenda/schedule-intent";

const NAMES = ["Cambio de aceite y filtro", "Servicio de frenos (balatas)", "Alineación y balanceo"];

describe("recommendedFromOutbound", () => {
  it("toma el servicio de la ficha recién enviada", () => {
    const out = ["🔧 Servicio: Servicio de frenos (balatas)\n💰 Precio: $1,200.00\n⏱️ Duración: 1.5 horas"];
    expect(recommendedFromOutbound(NAMES, out)).toBe("Servicio de frenos (balatas)");
  });

  it("reconoce el servicio aunque el texto lo abrevie y mencione otras palabras del catálogo", () => {
    const out = ["¡Hola! 🚗 El servicio de frenos cuesta $1,200.00 e incluye el cambio de balatas y revisión de discos. ¿Te agendo?"];
    expect(recommendedFromOutbound(NAMES, out)).toBe("Servicio de frenos (balatas)");
  });

  it("salta la pregunta del motor (lista todos los servicios)", () => {
    const menu = `${ASK_SERVICE}\n${NAMES.map((n) => `➡️ ${n}`).join("\n")}`;
    expect(recommendedFromOutbound(NAMES, [menu])).toBeNull();
  });

  it("null si no se habló de ningún servicio", () => {
    expect(recommendedFromOutbound(NAMES, ["¡Hola! ¿En qué te ayudo?"])).toBeNull();
  });
});

import { wantsToSchedule, hasScheduleIntent } from "@/server/agenda/schedule-intent";

describe("«apartar» un artículo no es agendar", () => {
  it("apartar la casa / el auto no dispara horarios", () => {
    expect(wantsToSchedule("quiero apartar la de los pinos")).toBe(false);
    expect(wantsToSchedule("quiero apartar el auto")).toBe(false);
    expect(hasScheduleIntent("quiero apartarla")).toBe(false);
  });
  it("apartar un horario o una cita sí es agendar", () => {
    expect(wantsToSchedule("quiero apartar un horario")).toBe(true);
    expect(wantsToSchedule("quiero apartar una cita")).toBe(true);
    expect(wantsToSchedule("quiero apartar mi visita")).toBe(true);
  });
});

import { dropCardEcho } from "@/lib/reply-tidy";

describe("dropCardEcho", () => {
  const card = "🏠 Inmueble: Casa en Los Naranjos\n💰 Precio: $1,850,000.00\n🛏️ Habitaciones: 3\n🛁 Baños: 2\n📐 Área construida: 140 m²";
  it("quita la frase que repite la ficha y deja la pregunta", () => {
    const reply =
      "Te comparto los detalles de la Casa en Los Naranjos: es una casa remodelada de una planta, con 3 habitaciones, 2 baños, y un área construida de 140 m². Su precio es de $1,850,000.00. ¿Te gustaría conocerla?";
    const out = dropCardEcho(reply, [card]);
    expect(out).toContain("¿Te gustaría conocerla?");
    expect(out).not.toContain("1,850,000");
  });
  it("no toca respuestas cortas", () => {
    expect(dropCardEcho("Va, aquí la ficha. ¿Te la agendo?", [card])).toBe("Va, aquí la ficha. ¿Te la agendo?");
  });
  it("conserva lo que no está en la ficha", () => {
    const reply =
      "Esta zona tiene muy buena plusvalía y está cerca del nuevo hospital general, así que muchas familias la eligen para vivir tranquilas. Su precio es de $1,850,000.00 con 3 habitaciones. ¿Te la muestro en persona?";
    const out = dropCardEcho(reply, [card]);
    expect(out).toContain("plusvalía");
    expect(out).toContain("¿Te la muestro en persona?");
  });
});

describe("dropCardEcho con viñetas", () => {
  const card = "🏠 Inmueble: Casa en Los Naranjos\n💰 Precio: $1,850,000.00\n🛏️ Habitaciones: 3\n🛁 Baños: 2\n📐 Área construida: 140 m²\n📶 Servicios: Agua, luz, drenaje y gas";
  it("quita la lista que repite la ficha y deja la pregunta", () => {
    const reply =
      "Aquí tienes la información de la Casa en Los Naranjos: - **Recámaras:** 3 - **Área construida:** 140 m² - **Terreno:** 170 m² - **Baños:** 2 - **Servicios:** Agua, luz, drenaje y gas ¿Te gustaría conocerla con una visita guiada? 😊";
    const out = dropCardEcho(reply, [card]);
    expect(out).toContain("¿Te gustaría conocerla con una visita guiada?");
    expect(out).not.toContain("Área construida");
  });
});

import { clientAmountsCents, allowedAmountsCents, ungroundedAmountsCents } from "@/server/ai/price-guard";

describe("clientAmountsCents", () => {
  it("reconoce presupuestos sin signo de pesos", () => {
    expect(clientAmountsCents(["tengo 50 mil"])).toContain(5_000_000);
    expect(clientAmountsCents(["presupuesto de 500000"])).toContain(50_000_000);
    expect(clientAmountsCents(["como 1.2 millones"])).toContain(120_000_000);
    expect(clientAmountsCents(["200k"])).toContain(20_000_000);
    expect(clientAmountsCents(["1,200,000"])).toContain(120_000_000);
  });
  it("el bot puede repetir el presupuesto del cliente sin que lo tome por precio inventado", () => {
    const allowed = allowedAmountsCents({ items: [{ priceCents: 42_900_000 }], extra: clientAmountsCents(["500000"]) });
    expect(ungroundedAmountsCents("Con tus $500,000 te alcanza la Gamma de $429,000", allowed)).toEqual([]);
    expect(ungroundedAmountsCents("La Gamma cuesta $399,000", allowed)).toHaveLength(1);
  });
});

import { budgetFromMessages } from "@/lib/budget";

describe("budgetFromMessages: enganche y mensualidad no son el total", () => {
  it("«tengo 50 mil de enganche» no es presupuesto total", () => {
    expect(budgetFromMessages(["tengo 50 mil de enganche"])).toBeNull();
    expect(budgetFromMessages(["puedo pagar 5 mil al mes"])).toBeNull();
  });
  it("«tengo 200 mil» sigue siendo presupuesto", () => {
    expect(budgetFromMessages(["tengo 200 mil"])).toBe(200000);
  });
});

import { announcesContent, dropAnnouncement } from "@/lib/announce-guard";
import { remainingAfterClientAmountsCents } from "@/server/ai/price-guard";

describe("referencias a algo que no se mostró", () => {
  it("«¿te gustaría probar alguna de ellas?» sin fichas cuenta como anuncio vacío", () => {
    expect(announcesContent("¿Te gustaría saber más sobre alguno de ellos?")).toBe(true);
    expect(announcesContent("¿Quieres probar alguna de estas camionetas?")).toBe(true);
  });
  it("una pregunta normal no", () => {
    expect(announcesContent("¿Te gustaría probarlo esta semana?")).toBe(false);
  });
  it("se quita la referencia vacía", () => {
    expect(dropAnnouncement("¿Te gustaría saber más sobre alguno de ellos?")).toBeNull();
  });
  it("precio menos enganche es una cuenta derivada", () => {
    expect(remainingAfterClientAmountsCents([42_900_000], [5_000_000])).toEqual([37_900_000]);
  });
});

import { stripUngroundedSentences } from "@/server/ai/price-guard";

describe("stripUngroundedSentences", () => {
  it("quita solo la frase con la cifra dudosa", () => {
    const t = "Te recomiendo la Gamma. Con ese enganche pagarías $7,350 al mes. ¿Te gustaría probarla?";
    expect(stripUngroundedSentences(t, [735_000])).toBe("Te recomiendo la Gamma. ¿Te gustaría probarla?");
  });
  it("sin cifras dudosas deja el texto igual", () => {
    expect(stripUngroundedSentences("Hola", [])).toBe("Hola");
  });
});

describe("referencias con acento", () => {
  it("«¿Cuál de estos te interesa más?» sin fichas cuenta como anuncio vacío", () => {
    expect(announcesContent("¡Hola! ¿Cuál de estos te interesa más?")).toBe(true);
  });
});

import { matchCatalogByWords } from "@/lib/catalog-match";

describe("matchCatalogByWords", () => {
  const items = [
    { id: "a", name: "Paquete Alfa Todo Incluido", category: "Nacional - Línea 1", attributes: { destino: "Ciudad B, Estado B" } },
    { id: "b", name: "Plan Beta - Aventura", category: "Nacional - Línea 2", attributes: {} },
    { id: "c", name: "Plan Gamma - Aventura Cultural", category: "Internacional - Línea 3", attributes: {} },
  ];
  it("elige los que encajan con lo que pidió", () => {
    expect(matchCatalogByWords(items, ["quiero algo de aventura para mi equipo"]).map((i) => i.id)).toEqual(["b", "c"]);
  });
  it("sin palabras con contenido no devuelve nada", () => {
    expect(matchCatalogByWords(items, ["hola, buenas tardes"])).toEqual([]);
  });
});

describe("«¿Cuál te interesa más?»", () => {
  it("sin opciones mostradas cuenta como referencia vacía", () => {
    expect(announcesContent("¡Hola! ¿Cuál te interesa más o tienes alguna pregunta específica?")).toBe(true);
    expect(announcesContent("¿Cuántos van y en qué fechas?")).toBe(false);
  });
});

import { refsMatchingNamedItems } from "@/lib/catalog-match";

describe("refsMatchingNamedItems", () => {
  const cat = [
    { id: "c1", name: "Curso de Impresión 3D básico" },
    { id: "c2", name: "Curso de Electrónica básica" },
    { id: "c3", name: "Curso de PLC nivel básico" },
  ];
  it("descarta fichas de artículos que el texto no nombra cuando nombra otros", () => {
    const text = "No tenemos soldadura, pero te ofrezco el Curso de Electrónica básica y el Curso de PLC nivel básico.";
    expect(refsMatchingNamedItems(text, ["c1", "c2"], cat)).toEqual(["c2"]);
  });
  it("sin nombres en el texto deja las referencias como están", () => {
    expect(refsMatchingNamedItems("Te comparto estas opciones", ["c1"], cat)).toEqual(["c1"]);
  });
  it("conserva referencias que no son del catálogo (Conocimiento)", () => {
    expect(refsMatchingNamedItems("Mira el Curso de Electrónica básica", ["kb1", "c1"], cat)).toEqual(["kb1"]);
  });
});

import { namedCatalogItems } from "@/lib/catalog-match";

describe("namedCatalogItems (nombres abreviados)", () => {
  const cat = [
    { id: "c1", name: "Curso de Impresión 3D básico" },
    { id: "c2", name: "Curso de Electrónica básica" },
    { id: "c3", name: "Curso de PLC nivel básico" },
    { id: "c4", name: "Curso de Automatización industrial (PLC + sensores)" },
  ];
  it("reconoce el nombre abreviado sin contar la palabra que todos comparten", () => {
    const text = "Ese curso no lo tenemos. Pero podemos ofrecerte cursos como Electrónica básica (20 horas) o Automatización industrial (40 horas).";
    expect(namedCatalogItems(text, cat).map((i) => i.id)).toEqual(["c2", "c4"]);
  });
  it("una palabra suelta como «curso» no nombra nada", () => {
    expect(namedCatalogItems("Tenemos varios cursos para ti", cat)).toEqual([]);
  });
});

import { isBareRefusal } from "@/lib/announce-guard";

describe("isBareRefusal", () => {
  it("negativa sin alternativas", () => {
    expect(isBareRefusal("Ese curso no lo tenemos.", false)).toBe(true);
    expect(isBareRefusal("Por ahora no contamos con ese modelo.", false)).toBe(true);
  });
  it("con alternativas nombradas no es una negativa pelada", () => {
    expect(isBareRefusal("No lo tenemos, pero sí el Curso de PLC.", true)).toBe(false);
  });
  it("una respuesta normal no lo es", () => {
    expect(isBareRefusal("Claro, aquí tienes el precio.", false)).toBe(false);
  });
});
