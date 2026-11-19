import {
  f,
  toolUtility,
  type BusinessType,
  type Utility,
  type UtilityIcon,
} from "@/lib/business-type-kit";
import { EXTRA_BUSINESS_TYPES } from "@/lib/business-types-extra";
import { withPlus } from "@/lib/business-types-plus";
import type { ToolId } from "@/lib/utility-tools";

export type { BusinessType, Utility, UtilityIcon };

/**
 * Giro del negocio (se elige en Negocio → Marca). Es del NEGOCIO, no de un agente, y OPCIONAL (NULL = genérico). Lo único
 * que desencadena es la sección UTILIDADES del menú (herramientas propias del giro: historial clínico, odontograma,
 * calculadoras…): formatos de Informes ya armados (se llenan por contacto, se descargan en PDF) y calculadoras.
 * NADA MÁS: es una ayuda de productividad. El giro NO pre-llena el prompt del agente ni cambia sus textos, el pipeline
 * ni ningún valor de partida; el núcleo no importa este registro (ver `tests/unit/neutralidad-giro.test.ts`).
 *
 * Aquí viven los 10 giros de siempre; el resto está en `business-types-extra.ts`. Agregar un giro o una utilidad =
 * una entrada. Los ids son estables (se guardan en la organización).
 */

const BASE_TYPES: BusinessType[] = [
  {
    id: "salud",
    label: "Salud",
    examples: "Consultorio médico, clínica, dental, psicología, nutrición",
    utilities: [
      {
        id: "historial-clinico",
        name: "Historial clínico",
        description: "Motivo de consulta, antecedentes, exploración, diagnóstico y plan de cada paciente.",
        icon: "stethoscope",
        fields: [
          f.fecha("Fecha de la consulta"),
          f.t("motivo", "Motivo de consulta", true),
          f.h("h1", "Antecedentes"),
          f.l("antecedentes", "Antecedentes personales y familiares"),
          f.t("alergias", "Alergias"),
          f.t("medicamentos", "Medicamentos que toma actualmente"),
          f.h("h2", "Consulta"),
          f.l("exploracion", "Exploración / hallazgos"),
          f.l("diagnostico", "Diagnóstico", true),
          f.l("plan", "Plan de tratamiento"),
          f.d("proxima", "Próxima cita o revisión"),
          f.c("consentimiento", "El paciente firmó consentimiento informado"),
        ],
      },
      {
        id: "receta",
        name: "Receta",
        description: "Medicamentos e indicaciones para entregar al paciente en PDF.",
        icon: "pill",
        fields: [
          f.fecha("Fecha de la receta"),
          f.t("diagnostico", "Diagnóstico"),
          f.l("medicamentos", "Medicamentos (nombre, dosis, frecuencia y duración)", true),
          f.l("indicaciones", "Indicaciones generales"),
          f.t("medico", "Profesional que prescribe", true),
          f.t("cedula", "Cédula profesional"),
          f.d("vigencia", "Vigente hasta"),
        ],
      },
      {
        id: "plan-tratamiento",
        name: "Plan de tratamiento",
        description: "Tratamientos propuestos, sesiones y costo estimado.",
        icon: "clipboard",
        fields: [
          f.fecha("Fecha del plan"),
          f.l("tratamientos", "Tratamientos propuestos", true),
          f.n("sesiones", "Número de sesiones estimadas"),
          f.n("costo", "Costo estimado (MXN)"),
          f.s("estado", "Estado", ["Propuesto", "Aceptado", "En curso", "Terminado"], true),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },
  {
    id: "belleza",
    label: "Belleza y bienestar",
    examples: "Estética, spa, barbería, uñas, masajes, cejas y pestañas",
    utilities: [
      {
        id: "ficha-cliente",
        name: "Ficha del cliente",
        description: "Tipo de piel o cabello, alergias, preferencias y observaciones.",
        icon: "clipboard",
        fields: [
          f.fecha("Fecha de apertura"),
          f.t("tipo", "Tipo de piel o cabello"),
          f.t("alergias", "Alergias o sensibilidades"),
          f.l("preferencias", "Preferencias y gustos"),
          f.l("observaciones", "Observaciones"),
          f.c("consentimiento", "Firmó consentimiento para el servicio"),
        ],
      },
      {
        id: "historial-servicios",
        name: "Historial de servicios",
        description: "Qué se le hizo, con qué productos y cuándo le toca volver.",
        icon: "scissors",
        fields: [
          f.fecha("Fecha del servicio"),
          f.t("servicio", "Servicio realizado", true),
          f.l("productos", "Productos o fórmula utilizados"),
          f.l("resultado", "Resultado y observaciones"),
          f.l("recomendaciones", "Recomendaciones para la casa"),
          f.d("proxima", "Próxima visita sugerida"),
        ],
      },
    ],
  },
  {
    id: "fitness",
    label: "Gimnasio y entrenamiento",
    examples: "Gimnasio, crossfit, yoga, entrenador personal, academia deportiva",
    utilities: [
      {
        id: "rutina",
        name: "Rutina de entrenamiento",
        description: "Objetivo, ejercicios, series y repeticiones de cada socio.",
        icon: "dumbbell",
        fields: [
          f.fecha("Fecha de inicio"),
          f.s("objetivo", "Objetivo", ["Bajar de peso", "Ganar músculo", "Resistencia", "Salud general", "Rehabilitación"], true),
          f.s("nivel", "Nivel", ["Principiante", "Intermedio", "Avanzado"], true),
          f.n("dias", "Días por semana"),
          f.l("ejercicios", "Ejercicios (series × repeticiones)", true),
          f.l("notas", "Notas y lesiones a considerar"),
          f.d("revision", "Fecha de revisión"),
        ],
      },
      {
        id: "mediciones",
        name: "Mediciones y progreso",
        description: "Peso, medidas y avances para comparar mes a mes.",
        icon: "ruler",
        fields: [
          f.fecha("Fecha de la medición"),
          f.n("peso", "Peso (kg)"),
          f.n("grasa", "% de grasa corporal"),
          f.n("cintura", "Cintura (cm)"),
          f.n("cadera", "Cadera (cm)"),
          f.n("pecho", "Pecho (cm)"),
          f.l("notas", "Observaciones"),
        ],
      },
    ],
  },
  {
    id: "restaurante",
    label: "Restaurantes y alimentos",
    examples: "Restaurante, cafetería, taquería, pastelería, comida a domicilio",
    utilities: [
      {
        id: "reservacion",
        name: "Reservación",
        description: "Mesa, personas, ocasión y alergias de cada reservación.",
        icon: "calendar",
        fields: [
          f.d("fecha", "Fecha", true),
          f.t("hora", "Hora", true),
          f.n("personas", "Número de personas", true),
          f.s("ocasion", "Ocasión", ["Comida casual", "Cumpleaños", "Aniversario", "Negocios", "Otra"]),
          f.t("alergias", "Alergias o restricciones"),
          f.t("mesa", "Mesa o zona"),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "pedido-especial",
        name: "Pedido especial o evento",
        description: "Pedidos grandes, pasteles y eventos con anticipo y entrega.",
        icon: "utensils",
        fields: [
          f.d("entrega", "Fecha de entrega o evento", true),
          f.l("platillos", "Platillos o productos", true),
          f.n("personas", "Para cuántas personas"),
          f.n("total", "Total (MXN)"),
          f.n("anticipo", "Anticipo recibido (MXN)"),
          f.s("tipo", "Entrega", ["Recoger en sucursal", "Envío a domicilio", "En el evento"], true),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },
  {
    id: "inmobiliaria",
    label: "Inmobiliaria",
    examples: "Venta y renta de casas, departamentos, terrenos, desarrollos",
    utilities: [
      {
        id: "busqueda",
        name: "Búsqueda del cliente",
        description: "Qué busca, presupuesto y zona, para ofrecerle lo que sí le sirve.",
        icon: "key",
        fields: [
          f.fecha("Fecha"),
          f.s("operacion", "Operación", ["Compra", "Renta", "Inversión"], true),
          f.s("tipo", "Tipo de propiedad", ["Casa", "Departamento", "Terreno", "Local", "Oficina", "Bodega"], true),
          f.t("zona", "Zona o colonias de interés", true),
          f.n("presupuesto_min", "Presupuesto mínimo (MXN)"),
          f.n("presupuesto_max", "Presupuesto máximo (MXN)"),
          f.n("recamaras", "Recámaras"),
          f.l("notas", "Otras necesidades"),
        ],
      },
      {
        id: "visita",
        name: "Visita a propiedad",
        description: "Qué propiedad vio, qué opinó y cuál es el siguiente paso.",
        icon: "home",
        fields: [
          f.fecha("Fecha de la visita"),
          f.t("propiedad", "Propiedad (dirección o clave)", true),
          f.s("interes", "Interés del cliente", ["Alto", "Medio", "Bajo"], true),
          f.l("comentarios", "Comentarios del cliente"),
          f.s("siguiente", "Siguiente paso", ["Segunda visita", "Enviar propuesta", "Negociar", "Descartada"], true),
        ],
      },
    ],
  },
  {
    id: "automotriz",
    label: "Automotriz",
    examples: "Agencia de autos, seminuevos, taller mecánico, refacciones, autolavado",
    utilities: [
      {
        id: "ficha-vehiculo",
        name: "Ficha del vehículo",
        description: "Datos del auto de cada cliente: marca, modelo, placas y kilometraje.",
        icon: "car",
        fields: [
          f.fecha("Fecha de registro"),
          f.t("marca", "Marca", true),
          f.t("modelo", "Modelo", true),
          f.n("anio", "Año"),
          f.t("placas", "Placas"),
          f.t("vin", "Número de serie (VIN)"),
          f.n("km", "Kilometraje"),
          f.t("color", "Color"),
        ],
      },
      {
        id: "orden-servicio",
        name: "Orden de servicio",
        description: "Falla reportada, trabajo realizado, refacciones y costo.",
        icon: "wrench",
        fields: [
          f.fecha("Fecha de ingreso"),
          f.t("vehiculo", "Vehículo (marca, modelo, placas)", true),
          f.l("falla", "Falla reportada por el cliente", true),
          f.l("trabajo", "Trabajo realizado"),
          f.l("refacciones", "Refacciones utilizadas"),
          f.n("costo", "Costo total (MXN)"),
          f.n("proximo_km", "Próximo servicio (km)"),
          f.s("estado", "Estado", ["Recibido", "En proceso", "Listo para entrega", "Entregado"], true),
        ],
      },
    ],
  },
  {
    id: "educacion",
    label: "Educación y cursos",
    examples: "Academia, escuela de idiomas, cursos, tutorías, capacitación",
    utilities: [
      {
        id: "expediente-alumno",
        name: "Expediente del alumno",
        description: "Curso, nivel, tutor y datos para dar seguimiento a cada alumno.",
        icon: "graduation",
        fields: [
          f.fecha("Fecha de inscripción"),
          f.t("curso", "Curso o programa", true),
          f.t("nivel", "Nivel o grupo"),
          f.t("tutor", "Madre, padre o tutor (si aplica)"),
          f.t("contacto", "Teléfono de contacto del tutor"),
          f.l("observaciones", "Observaciones"),
        ],
      },
      {
        id: "seguimiento-academico",
        name: "Seguimiento académico",
        description: "Avance, tareas y observaciones de cada sesión o periodo.",
        icon: "book",
        fields: [
          f.fecha("Fecha"),
          f.t("tema", "Tema o unidad", true),
          f.s("avance", "Avance", ["Excelente", "Bueno", "Regular", "Necesita refuerzo"], true),
          f.l("tarea", "Tarea o práctica asignada"),
          f.l("observaciones", "Observaciones"),
        ],
      },
    ],
  },
  {
    id: "comercio",
    label: "Tienda y comercio",
    examples: "Tienda física o en línea, boutique, ferretería, regalos, distribuidora",
    utilities: [
      {
        id: "pedido",
        name: "Pedido o apartado",
        description: "Productos, anticipo y forma de entrega de cada pedido.",
        icon: "bag",
        fields: [
          f.fecha("Fecha del pedido"),
          f.l("productos", "Productos y cantidades", true),
          f.n("total", "Total (MXN)", true),
          f.n("anticipo", "Anticipo recibido (MXN)"),
          f.s("entrega", "Entrega", ["Recoger en tienda", "Envío a domicilio", "Paquetería"], true),
          f.l("direccion", "Dirección o datos de envío"),
          f.s("estado", "Estado", ["Apartado", "Pagado", "En preparación", "Enviado", "Entregado"], true),
        ],
      },
      {
        id: "garantia",
        name: "Garantía y devolución",
        description: "Motivo, producto y resolución de garantías y devoluciones.",
        icon: "package",
        fields: [
          f.fecha("Fecha de la solicitud"),
          f.t("producto", "Producto", true),
          f.d("compra", "Fecha de compra"),
          f.t("folio", "Folio o ticket de compra"),
          f.l("motivo", "Motivo", true),
          f.s("resolucion", "Resolución", ["Pendiente", "Cambio", "Reembolso", "Reparación", "No procede"], true),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },
  {
    id: "profesional",
    label: "Servicios profesionales",
    examples: "Despacho legal o contable, consultoría, notaría, arquitectura, agencia",
    utilities: [
      {
        id: "expediente-caso",
        name: "Expediente del caso",
        description: "Asunto, estatus y siguiente actuación de cada cliente o caso.",
        icon: "briefcase",
        fields: [
          f.fecha("Fecha de apertura"),
          f.t("asunto", "Asunto o servicio", true),
          f.s("estatus", "Estatus", ["Abierto", "En trámite", "En espera de documentos", "Cerrado"], true),
          f.l("documentos", "Documentos recibidos y pendientes"),
          f.l("actuaciones", "Actuaciones y avances"),
          f.d("siguiente", "Fecha de la siguiente actuación"),
        ],
      },
      {
        id: "minuta",
        name: "Minuta de reunión",
        description: "Acuerdos y pendientes de cada reunión con el cliente.",
        icon: "file",
        fields: [
          f.fecha("Fecha de la reunión"),
          f.t("asistentes", "Asistentes", true),
          f.l("acuerdos", "Acuerdos", true),
          f.l("pendientes", "Pendientes y responsables"),
          f.d("proxima", "Próxima reunión"),
        ],
      },
    ],
  },
  {
    id: "turismo",
    label: "Hotelería, turismo y eventos",
    examples: "Hotel, hostal, agencia de viajes, salón de eventos, tours",
    utilities: [
      {
        id: "reserva",
        name: "Reserva",
        description: "Llegada, salida, huéspedes y peticiones especiales.",
        icon: "bed",
        fields: [
          f.d("llegada", "Llegada", true),
          f.d("salida", "Salida", true),
          f.n("huespedes", "Huéspedes", true),
          f.t("habitacion", "Habitación o paquete"),
          f.n("anticipo", "Anticipo recibido (MXN)"),
          f.l("peticiones", "Peticiones especiales"),
        ],
      },
      {
        id: "evento",
        name: "Ficha de evento",
        description: "Fecha, invitados, lugar y proveedores de cada evento.",
        icon: "party",
        fields: [
          f.d("fecha", "Fecha del evento", true),
          f.s("tipo", "Tipo de evento", ["Boda", "XV años", "Cumpleaños", "Corporativo", "Otro"], true),
          f.n("invitados", "Número de invitados"),
          f.t("lugar", "Lugar o salón"),
          f.l("proveedores", "Proveedores y servicios contratados"),
          f.n("presupuesto", "Presupuesto (MXN)"),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },
];

/** Calculadoras que también les sirven a los giros de siempre (se suman al final de sus utilidades). */
const BASE_TOOLS: Record<string, ToolId[]> = {
  salud: ["imc"],
  fitness: ["imc", "calorias"],
  restaurante: ["receta-costo"],
  inmobiliaria: ["hipoteca"],
  automotriz: ["margen", "credito"],
  comercio: ["margen", "iva"],
  profesional: ["iva", "cotizador-servicio"],
  turismo: ["hospedaje"],
};

/** Los giros tal como se definieron: primero los de siempre (con sus calculadoras) y luego los extra. */
const DEFINED_TYPES: BusinessType[] = [
  ...BASE_TYPES.map((b) => ({
    ...b,
    utilities: [...b.utilities, ...(BASE_TOOLS[b.id] ?? []).map((id) => toolUtility(id))],
  })),
  ...EXTRA_BUSINESS_TYPES,
];

/** Todos los giros, con los 10 principales ya completos (campos extra, formatos nuevos y utilidades prestadas: ver `business-types-plus.ts`). */
export const BUSINESS_TYPES: BusinessType[] = DEFINED_TYPES.map((b) => withPlus(b, DEFINED_TYPES));

/**
 * Los 10 giros principales, en orden: venta de agentes de IA, doctores y psicólogos, dentistas, venta de casas, venta de
 * autos, agencias de viajes, venta de cursos, salón y barbería, taller y tienda. El administrador los muestra primero y con
 * este nombre más general; el resto de los giros siguen disponibles. Solo es PRESENTACIÓN: los ids son los de siempre (se
 * guardan en la organización) y el núcleo no lo usa. Todos son lo mismo para el CRM: vender productos o servicios y agendar
 * con uno o varios especialistas.
 */
export const FEATURED_BUSINESS_TYPES: readonly { id: string; label: string }[] = [
  { id: "agentes_ia", label: "Venta de agentes de IA" },
  { id: "salud", label: "Doctores y psicólogos" },
  { id: "dentista", label: "Dentistas y clínicas dentales" },
  { id: "inmobiliaria", label: "Venta de casas" },
  { id: "automotriz", label: "Venta de autos" },
  { id: "turismo", label: "Agencias de viajes" },
  { id: "educacion", label: "Venta de cursos" },
  { id: "belleza", label: "Salón y barbería" },
  { id: "taller_mecanico", label: "Taller y servicios técnicos" },
  { id: "comercio", label: "Tienda de productos" },
];

export function businessTypeById(id: string | null | undefined): BusinessType | null {
  return BUSINESS_TYPES.find((b) => b.id === id) ?? null;
}

export function isBusinessTypeId(id: unknown): id is string {
  return typeof id === "string" && BUSINESS_TYPES.some((b) => b.id === id);
}

/**
 * Giros que ESTA instancia ofrece, de la variable `VERTICALS_ENABLED` (ids separados por coma, p. ej. «dentista,salud»).
 * Sirve para una instancia dedicada a un cliente: solo ofrece los giros que le corresponden. Sin la variable (o sin
 * ningún id válido) = los 10 principales de siempre (`null`). Solo restringe lo que se ASIGNA: los negocios que ya
 * tienen otro giro guardado lo conservan. Pura: el servidor le pasa `process.env` (`server/business-type.ts`).
 */
export function parseEnabledVerticals(raw: string | null | undefined): readonly string[] | null {
  if (!raw) return null;
  const featured = new Set(FEATURED_BUSINESS_TYPES.map((f) => f.id));
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter((s) => featured.has(s)))];
  return ids.length > 0 ? ids : null;
}

/** Los giros principales que esta instancia ofrece, en su orden de siempre. `enabled` null = todos. */
export function featuredBusinessTypes(enabled?: readonly string[] | null): readonly { id: string; label: string }[] {
  return enabled ? FEATURED_BUSINESS_TYPES.filter((f) => enabled.includes(f.id)) : FEATURED_BUSINESS_TYPES;
}

/**
 * ¿Se puede ASIGNAR este giro hoy? Solo los 10 principales (o, en una instancia con `VERTICALS_ENABLED`, los de esa lista). Los demás giros siguen definidos únicamente para los negocios
 * que ya tienen uno guardado (si se borraran, perderían sus Utilidades): se leen y se conservan, pero no se ofrecen ni se
 * asignan a nadie nuevo. Es la regla de los selectores y de las rutas del administrador.
 */
export function isSelectableBusinessType(id: unknown, enabled?: readonly string[] | null): id is string {
  return typeof id === "string" && featuredBusinessTypes(enabled).some((f) => f.id === id);
}

/** Utilidades del giro (vacío si no hay giro elegido o es desconocido). */
export function utilitiesFor(id: string | null | undefined): Utility[] {
  return businessTypeById(id)?.utilities ?? [];
}

export function utilityOf(typeId: string | null | undefined, utilityId: string): Utility | null {
  return utilitiesFor(typeId).find((u) => u.id === utilityId) ?? null;
}
