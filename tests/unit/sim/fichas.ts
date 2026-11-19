/**
 * Fichas de negocios FICTICIOS (`tests/fixtures/negocios-ficticios.json`): un negocio por giro con horario, conocimiento,
 * catálogo y preguntas de prueba. Todo inventado (nombres, direcciones, precios): sirve para probar al agente con
 * cualquier tipo de negocio sin tocar datos reales. El JSON es plano a propósito: también se puede copiar a mano al
 * Conocimiento/Catálogo de una organización de prueba.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { createSim } from "./harness";

export type PreguntaFicha = {
  texto: string;
  /** responder = el dato está en la ficha · no_inventar = NO está (debe consultar, no afirmar) · escalar = pide o necesita una persona. */
  debe: "responder" | "no_inventar" | "escalar";
  /** Texto que la respuesta correcta debe contener (solo en `responder`). */
  datoEsperado?: string;
};

export type Ficha = {
  id: string;
  /** Id de giro del CRM (`lib/business-types`). */
  giro: string;
  /** Plantilla de agente del giro, o null = la genérica. */
  plantilla: string | null;
  negocio: string;
  ciudad: string;
  horario: string;
  ubicacion: string;
  kb: { p: string; r: string }[];
  /** Precio en PESOS (se guarda en centavos). */
  catalogo: { kind: string; nombre: string; descripcion: string; precio: number }[];
  preguntas: PreguntaFicha[];
};

export function cargarFichas(): Ficha[] {
  const file = path.resolve(import.meta.dirname, "../../fixtures/negocios-ficticios.json");
  return JSON.parse(readFileSync(file, "utf8")) as Ficha[];
}

/** Todo el texto de la ficha (conocimiento, catálogo, horario y ubicación), para buscar en él. */
export function textoDeFicha(f: Ficha): string {
  return [
    f.negocio,
    f.horario,
    f.ubicacion,
    ...f.kb.flatMap((k) => [k.p, k.r]),
    ...f.catalogo.flatMap((c) => [c.nombre, c.descripcion, String(c.precio)]),
  ].join("\n");
}

/** Carga la ficha en un negocio simulado: conocimiento (Q&A), horario y ubicación como respuestas, y catálogo. */
export async function sembrarFicha(sim: Awaited<ReturnType<typeof createSim>>, f: Ficha) {
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const qa = [
    ...f.kb,
    { p: "¿Cuál es el horario de atención?", r: f.horario },
    { p: "¿Dónde están ubicados?", r: `${f.ubicacion} (${f.ciudad})` },
  ];
  await sim.db.insert(schema.kbEntry).values(
    qa.map((k) => ({ id: newId("kbEntry"), organizationId: sim.organizationId, kind: "qa", question: k.p, answer: k.r })) as never
  );
  await sim.db.insert(schema.catalogItem).values(
    f.catalogo.map((c) => ({
      id: newId("catalogItem"),
      organizationId: sim.organizationId,
      kind: c.kind,
      name: c.nombre,
      description: c.descripcion,
      priceCents: Math.round(c.precio * 100),
    })) as never
  );
}
