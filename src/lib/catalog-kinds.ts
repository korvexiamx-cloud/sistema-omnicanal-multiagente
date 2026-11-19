/**
 * Secciones del catálogo y los campos propios de cada una. Una sola fuente
 * para el formulario (`catalog-client.tsx`), la validación de las rutas, la
 * ficha de WhatsApp (`server/catalog/caption.ts`) y el prompt del agente.
 * Los campos se guardan libres en `catalog_item.attributes` (jsonb): agregar
 * una sección o un campo aquí no requiere migración.
 *
 * Las secciones son «distintas formas de vender» (producto, vehículo, inmueble,
 * viaje, curso, evento…) y están disponibles para TODO negocio; ninguna se ata
 * a un giro. Este registro es el ÚNICO lugar con vocabulario propio de cada
 * sección: el resto del código lo recorre de forma genérica (sin `switch` por
 * sección). Un artículo guardado con una sección que no existe se ve y se envía
 * como «Otro», y sus campos propios salen como campos libres.
 */
export const CATALOG_KINDS = [
  "producto",
  "servicio",
  "vehiculo",
  "inmueble",
  "viaje",
  "plataforma",
  "dispositivo",
  "curso",
  "evento",
  "suscripcion",
  "alimento",
  "hospedaje",
  "financiero",
  "salud",
  "flores",
  "belleza",
  "mascotas",
  "automotriz",
  "construccion",
  "otro",
] as const;

export type CatalogKind = (typeof CATALOG_KINDS)[number];

/**
 * Tipo de control y de formato de un campo propio. Se declara UNA vez, aquí, y el resto del código (formulario,
 * validación de las rutas, ficha y prompt) lo recorre de forma genérica con `lib/catalog-attr.ts`: nunca un `switch`
 * por sección ni por clave. Sin `type` el campo es texto.
 *
 * Formato guardado (todo sigue siendo `Record<string, string>` en `catalog_item.attributes`):
 *  - date `2026-12-15` · datetime `2026-12-15T20:00` (hora de pared del negocio) · time `20:00`
 *  - timerange `09:00-18:00` · schedule `Lun, Mar, Mié 09:00-18:00`
 *  - number/integer/percent/year/duration `85 m²` · `5 noches` · `15 %` · `2022` (con `range`: `6-36 meses`)
 *  - money `1500.00 MXN` (con `range`: `5000.00-100000.00 MXN`) · dimensions `30 x 20 x 10 cm`
 *  - select `Opción` · multiselect/chips `Uno; Dos; Tres` (separador «; ») · boolean `Sí` / `No`
 *  - con `detail`: el valor y, tras «: », una nota libre (`Sí: con costo extra`).
 */
export type FieldType =
  | "text"
  | "longtext"
  | "date"
  | "datetime"
  | "time"
  | "timerange"
  | "schedule"
  | "number"
  | "integer"
  | "money"
  | "percent"
  | "year"
  | "duration"
  | "dimensions"
  | "select"
  | "multiselect"
  | "chips"
  | "boolean"
  | "url"
  | "phone"
  | "email"
  | "place";

export type CatalogField = {
  key: string;
  label: string;
  emoji: string;
  placeholder?: string;
  /** Tipo de control; por omisión `text`. */
  type?: FieldType;
  /** number/integer/percent/duration/dimensions: unidades elegibles (la primera es la de partida; una sola = fija). */
  units?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  /** select/multiselect: lista cerrada · chips/text: sugerencias (se puede escribir otra). */
  options?: readonly string[];
  /** Clave de otro campo de fecha/hora de la misma sección que este NO puede anteceder. */
  after?: string;
  /** date/datetime: `item` = si ya pasó, el artículo no está vigente; `field` = solo ese dato venció. */
  expires?: "item" | "field";
  /** Admite una nota libre junto al valor (boolean, select, money, duration, percent, integer). */
  detail?: boolean;
  /** number/money/year/duration/percent: acepta «desde – hasta». */
  range?: boolean;
};

const UNITS_LENGTH = ["cm", "m", "mm", "in"] as const;
const UNITS_DIST = ["km", "mi"] as const;
const UNITS_AREA = ["m²", "ft²", "ha"] as const;
const UNITS_WEIGHT = ["kg", "g", "lb"] as const;
const UNITS_STORAGE = ["GB", "TB", "MB"] as const;
const GARANTIA_UNITS = ["días", "semanas", "meses", "años"] as const;
const SPAN_UNITS = ["minutos", "horas", "días", "semanas", "meses"] as const;
const TRIP_UNITS = ["días", "noches", "semanas"] as const;
const CONDICIONES = ["Nuevo", "Seminuevo", "Reacondicionado", "Usado"] as const;
const MODALIDADES = ["Presencial", "En línea", "Mixta"] as const;
const NIVELES = ["Básico", "Intermedio", "Avanzado", "Todos los niveles"] as const;
const DISPONIBILIDADES = ["Inmediata", "Bajo pedido", "Preventa", "Por temporada", "Con cita previa"] as const;
const ENVIOS = ["Envío gratis", "Envío con costo", "Recoger en tienda", "Envío o recoger"] as const;
const PERIODOS = ["Mensual", "Trimestral", "Semestral", "Anual", "Pago único"] as const;
const PERIODOS_COBRO = ["Semanal", "Quincenal", "Mensual", "Bimestral", "Trimestral", "Semestral", "Anual"] as const;
const IDIOMAS = ["Español", "Inglés", "Francés", "Portugués", "Alemán", "Italiano"] as const;
const COLORES = ["Negro", "Blanco", "Gris", "Rojo", "Azul", "Verde", "Amarillo", "Rosa", "Morado", "Naranja", "Café", "Dorado", "Plateado", "Multicolor"] as const;

export const CATALOG_KIND_META: Record<
  CatalogKind,
  {
    label: string;
    singular: string;
    emoji: string;
    description: string;
    fields: CatalogField[];
    /** Unidades en que se cobra el precio; la primera es la sugerida. Vacío = precio total, sin unidad. */
    priceUnits: string[];
  }
