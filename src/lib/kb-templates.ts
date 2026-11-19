/**
 * Plantillas para el Conocimiento del agente: en vez de una hoja en blanco, el negocio llena los datos de un artículo,
 * de un lugar o de una persona del equipo y se guarda como una pregunta/respuesta normal.
 */
export type KbTemplate = {
  id: "articulo" | "ubicacion" | "persona";
  label: string;
  /** Texto que se pone en «Pregunta»; los corchetes marcan lo que hay que reemplazar. */
  question: string;
  /** Campos que se piden, uno por línea («Etiqueta: valor»). */
  fields: string[];
};

export const KB_TEMPLATES: readonly KbTemplate[] = [
  {
    id: "articulo",
    label: "Artículo / servicio",
    question: "Información de [nombre del artículo o servicio]",
    fields: [
      "Qué es",
      "Precio",
      "Incluye",
      "No incluye",
      "Duración o tiempo de entrega",
      "Disponibilidad",
      "Garantía",
      "Requisitos",
      "Cómo se contrata o se compra",
    ],
  },
  {
    id: "ubicacion",
    label: "Ubicación",
    question: "Información de [nombre del lugar o sucursal]",
    fields: [
      "Dirección",
      "Referencias",
      "Cómo llegar",
      "Horario",
      "Teléfono",
      "Estacionamiento",
      "Enlace del mapa",
      "Qué se atiende ahí",
    ],
  },
  {
    id: "persona",
    label: "Persona del equipo",
    question: "Información de [nombre de la persona]",
    fields: [
      "Puesto",
      "Especialidad",
      "Qué atiende",
      "Horario",
      "Idiomas",
      "Cómo agendar con esta persona",
      "Experiencia o certificaciones",
    ],
  },
];

/** El texto inicial de la respuesta: una línea por campo, con el valor en blanco. */
export function templateAnswer(t: KbTemplate): string {
  return t.fields.map((f) => `${f}: `).join("\n");
}

/** Quita las líneas de la plantilla que quedaron sin llenar («Garantía: »). El resto del texto no se toca. */
export function cleanTemplateAnswer(answer: string, t: KbTemplate): string {
  const labels = new Set(t.fields.map((f) => f.toLowerCase()));
  return answer
    .split("\n")
    .filter((line) => {
      const m = /^([^:]{1,60}):\s*$/.exec(line.trim());
      return !(m && labels.has((m[1] ?? "").trim().toLowerCase()));
    })
    .join("\n")
    .trim();
}

/** ¿Quedó un [marcador] sin reemplazar en el texto? */
export function hasPlaceholder(text: string): boolean {
  return /\[[^\]]+\]/.test(text);
}