> = {
  producto: {
    priceUnits: ["por pieza", "por caja", "por kilo", "por metro"],
    label: "Productos",
    singular: "Producto",
    emoji: "📦",
    description: "Venta de productos físicos con variantes, stock y promociones.",
    fields: [
      { key: "marca", label: "Marca", emoji: "🏷️", placeholder: "p. ej. Marca A" },
      { key: "modelo", label: "Modelo", emoji: "🔖", placeholder: "p. ej. Modelo 100" },
      { key: "sku", label: "SKU / código", emoji: "🔢", placeholder: "p. ej. PRD-001" },
      { key: "presentacion", label: "Presentación", emoji: "📦", placeholder: "p. ej. Caja de 12 piezas" },
      { key: "medida", label: "Medidas (largo × ancho × alto)", emoji: "📐", type: "dimensions", units: UNITS_LENGTH },
      { key: "peso", label: "Peso", emoji: "⚖️", type: "number", units: UNITS_WEIGHT, min: 0, max: 100000, step: 0.01 },
      { key: "color", label: "Color / variantes", emoji: "🎨", placeholder: "p. ej. Negro", type: "chips", options: COLORES },
      { key: "material", label: "Material", emoji: "🧵", placeholder: "p. ej. Algodón 100%" },
      { key: "condicion", label: "Condición", emoji: "✨", type: "select", options: CONDICIONES },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "disponibilidad", label: "Disponibilidad", emoji: "📅", type: "select", options: DISPONIBILIDADES, detail: true },
      { key: "envio", label: "Envío / entrega", emoji: "🚚", type: "select", options: ENVIOS, detail: true },
      { key: "devoluciones", label: "Cambios y devoluciones", emoji: "↩️", type: "boolean", detail: true },
      { key: "etiquetas", label: "Palabras clave", emoji: "🔎", placeholder: "p. ej. regalo, oferta, temporada", type: "chips" },
      { key: "valido_hasta", label: "Promoción válida hasta", emoji: "⏳", type: "date", expires: "field" },
    ],
  },
  servicio: {
    priceUnits: ["por servicio", "por hora", "por sesión", "por persona"],
    label: "Servicios",
    singular: "Servicio",
    emoji: "🔧",
    description: "Servicios con duración, modalidad y cobertura.",
    fields: [
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: SPAN_UNITS },
      { key: "modalidad", label: "Modalidad", emoji: "📍", type: "select", options: MODALIDADES },
      { key: "cobertura", label: "Cobertura (ciudad o zona)", emoji: "🌎", placeholder: "p. ej. Tu ciudad y alrededores", type: "place" },
      { key: "horario", label: "Horario de atención", emoji: "🕒", type: "schedule" },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Materiales y revisión", type: "chips" },
      { key: "no_incluye", label: "No incluye", emoji: "🚫", placeholder: "p. ej. Costos que se cobran aparte", type: "chips" },
      { key: "requisitos", label: "Requisitos", emoji: "📋", placeholder: "p. ej. Traer identificación", type: "chips" },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "disponibilidad", label: "Disponibilidad", emoji: "📅", type: "select", options: DISPONIBILIDADES, detail: true },
      { key: "profesional", label: "Quién lo realiza", emoji: "🧑‍🔧", placeholder: "p. ej. Personal certificado" },
      { key: "domicilio", label: "A domicilio", emoji: "🏠", type: "boolean", detail: true },
      { key: "costos_extra", label: "Costos adicionales", emoji: "💲", placeholder: "p. ej. Refacciones aparte", type: "longtext" },
      { key: "etiquetas", label: "Palabras clave", emoji: "🔎", placeholder: "p. ej. urgente, mantenimiento", type: "chips" },
      { key: "valido_hasta", label: "Promoción válida hasta", emoji: "⏳", type: "date", expires: "field" },
    ],
  },
  vehiculo: {
    priceUnits: [],
    label: "Vehículos",
    singular: "Vehículo",
    emoji: "🚗",
    description: "Vehículos con marca, modelo, año, kilometraje y más.",
    fields: [
      { key: "marca", label: "Marca", emoji: "🏷️", placeholder: "p. ej. Toyota" },
      { key: "modelo", label: "Modelo", emoji: "🚙", placeholder: "p. ej. Hilux" },
      { key: "anio", label: "Año", emoji: "📅", type: "year" },
      { key: "kilometraje", label: "Kilometraje", emoji: "🛣️", type: "number", units: UNITS_DIST, min: 0, max: 2000000, step: 1 },
      { key: "version", label: "Versión", emoji: "⭐", placeholder: "p. ej. SR5 4x4" },
      { key: "color", label: "Color", emoji: "🎨", placeholder: "p. ej. Blanco" },
      { key: "transmision", label: "Transmisión", emoji: "⚙️", type: "select", options: ["Automática", "Manual", "CVT", "Semiautomática"] },
      { key: "combustible", label: "Combustible", emoji: "⛽", type: "select", options: ["Gasolina", "Diésel", "Híbrido", "Eléctrico", "Gas LP / GNV"] },
      { key: "puertas", label: "Puertas", emoji: "🚪", placeholder: "p. ej. 4", type: "integer", min: 1, max: 8 },
      { key: "duenos", label: "Dueños anteriores", emoji: "👤", placeholder: "p. ej. 1 (0 si es nuevo)", type: "integer", min: 0, max: 30 },
      { key: "factura", label: "Factura / documentos", emoji: "📄", type: "select", options: ["Factura original", "Refactura", "Carta factura", "Sin factura"], detail: true },
      { key: "ubicacion", label: "Ubicación", emoji: "📍", placeholder: "p. ej. Sucursal Centro", type: "place" },
      { key: "motor", label: "Motor", emoji: "🔧", placeholder: "p. ej. 2.7 L 4 cilindros" },
      { key: "traccion", label: "Tracción", emoji: "🛞", type: "select", options: ["Delantera", "Trasera", "4x4", "Integral (AWD)"] },
      { key: "financiamiento", label: "Acepta financiamiento", emoji: "🏦", type: "boolean", detail: true },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "recibe_auto", label: "Recibe auto a cuenta", emoji: "🔁", type: "boolean", detail: true },
    ],
  },
  inmueble: {
    priceUnits: ["precio total", "por mes (renta)", "por m²"],
    label: "Inmuebles",
    singular: "Inmueble",
    emoji: "🏠",
    description: "Propiedades inmobiliarias con habitaciones, baños, área y ubicación.",
    fields: [
      { key: "operacion", label: "Operación", emoji: "🤝", type: "select", options: ["Venta", "Renta", "Venta o renta"] },
      { key: "tipo_inmueble", label: "Tipo de inmueble", emoji: "🏠", type: "select", options: ["Casa", "Departamento", "Terreno", "Local comercial", "Oficina", "Bodega"] },
      { key: "habitaciones", label: "Habitaciones", emoji: "🛏️", placeholder: "p. ej. 3", type: "integer", min: 0, max: 50 },
      { key: "banos", label: "Baños", emoji: "🛁", type: "number", units: ["baños"], min: 0, max: 50, step: 0.5 },
      { key: "estacionamientos", label: "Estacionamientos", emoji: "🚘", placeholder: "p. ej. 2", type: "integer", min: 0, max: 100 },
      { key: "area", label: "Área construida", emoji: "📐", type: "number", units: UNITS_AREA, min: 0, max: 10000000, step: 0.01 },
      { key: "terreno", label: "Terreno", emoji: "🌳", type: "number", units: UNITS_AREA, min: 0, max: 100000000, step: 0.01 },
      { key: "antiguedad", label: "Antigüedad", emoji: "🏗️", type: "duration", units: ["años", "meses"], detail: true },
      { key: "amenidades", label: "Amenidades", emoji: "🏊", placeholder: "p. ej. Alberca, seguridad 24h", type: "chips", options: ["Alberca", "Seguridad 24 h", "Gimnasio", "Jardín", "Roof garden", "Área de juegos", "Elevador", "Cochera techada", "Salón de eventos"] },
      { key: "ubicacion", label: "Ubicación", emoji: "📍", placeholder: "p. ej. Fraccionamiento Los Pinos", type: "place" },
      { key: "niveles", label: "Niveles", emoji: "🏢", placeholder: "p. ej. 2 plantas", type: "integer", min: 1, max: 100 },
      { key: "mantenimiento", label: "Cuota de mantenimiento", emoji: "💵", placeholder: "p. ej. $1,200 al mes", type: "money", detail: true },
      { key: "servicios", label: "Servicios", emoji: "📶", placeholder: "p. ej. Agua, luz, gas, internet", type: "chips", options: ["Agua", "Luz", "Gas", "Internet", "Drenaje", "Teléfono"] },
      { key: "escrituras", label: "Escrituras / situación legal", emoji: "📜", type: "select", options: ["Escriturada", "En trámite de escrituración", "Cesión de derechos", "Otra situación"], detail: true },
      { key: "credito", label: "Créditos aceptados", emoji: "🏦", placeholder: "p. ej. Infonavit, Fovissste, bancario", type: "chips", options: ["Infonavit", "Fovissste", "Bancario", "Contado", "Cofinavit"] },
    ],
  },
  viaje: {
    priceUnits: ["por persona", "por pareja", "por habitación", "paquete completo"],
    label: "Viajes",
    singular: "Viaje",
    emoji: "✈️",
    description: "Viajes, tours y paquetes con destino, fecha de salida, duración y qué incluyen.",
    fields: [
      { key: "destino", label: "Destino", emoji: "📍", placeholder: "p. ej. Cancún", type: "place" },
      { key: "fecha_salida", label: "Fecha de salida", emoji: "📅", type: "date", expires: "item" },
      { key: "fecha_regreso", label: "Fecha de regreso", emoji: "📅", type: "date", after: "fecha_salida" },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: TRIP_UNITS, detail: true },
      { key: "sale_desde", label: "Sale desde", emoji: "🛫", placeholder: "p. ej. Ciudad A", type: "place" },
      { key: "transporte", label: "Transporte", emoji: "🚌", type: "multiselect", options: ["Avión", "Autobús", "Crucero", "Tren", "Auto particular", "Sin transporte"] },
      { key: "hospedaje", label: "Hospedaje", emoji: "🏨", type: "select", options: ["Hotel", "Resort todo incluido", "Hostal", "Cabaña", "Departamento", "Sin hospedaje"], detail: true },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Vuelo, hotel y traslados", type: "chips" },
      { key: "no_incluye", label: "No incluye", emoji: "🚫", placeholder: "p. ej. Propinas, comidas extra", type: "chips" },
      { key: "documentos", label: "Documentos requeridos", emoji: "🛂", placeholder: "p. ej. Pasaporte vigente", type: "chips", options: ["Pasaporte vigente", "Visa", "Identificación oficial", "Carta de autorización de menores"] },
      { key: "itinerario", label: "Itinerario", emoji: "🗺️", placeholder: "p. ej. Día 1: llegada y city tour…", type: "longtext" },
      { key: "grupo", label: "Tamaño máximo del grupo", emoji: "👥", type: "integer", units: ["personas"], min: 1, max: 10000 },
      { key: "guia", label: "Guía / idiomas", emoji: "🧭", placeholder: "p. ej. Guía en español e inglés", type: "chips", options: IDIOMAS },
      { key: "anticipo", label: "Anticipo para apartar", emoji: "💳", type: "percent", detail: true },
      { key: "politica_cancelacion", label: "Política de cancelación", emoji: "↩️", placeholder: "p. ej. Sin reembolso 30 días antes", type: "longtext" },
    ],
  },
  plataforma: {
    priceUnits: ["por mes", "por usuario al mes", "por año", "pago único"],
    label: "Plataformas digitales",
    singular: "Plataforma digital",
    emoji: "💻",
    description: "Software, apps, SaaS y plataformas en línea con plan, acceso y soporte.",
    fields: [
      { key: "tipo_plataforma", label: "Tipo", emoji: "🧩", type: "select", options: ["SaaS", "App móvil", "Sitio web", "Escritorio", "API"] },
      { key: "plan", label: "Plan", emoji: "📊", placeholder: "p. ej. Pro" },
      { key: "periodo", label: "Periodo de cobro", emoji: "🗓️", type: "select", options: PERIODOS },
      { key: "usuarios", label: "Usuarios incluidos", emoji: "👥", type: "integer", units: ["usuarios"], min: 1, max: 1000000 },
      { key: "funciones", label: "Funciones principales", emoji: "⚡", placeholder: "p. ej. Reportes, API, facturación", type: "chips" },
      { key: "integraciones", label: "Integraciones", emoji: "🔌", placeholder: "p. ej. WhatsApp, Google Calendar", type: "chips" },
      { key: "prueba_gratis", label: "Prueba gratis", emoji: "🎁", type: "duration", units: ["días", "semanas", "meses"] },
      { key: "soporte", label: "Soporte", emoji: "🎧", placeholder: "p. ej. Chat y correo 24/7", type: "chips", options: ["Chat", "Correo", "Teléfono", "WhatsApp", "Base de conocimiento", "Capacitación"] },
      { key: "compatibilidad", label: "Compatibilidad", emoji: "📱", placeholder: "p. ej. Web, iOS y Android", type: "chips", options: ["Web", "iOS", "Android", "Windows", "macOS", "Linux"] },
      { key: "implementacion", label: "Implementación", emoji: "🛠️", placeholder: "p. ej. Configuración y capacitación incluidas" },
      { key: "contrato", label: "Contrato / permanencia", emoji: "📝", type: "select", options: ["Sin permanencia", "Contrato mensual renovable", "Contrato anual", "Contrato a plazo fijo"], detail: true },
      { key: "seguridad", label: "Seguridad y respaldo", emoji: "🔒", placeholder: "p. ej. Respaldos diarios y cifrado", type: "chips" },
      { key: "idiomas", label: "Idiomas", emoji: "🌐", placeholder: "p. ej. Español e inglés", type: "chips", options: IDIOMAS },
    ],
  },
  dispositivo: {
    priceUnits: [],
    label: "Dispositivos móviles",
    singular: "Dispositivo móvil",
    emoji: "📱",
    description: "Celulares, tablets, laptops y accesorios con marca, modelo, capacidad y estado.",
    fields: [
      { key: "marca", label: "Marca", emoji: "🏷️", placeholder: "p. ej. Samsung" },
      { key: "modelo", label: "Modelo", emoji: "📱", placeholder: "p. ej. Galaxy S24" },
      { key: "almacenamiento", label: "Almacenamiento", emoji: "💾", type: "number", units: UNITS_STORAGE, min: 0, max: 100000, step: 1 },
      { key: "ram", label: "RAM", emoji: "🧠", type: "number", units: UNITS_STORAGE, min: 0, max: 100000, step: 1 },
      { key: "pantalla", label: "Pantalla (tamaño)", emoji: "🖥️", type: "number", units: ["pulgadas"], min: 0, max: 100, step: 0.1 },
      { key: "color", label: "Color", emoji: "🎨", placeholder: "p. ej. Negro" },
      { key: "condicion", label: "Condición", emoji: "✨", type: "select", options: CONDICIONES },
      { key: "desbloqueo", label: "Desbloqueo / compañía", emoji: "🔓", type: "select", options: ["Libre", "Bloqueado por compañía"], detail: true },
      { key: "bateria", label: "Batería (capacidad)", emoji: "🔋", type: "number", units: ["mAh"], min: 0, max: 100000, step: 1 },
      { key: "salud_bateria", label: "Salud de la batería", emoji: "🔋", type: "percent", min: 0, max: 100 },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Cargador y funda", type: "chips" },
      { key: "procesador", label: "Procesador", emoji: "⚙️", placeholder: "p. ej. Snapdragon 8 Gen 3" },
      { key: "camara", label: "Cámara principal", emoji: "📷", type: "number", units: ["MP"], min: 0, max: 1000, step: 1 },
      { key: "sistema_operativo", label: "Sistema operativo", emoji: "🧩", placeholder: "p. ej. Android 14" },
      { key: "conectividad", label: "Conectividad", emoji: "📶", placeholder: "p. ej. 5G, WiFi 6, NFC", type: "chips", options: ["5G", "4G LTE", "WiFi 6", "Bluetooth", "NFC", "eSIM"] },
    ],
  },
  curso: {
    priceUnits: ["por persona", "por grupo", "precio total"],
    label: "Cursos",
    singular: "Curso",
    emoji: "🎓",
    description: "Cursos, talleres y capacitaciones con modalidad, duración, nivel y certificado.",
    fields: [
      { key: "instructor", label: "Instructor", emoji: "🧑‍🏫", placeholder: "p. ej. Lic. María Pérez" },
      { key: "modalidad", label: "Modalidad", emoji: "📍", type: "select", options: ["Presencial", "En línea", "Híbrido"] },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: ["horas", "días", "semanas", "meses"], detail: true },
      { key: "nivel", label: "Nivel", emoji: "📈", type: "select", options: NIVELES },
      { key: "fecha_inicio", label: "Fecha de inicio", emoji: "📅", type: "date", expires: "item" },
      { key: "fecha_fin", label: "Fecha de término", emoji: "📅", type: "date", after: "fecha_inicio" },
      { key: "horario", label: "Horario", emoji: "🕒", type: "schedule" },
      { key: "temario", label: "Temario", emoji: "📚", placeholder: "p. ej. Módulo 1: Fundamentos…", type: "longtext" },
      { key: "certificado", label: "Incluye certificado", emoji: "🏅", type: "boolean", detail: true },
      { key: "requisitos", label: "Requisitos", emoji: "📋", placeholder: "p. ej. Laptop propia", type: "chips" },
      { key: "plataforma_acceso", label: "Plataforma / acceso", emoji: "🔑", placeholder: "p. ej. Zoom + acceso de por vida" },
      { key: "grupo", label: "Cupo del grupo", emoji: "👥", type: "integer", units: ["alumnos"], min: 1, max: 10000 },
      { key: "material", label: "Material", emoji: "🧵", placeholder: "p. ej. Manual y kit incluidos", type: "chips" },
      { key: "idioma", label: "Idioma", emoji: "🌐", placeholder: "p. ej. Español", type: "chips", options: IDIOMAS },
      { key: "becas", label: "Descuento o beca", emoji: "🎁", type: "percent", detail: true },
      { key: "reposicion", label: "Reposición de clases", emoji: "🔁", type: "boolean", detail: true },
    ],
  },
  evento: {
    priceUnits: ["por boleto", "por persona", "por mesa"],
    label: "Eventos",
    singular: "Evento",
    emoji: "🎟️",
    description: "Conciertos, congresos, fiestas y eventos con fecha, lugar y boletos.",
    fields: [
      { key: "fecha", label: "Fecha", emoji: "📅", type: "date", expires: "item" },
      { key: "fecha_fin", label: "Fecha de término (si dura varios días)", emoji: "📅", type: "date", after: "fecha" },
      { key: "hora", label: "Hora", emoji: "🕒", type: "time" },
      { key: "lugar", label: "Lugar", emoji: "📍", placeholder: "p. ej. Auditorio Municipal", type: "place" },
      { key: "direccion", label: "Dirección", emoji: "🗺️", placeholder: "p. ej. Blvd. Benito Juárez 123" },
      { key: "tipo_boleto", label: "Tipo de boleto", emoji: "🎫", placeholder: "p. ej. General / VIP", type: "chips", options: ["General", "VIP", "Preferente", "Palco", "Mesa", "Cortesía"] },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: ["minutos", "horas", "días"] },
      { key: "edad_minima", label: "Edad mínima", emoji: "🔞", type: "select", options: ["Todo público", "12+", "15+", "18+", "21+"] },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Bebida y estacionamiento", type: "chips" },
      { key: "organizador", label: "Organizador", emoji: "🎤", placeholder: "p. ej. Organizador A" },
      { key: "artistas", label: "Artistas / ponentes", emoji: "🎤", placeholder: "p. ej. Banda en vivo, 3 conferencistas", type: "chips" },
      { key: "zonas", label: "Zonas / asientos", emoji: "💺", placeholder: "p. ej. Preferente, general, mesa de 8", type: "chips" },
      { key: "acceso", label: "Acceso / estacionamiento", emoji: "🅿️", placeholder: "p. ej. Estacionamiento sin costo" },
      { key: "reembolso", label: "Reembolsos", emoji: "↩️", type: "select", options: ["Sin reembolso", "Solo si se cancela el evento", "Reembolso total", "Reembolso parcial"], detail: true },
    ],
  },
  suscripcion: {
    priceUnits: ["por mes", "por trimestre", "por año"],
    label: "Membresías y suscripciones",
    singular: "Membresía / suscripción",
    emoji: "🔁",
    description: "Membresías, planes y pagos recurrentes (gimnasio, clubes, mantenimiento, etc.).",
    fields: [
      { key: "plan", label: "Plan", emoji: "📊", placeholder: "p. ej. Premium" },
      { key: "periodo", label: "Periodo de cobro", emoji: "🗓️", type: "select", options: PERIODOS_COBRO },
      { key: "vigencia", label: "Vigencia mínima", emoji: "📆", type: "duration", units: ["semanas", "meses", "años"] },
      { key: "beneficios", label: "Beneficios", emoji: "🎁", placeholder: "p. ej. Acceso ilimitado, 2 invitados", type: "chips" },
      { key: "cuota_inscripcion", label: "Cuota de inscripción", emoji: "💵", type: "money", detail: true },
      { key: "cancelacion", label: "Política de cancelación", emoji: "↩️", placeholder: "p. ej. Sin penalización con aviso de 15 días", type: "longtext" },
      { key: "sucursales", label: "Sucursales / cobertura", emoji: "🌎", placeholder: "p. ej. Todas las sucursales" },
      { key: "restricciones", label: "Restricciones", emoji: "⚠️", placeholder: "p. ej. Solo mayores de 16", type: "chips" },
      { key: "renovacion", label: "Renovación", emoji: "🔄", type: "select", options: ["Automática", "Manual"], detail: true },
      { key: "pausa", label: "Pausa / congelamiento (máximo)", emoji: "⏸️", type: "duration", units: ["días", "semanas", "meses"], detail: true },
      { key: "invitados", label: "Invitados", emoji: "🤝", type: "integer", units: ["invitados"], min: 0, max: 1000, detail: true },
      { key: "horario_acceso", label: "Horario de acceso", emoji: "🕒", type: "timerange" },
    ],
  },
  alimento: {
    priceUnits: ["por platillo", "por porción", "por pieza", "por kilo", "por paquete"],
    label: "Alimentos y menú",
    singular: "Platillo / alimento",
    emoji: "🍽️",
    description: "Restaurantes, cafeterías, pastelerías y comida: platillos con ingredientes, alérgenos y entrega.",
    fields: [
      { key: "categoria_menu", label: "Categoría del menú", emoji: "📖", placeholder: "p. ej. Entradas / Postres / Bebidas", type: "text", options: ["Entradas", "Platos fuertes", "Postres", "Bebidas", "Desayunos", "Snacks", "Combos"] },
      { key: "ingredientes", label: "Ingredientes", emoji: "🥬", placeholder: "p. ej. Res, queso, tortilla de maíz", type: "chips" },
      { key: "alergenos", label: "Alérgenos", emoji: "⚠️", placeholder: "p. ej. Gluten, lácteos, nueces", type: "chips", options: ["Gluten", "Lácteos", "Huevo", "Nueces", "Cacahuate", "Soya", "Pescado", "Mariscos", "Ajonjolí"] },
      { key: "tamano", label: "Tamaño / porción", emoji: "📏", type: "select", options: ["Individual", "Chico", "Mediano", "Grande", "Familiar"] },
      { key: "opciones", label: "Opciones / extras", emoji: "➕", placeholder: "p. ej. Sin cebolla, extra queso +$15", type: "chips" },
      { key: "tiempo_preparacion", label: "Tiempo de preparación", emoji: "⏱️", type: "duration", units: ["minutos", "horas", "días"] },
      { key: "entrega", label: "Entrega / recoger", emoji: "🛵", type: "multiselect", options: ["A domicilio", "Para llevar", "Comer en el lugar"] },
      { key: "pedido_anticipado", label: "Pedido con anticipación de", emoji: "📅", type: "duration", units: ["horas", "días"], detail: true },
      { key: "porciones", label: "Rinde para", emoji: "👥", type: "integer", units: ["personas"], min: 1, max: 1000 },
      { key: "opciones_dieta", label: "Opciones de dieta", emoji: "🥗", placeholder: "p. ej. Vegano, sin gluten, keto", type: "chips", options: ["Vegano", "Vegetariano", "Sin gluten", "Sin lactosa", "Keto", "Bajo en azúcar"] },
      { key: "empaque", label: "Empaque", emoji: "🥡", placeholder: "p. ej. Caja biodegradable" },
      { key: "minimo_pedido", label: "Pedido mínimo", emoji: "🧾", type: "integer", units: ["piezas", "porciones", "personas"], min: 1, max: 100000 },
      { key: "horario_servicio", label: "Horario de venta", emoji: "🕒", type: "timerange" },
    ],
  },
  hospedaje: {
    priceUnits: ["por noche", "por persona", "por habitación", "por semana"],
    label: "Hospedaje",
    singular: "Habitación / hospedaje",
    emoji: "🏨",
    description: "Hoteles, cabañas y rentas vacacionales con capacidad, servicios y horarios.",
    fields: [
      { key: "tipo_habitacion", label: "Tipo de habitación", emoji: "🛏️", placeholder: "p. ej. Doble, suite, cabaña", type: "text", options: ["Sencilla", "Doble", "Suite", "Cabaña", "Departamento", "Dormitorio compartido"] },
      { key: "capacidad", label: "Capacidad", emoji: "👥", type: "integer", units: ["personas"], min: 1, max: 1000 },
      { key: "camas", label: "Camas", emoji: "🛌", placeholder: "p. ej. 2 matrimoniales" },
      { key: "servicios", label: "Servicios", emoji: "📶", placeholder: "p. ej. WiFi, A/C, alberca, desayuno", type: "chips", options: ["WiFi", "Aire acondicionado", "Alberca", "Desayuno", "Cocineta", "TV", "Agua caliente"] },
      { key: "checkin", label: "Check-in (hora de entrada)", emoji: "🕒", type: "time" },
      { key: "checkout", label: "Check-out (hora de salida)", emoji: "🕒", type: "time" },
      { key: "mascotas", label: "Acepta mascotas", emoji: "🐶", type: "boolean", detail: true },
      { key: "politica_cancelacion", label: "Política de cancelación", emoji: "↩️", placeholder: "p. ej. Gratis hasta 48 h antes", type: "longtext" },
      { key: "ubicacion", label: "Ubicación", emoji: "📍", placeholder: "p. ej. Zona Centro", type: "place" },
      { key: "tamano_hab", label: "Tamaño", emoji: "📐", type: "number", units: UNITS_AREA, min: 0, max: 100000, step: 0.1 },
      { key: "vista", label: "Vista", emoji: "🌅", placeholder: "p. ej. Al mar, a la alberca", type: "text", options: ["Al mar", "A la alberca", "Al jardín", "A la ciudad", "A la montaña"] },
      { key: "alimentos", label: "Alimentos incluidos", emoji: "🍳", type: "select", options: ["No incluidos", "Desayuno incluido", "Media pensión", "Pensión completa", "Todo incluido"], detail: true },
      { key: "estacionamiento", label: "Estacionamiento", emoji: "🚘", type: "boolean", detail: true },
      { key: "cargos_extra", label: "Impuestos / cargos extra", emoji: "🧾", placeholder: "p. ej. ISH 3%, limpieza $200", type: "longtext" },
      { key: "disponible_desde", label: "Disponible desde", emoji: "📅", type: "date" },
      { key: "disponible_hasta", label: "Disponible hasta", emoji: "📅", type: "date", after: "disponible_desde" },
    ],
  },
  financiero: {
    priceUnits: ["por mes", "por año", "pago único", "tasa anual"],
    label: "Financieros y seguros",
    singular: "Producto financiero",
    emoji: "💳",
    description: "Créditos, seguros, financiamientos y planes de pago con tasa, plazo y requisitos.",
    fields: [
      { key: "tipo_producto", label: "Tipo", emoji: "🧩", placeholder: "p. ej. Crédito personal / seguro de auto", type: "text", options: ["Crédito personal", "Crédito automotriz", "Crédito hipotecario", "Seguro de auto", "Seguro de vida", "Seguro de gastos médicos", "Inversión"] },
      { key: "monto", label: "Monto / cobertura", emoji: "💰", type: "money", range: true },
      { key: "plazo", label: "Plazo", emoji: "📆", type: "duration", units: ["días", "meses", "años"], range: true },
      { key: "tasa", label: "Tasa", emoji: "📊", type: "percent", units: ["% anual", "% mensual"], range: true },
      { key: "cat", label: "CAT (costo anual total)", emoji: "📊", type: "percent", units: ["% anual"], min: 0, max: 1000 },
      { key: "requisitos", label: "Requisitos", emoji: "📋", placeholder: "p. ej. INE, comprobante de domicilio", type: "chips" },
      { key: "tiempo_respuesta", label: "Tiempo de respuesta", emoji: "⏱️", type: "duration", units: ["horas", "días"] },
      { key: "comisiones", label: "Comisiones", emoji: "🧾", placeholder: "p. ej. Sin comisión por apertura", type: "longtext" },
      { key: "perfil", label: "A quién va dirigido", emoji: "🎯", placeholder: "p. ej. Empleados con 6 meses de antigüedad", type: "longtext" },
      { key: "aval", label: "Requiere aval / garantía", emoji: "🤝", type: "boolean", detail: true },
      { key: "comprobacion", label: "Comprobación de ingresos", emoji: "📄", placeholder: "p. ej. 3 recibos de nómina", type: "chips" },
      { key: "exclusiones", label: "Exclusiones", emoji: "⚠️", placeholder: "p. ej. No cubre preexistencias", type: "chips" },
    ],
  },
  salud: {
    priceUnits: ["por consulta", "por sesión", "por persona", "por estudio", "por tratamiento", "paquete completo"],
    label: "Salud y bienestar",
    singular: "Consulta / tratamiento",
    emoji: "🩺",
    description: "Clínicas, dentistas, nutrición y terapias: consultas y tratamientos con especialista, preparación y cuidados.",
    fields: [
      { key: "especialidad", label: "Especialidad", emoji: "🩺", placeholder: "p. ej. Ortodoncia / Dermatología" },
      { key: "especialista", label: "Especialista", emoji: "🧑‍⚕️", placeholder: "p. ej. Dra. Ana López" },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: SPAN_UNITS },
      { key: "sesiones", label: "Sesiones recomendadas", emoji: "🔁", type: "integer", units: ["sesiones"], min: 1, max: 1000, detail: true },
      { key: "preparacion", label: "Preparación previa", emoji: "📋", placeholder: "p. ej. Ayuno de 8 horas", type: "longtext" },
      { key: "cuidados", label: "Cuidados posteriores", emoji: "🩹", placeholder: "p. ej. Evitar sol por 48 h", type: "longtext" },
      { key: "seguros", label: "Seguros / convenios", emoji: "🛡️", placeholder: "p. ej. GNP, AXA, pago particular", type: "chips" },
      { key: "contraindicaciones", label: "Contraindicaciones", emoji: "⚠️", placeholder: "p. ej. No recomendado en embarazo", type: "longtext" },
      { key: "ubicacion", label: "Consultorio / sucursal", emoji: "📍", placeholder: "p. ej. Torre Médica, piso 3", type: "place" },
      { key: "indicaciones", label: "Indicaciones", emoji: "✅", placeholder: "p. ej. Dolor, revisión, limpieza", type: "chips" },
      { key: "edad_pacientes", label: "Edad de pacientes", emoji: "👶", placeholder: "p. ej. Niños y adultos", type: "chips", options: ["Bebés", "Niños", "Adolescentes", "Adultos", "Adultos mayores"] },
      { key: "primera_vez", label: "Primera consulta", emoji: "🆕", placeholder: "p. ej. Incluye valoración y radiografía", type: "longtext" },
      { key: "estudios", label: "Estudios incluidos", emoji: "🔬", placeholder: "p. ej. Biometría hemática", type: "chips" },
    ],
  },
  flores: {
    priceUnits: ["por ramo", "por pieza", "por docena", "por arreglo"],
    label: "Flores",
    singular: "Flores / arreglo floral",
    emoji: "💐",
    description: "Ramos, arreglos, flores sueltas y plantas con variedad, color, ocasión y entrega.",
    fields: [
      { key: "tipo_flor", label: "Flor / variedad", emoji: "🌹", placeholder: "p. ej. Rosas, girasoles, tulipanes", type: "chips" },
      { key: "color", label: "Color", emoji: "🎨", placeholder: "p. ej. Rojo, mixto", type: "chips", options: COLORES },
      { key: "cantidad", label: "Cantidad", emoji: "🔢", type: "integer", units: ["piezas", "tallos", "docenas"], min: 1, max: 100000 },
      { key: "presentacion", label: "Presentación", emoji: "🎀", placeholder: "p. ej. Ramo, caja, florero, canasta", type: "text", options: ["Ramo", "Caja", "Florero", "Canasta", "Arreglo"] },
      { key: "ocasion", label: "Ocasión", emoji: "🎉", placeholder: "p. ej. Cumpleaños, aniversario, fecha especial", type: "chips", options: ["Cumpleaños", "Aniversario", "Condolencias", "Nacimiento", "Graduación", "Sin ocasión"] },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Tarjeta, listón, follaje", type: "chips" },
      { key: "entrega", label: "Entrega", emoji: "🚚", type: "select", options: ["Mismo día", "Día siguiente", "Programada", "Recoger en tienda"], detail: true },
      { key: "pedido_anticipado", label: "Pedido con anticipación de", emoji: "📅", type: "duration", units: ["horas", "días"], detail: true },
      { key: "cuidados", label: "Cuidados", emoji: "💧", placeholder: "p. ej. Cambiar el agua cada 2 días", type: "longtext" },
      { key: "disponibilidad", label: "Disponibilidad / temporada", emoji: "🗓️", type: "select", options: ["Todo el año", "Por temporada", "Bajo pedido"], detail: true },
      { key: "detalles", label: "Detalles", emoji: "📝", placeholder: "p. ej. Lo más importante que el cliente debe saber", type: "longtext" },
      { key: "tamano", label: "Tamaño", emoji: "📏", type: "select", options: ["Chico", "Mediano", "Grande", "Extra grande"] },
      { key: "mensaje_tarjeta", label: "Mensaje en tarjeta", emoji: "💌", type: "boolean", detail: true },
      { key: "complementos", label: "Complementos", emoji: "🧸", placeholder: "p. ej. Peluche, chocolates, globo", type: "chips", options: ["Peluche", "Chocolates", "Globo", "Vino", "Tarjeta"] },
      { key: "horario_entrega", label: "Horario de entrega", emoji: "🕒", type: "timerange" },
    ],
  },
  belleza: {
    priceUnits: ["por servicio", "por sesión", "por paquete", "por persona"],
    label: "Belleza y estética",
    singular: "Servicio de belleza",
    emoji: "💇",
    description: "Salones, barberías, uñas, spa, maquillaje y estética: servicios con duración, profesional y cuidados.",
    fields: [
      { key: "tipo_servicio", label: "Tipo de servicio", emoji: "✂️", placeholder: "p. ej. Corte, color, uñas acrílicas, facial" },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: SPAN_UNITS },
      { key: "estilista", label: "Estilista / especialista", emoji: "💁", placeholder: "p. ej. Cualquiera o solo con una persona" },
      { key: "productos_usados", label: "Productos / marcas", emoji: "🧴", placeholder: "p. ej. Olaplex, gel OPI", type: "chips" },
      { key: "zona", label: "Zona del cuerpo", emoji: "📍", placeholder: "p. ej. Rostro, piernas completas" },
      { key: "sesiones", label: "Sesiones recomendadas", emoji: "🔁", type: "integer", units: ["sesiones"], min: 1, max: 1000, detail: true },
      { key: "prueba_alergia", label: "Prueba de alergia", emoji: "🧪", type: "boolean", detail: true },
      { key: "cuidados", label: "Cuidados posteriores", emoji: "🩹", placeholder: "p. ej. No mojar el cabello 24 h", type: "longtext" },
      { key: "contraindicaciones", label: "Contraindicaciones", emoji: "⚠️", placeholder: "p. ej. No recomendado en embarazo", type: "longtext" },
      { key: "domicilio", label: "A domicilio", emoji: "🏠", type: "boolean", detail: true },
    ],
  },
  mascotas: {
    priceUnits: ["por consulta", "por servicio", "por paquete", "por pieza", "por bolsa", "por kilo"],
    label: "Mascotas y veterinaria",
    singular: "Servicio / producto para mascotas",
    emoji: "🐾",
    description: "Veterinarias, estéticas caninas, guarderías y tiendas de mascotas: servicios y alimento por especie, tamaño y etapa.",
    fields: [
      { key: "tipo_servicio", label: "Tipo de servicio", emoji: "🩺", placeholder: "p. ej. Consulta, vacuna, baño, guardería" },
      { key: "especie", label: "Especie", emoji: "🐕", placeholder: "p. ej. Perro, gato, aves, exóticos", type: "chips", options: ["Perro", "Gato", "Aves", "Roedores", "Reptiles", "Peces", "Exóticos"] },
      { key: "tamano_mascota", label: "Tamaño / peso", emoji: "⚖️", type: "select", options: ["Pequeña", "Mediana", "Grande", "Gigante", "Todos los tamaños"], detail: true },
      { key: "etapa", label: "Etapa de vida", emoji: "🐶", type: "multiselect", options: ["Cachorro", "Adulto", "Senior"] },
      { key: "marca", label: "Marca", emoji: "🏷️", placeholder: "p. ej. Royal Canin" },
      { key: "presentacion", label: "Presentación", emoji: "📦", placeholder: "p. ej. Bolsa de 15 kg" },
      { key: "duracion", label: "Duración", emoji: "⏱️", type: "duration", units: SPAN_UNITS },
      { key: "requisitos", label: "Requisitos", emoji: "📋", placeholder: "p. ej. Cartilla de vacunación al corriente", type: "chips" },
      { key: "urgencias", label: "Atiende urgencias", emoji: "🚨", type: "boolean", detail: true },
      { key: "domicilio", label: "A domicilio", emoji: "🏠", type: "boolean", detail: true },
    ],
  },
  automotriz: {
    priceUnits: ["por servicio", "por pieza", "por hora de mano de obra", "paquete completo"],
    label: "Taller y refacciones",
    singular: "Servicio / refacción automotriz",
    emoji: "🛠️",
    description: "Talleres mecánicos, llanteras, autolavados y refaccionarias: trabajos y piezas con compatibilidad, tiempo y garantía.",
    fields: [
      { key: "tipo_trabajo", label: "Tipo de trabajo / pieza", emoji: "🔧", placeholder: "p. ej. Afinación mayor, balatas, batería" },
      { key: "marcas_compatibles", label: "Marcas / modelos compatibles", emoji: "🚗", placeholder: "p. ej. Nissan Versa, Tsuru", type: "chips" },
      { key: "anios_compatibles", label: "Años compatibles", emoji: "📅", type: "year", range: true },
      { key: "tipo_refaccion", label: "Tipo de refacción", emoji: "⚙️", type: "select", options: ["Original", "Genérica", "Remanufacturada", "Usada"] },
      { key: "marca", label: "Marca", emoji: "🏷️", placeholder: "p. ej. Bosch" },
      { key: "sku", label: "SKU / código", emoji: "🔖", placeholder: "p. ej. BAL-1234" },
      { key: "tiempo_trabajo", label: "Tiempo estimado", emoji: "⏱️", type: "duration", units: SPAN_UNITS, detail: true },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Mano de obra y aceite", type: "chips" },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "cita_previa", label: "Requiere cita", emoji: "📅", type: "boolean", detail: true },
    ],
  },
  construccion: {
    priceUnits: ["por m²", "por metro lineal", "por proyecto", "por hora", "por día", "por pieza"],
    label: "Construcción y hogar",
    singular: "Trabajo / material de construcción",
    emoji: "🏗️",
    description: "Constructoras, plomería, electricidad, pintura, remodelación y materiales: trabajos con alcance, materiales, tiempos y garantía.",
    fields: [
      { key: "tipo_obra", label: "Tipo de trabajo", emoji: "🧱", placeholder: "p. ej. Pintura, plomería, impermeabilización" },
      { key: "alcance", label: "Alcance", emoji: "📝", placeholder: "p. ej. Hasta 60 m² de muros interiores", type: "longtext" },
      { key: "materiales", label: "Materiales", emoji: "🧰", type: "select", options: ["Incluidos", "Los pone el cliente", "Mixto"], detail: true },
      { key: "tiempo_ejecucion", label: "Tiempo de ejecución", emoji: "⏱️", type: "duration", units: ["horas", "días", "semanas", "meses"], range: true },
      { key: "visita_tecnica", label: "Visita / cotización en sitio", emoji: "📍", type: "boolean", detail: true },
      { key: "cobertura", label: "Cobertura (ciudad o zona)", emoji: "🌎", placeholder: "p. ej. Tu ciudad y alrededores", type: "place" },
      { key: "anticipo", label: "Anticipo", emoji: "💳", type: "percent", detail: true },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Limpieza final", type: "chips" },
      { key: "no_incluye", label: "No incluye", emoji: "🚫", placeholder: "p. ej. Permisos municipales", type: "chips" },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
    ],
  },
  otro: {
    priceUnits: ["por pieza", "por servicio", "por persona", "por mes", "precio total"],
    label: "Otro",
    singular: "Artículo",
    emoji: "✨",
    description: "Cualquier cosa que no encaje en las demás secciones. Describe lo importante en los campos libres.",
    fields: [
      { key: "detalles", label: "Detalles", emoji: "📝", placeholder: "p. ej. Lo más importante que el cliente debe saber", type: "longtext" },
      { key: "incluye", label: "Incluye", emoji: "🎒", placeholder: "p. ej. Qué viene en el precio", type: "chips" },
      { key: "no_incluye", label: "No incluye", emoji: "🚫", placeholder: "p. ej. Qué se cobra aparte", type: "chips" },
      { key: "disponibilidad", label: "Disponibilidad", emoji: "📅", type: "select", options: DISPONIBILIDADES, detail: true },
      { key: "requisitos", label: "Requisitos", emoji: "📋", placeholder: "p. ej. Lo que necesita el cliente", type: "chips" },
      { key: "garantia", label: "Garantía", emoji: "🛡️", type: "duration", units: GARANTIA_UNITS, detail: true },
      { key: "ubicacion", label: "Ubicación / cobertura", emoji: "📍", placeholder: "p. ej. Tu ciudad y alrededores", type: "place" },
      { key: "etiquetas", label: "Palabras clave", emoji: "🔎", placeholder: "p. ej. las que el cliente usaría para buscarlo", type: "chips" },
      { key: "valido_hasta", label: "Válido hasta", emoji: "⏳", type: "date", expires: "field" },
    ],
  },
};

/**
 * Clave de un atributo sin artefactos: algunas claves se escribieron alguna vez
 * como `{'motor'}` (llaves y comillas de un set de Python). Se aceptan ambas
 * formas al LEER y se guarda siempre la limpia.
 */
export function normalizeAttrKey(key: string): string {
  return key.replace(/[{}'"\s]/g, "");
}

const FIELD_BY_KEY = new Map<string, CatalogField>();
for (const kind of CATALOG_KINDS) {
  for (const f of CATALOG_KIND_META[kind].fields) {
    if (!FIELD_BY_KEY.has(f.key)) FIELD_BY_KEY.set(f.key, f);
  }
}

/** Secciones de una versión anterior que hoy se ven como otra (los datos no se tocan). */
const LEGACY_KIND_ALIASES: Record<string, CatalogKind> = { paquete: "suscripcion" };

/**
 * Sección con su metadato. `kind` es texto libre en la BD: un artículo puede
 * traer una sección que ya no existe (p. ej. una sección de un solo giro ya retirada) y NO debe romper nada: cae en «Otro», y sus campos propios se
 * siguen mostrando como campos libres.
 */
export function kindMeta(kind: string | null | undefined): (typeof CATALOG_KIND_META)[CatalogKind] {
  if (kind && LEGACY_KIND_ALIASES[kind]) return CATALOG_KIND_META[LEGACY_KIND_ALIASES[kind]];
  return (kind && (CATALOG_KIND_META as Record<string, (typeof CATALOG_KIND_META)[CatalogKind]>)[kind]) || CATALOG_KIND_META.otro;
}

/** Sección vigente a la que corresponde un valor guardado (alias heredados incluidos); lo desconocido es «otro». */
export function resolveKind(kind: string | null | undefined): CatalogKind {
  if (kind && LEGACY_KIND_ALIASES[kind]) return LEGACY_KIND_ALIASES[kind];
  return isCatalogKind(kind) ? kind : "otro";
}

/** ¿Es una sección vigente? */
export function isCatalogKind(kind: string | null | undefined): kind is CatalogKind {
  return typeof kind === "string" && (CATALOG_KINDS as readonly string[]).includes(kind);
}

/**
 * Etiqueta/emoji de un atributo por clave. Con `kind` prefiere el campo de esa
 * sección (la misma clave puede llamarse distinto en otra); si no, busca en todas.
 */
export function catalogFieldMeta(key: string, kind?: string | null): CatalogField | undefined {
  const k = normalizeAttrKey(key);
  if (kind && isCatalogKind(kind)) {
    const own = CATALOG_KIND_META[kind].fields.find((f) => f.key === k);
    if (own) return own;
  }
  return FIELD_BY_KEY.get(k);
}

/** «tipo_cliente» → «Tipo cliente»: etiqueta legible para un campo sin metadato. */
export function humanizeAttrKey(key: string): string {
  const t = normalizeAttrKey(key).replace(/_+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : key;
}

/** Etiqueta de un atributo: la de la sección si existe; si no, la clave legible. Nunca desaparece. */
export function catalogFieldLabel(key: string, kind?: string | null): string {
  return catalogFieldMeta(key, kind)?.label ?? humanizeAttrKey(key);
}

/**
 * Atributos con las claves normalizadas (`{'motor'}` → `motor`). Si vienen las
 * dos formas, gana la limpia con valor. Los campos sin metadato se CONSERVAN.
 */
export function cleanAttributes<T extends string | number | null>(
  attributes: Record<string, T> | null | undefined
): Record<string, T> {
  const out: Record<string, T> = {};
  if (!attributes) return out;
  const dirty: [string, T][] = [];
  for (const [k, v] of Object.entries(attributes)) {
    const nk = normalizeAttrKey(k);
    if (!nk) continue;
    if (nk === k) out[nk] = v;
    else dirty.push([nk, v]);
  }
  for (const [nk, v] of dirty) {
    const cur = out[nk];
    if (cur === undefined || cur === null || cur === "") out[nk] = v;
  }
  return out;
}

/** Clave en `attributes` donde se guarda la unidad del precio (por persona, por mes…). */
export const PRICE_UNIT_KEY = "precio_unidad";

/** Clave en `attributes` donde se guarda el TIPO de precio: fijo (sin clave), «desde» o «a partir de». */
export const PRICE_MODE_KEY = "precio_tipo";

export const PRICE_MODES = [
  { id: "fijo", label: "Precio fijo", prefix: "" },
  { id: "desde", label: "Desde", prefix: "desde " },
  { id: "a_partir", label: "A partir de", prefix: "a partir de " },
] as const;
export type PriceMode = (typeof PRICE_MODES)[number]["id"];

/** Tipo de precio del artículo: «fijo» si no tiene o trae un valor desconocido (nada cambia para lo ya guardado). */
export function catalogPriceMode(
  attributes: Record<string, string | number | null> | null | undefined
): PriceMode {
  const v = attributes?.[PRICE_MODE_KEY];
  return v === "desde" || v === "a_partir" ? v : "fijo";
}

/** «desde » / «a partir de » / «» para poner delante del monto. */
export function priceModePrefix(mode: PriceMode): string {
  return PRICE_MODES.find((m) => m.id === mode)?.prefix ?? "";
}

/** Unidad de precio del artículo, o null si no tiene. */
export function catalogPriceUnit(
  attributes: Record<string, string | number | null> | null | undefined
): string | null {
  const v = attributes?.[PRICE_UNIT_KEY];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Cargo inicial opcional (setup): vive en `lib/catalog-setup.ts`; se reexporta aquí junto a las demás claves de precio. */
export { SETUP_FEE_KEY, catalogSetupFeeCents } from "@/lib/catalog-setup";
