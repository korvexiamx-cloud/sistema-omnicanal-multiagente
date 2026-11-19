import { f, type BusinessType, type Utility } from "@/lib/business-type-kit";
import type { FieldDef } from "@/lib/report-forms";

/**
 * Lo que COMPLETA a los 10 giros principales (ver `FEATURED_BUSINESS_TYPES`): campos extra dentro de los formatos que ya
 * existían, formatos nuevos y utilidades que un giro toma prestadas de otro (psicología para doctores, barbería para el
 * salón). Es solo DATOS de registro, igual que `business-types.ts`: el núcleo no lo importa.
 *
 * Las plantillas de Informes de un negocio se identifican por NOMBRE: no se renombra ningún formato. Los campos extra llegan
 * a los negocios que todavía no abren ese formato (a los que ya lo tienen, su formato no se toca: puede estar personalizado),
 * y los formatos nuevos aparecen como pestañas nuevas.
 */

export type UtilityPlus = {
  /** Campos que se agregan a un formato existente (por id de utilidad). `after` = id del campo tras el que van; sin él, al final. */
  fields?: Record<string, { after?: string; add: FieldDef[] }[]>;
  /** Formatos nuevos del giro. */
  add?: Utility[];
  /** Giros de los que este también toma las utilidades que no tenga ya (por nombre). */
  borrow?: string[];
};

const SINO_ESTADO_COT = ["Enviada", "En negociación", "Aceptada", "Rechazada"];

export const GIRO_PLUS: Record<string, UtilityPlus> = {
  // ---------------------------------------------------------------------------------------------- venta de agentes de IA
  agentes_ia: {
    fields: {
      "brief-negocio": [
        {
          after: "sucursales",
          add: [
            f.t("horario", "Horario de atención del negocio"),
            f.t("herramienta", "Qué usa hoy para atender (CRM, hoja de cálculo, nada)"),
            f.t("decide", "Quién decide la contratación"),
            f.n("presupuesto", "Presupuesto mensual estimado (MXN)"),
            f.s("tono", "Tono que quiere para su agente", ["Formal", "Cercano", "Amigable y con emojis"]),
            f.d("arranque", "Fecha deseada de arranque"),
          ],
        },
      ],
    },
    add: [
      {
        id: "propuesta-comercial",
        name: "Propuesta comercial",
        description: "Plan, alcance, precio y vigencia de lo que le propones al negocio.",
        icon: "file",
        fields: [
          f.fecha("Fecha de la propuesta"),
          f.t("negocio", "Negocio o marca", true),
          f.t("contacto", "Contacto (nombre y teléfono)"),
          f.s("plan", "Plan propuesto", ["Chico", "Mediano", "Grande", "A la medida"], true),
          f.t("canales", "Canales incluidos"),
          f.n("personas", "Personas que atienden"),
          f.n("sucursales", "Sucursales"),
          f.n("mensual", "Precio mensual (MXN)"),
          f.n("configuracion", "Costo de configuración a la medida (MXN)"),
          f.l("alcance", "Alcance y entregables", true),
          f.d("vigencia", "Vigencia de la propuesta"),
          f.s("estado", "Estado", ["Enviada", "En negociación", "Aceptada", "Rechazada"], true),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "seguimiento-implementacion",
        name: "Seguimiento de implementación",
        description: "Lista de lo que falta para que el agente del negocio quede atendiendo.",
        icon: "clipboard",
        fields: [
          f.fecha("Fecha de apertura"),
          f.t("negocio", "Negocio o marca", true),
          f.t("responsable", "Responsable de la implementación"),
          f.h("h1", "Conexiones"),
          f.c("whatsapp", "WhatsApp conectado"),
          f.c("instagram", "Instagram conectado"),
          f.c("messenger", "Messenger conectado"),
          f.c("telegram", "Telegram conectado"),
          f.c("correo", "Correo conectado"),
          f.c("web", "Chat web instalado en su página"),
          f.h("h2", "Contenido"),
          f.c("catalogo", "Catálogo cargado"),
          f.c("agenda", "Agenda y equipo configurados"),
          f.c("conocimiento", "Conocimiento cargado (preguntas frecuentes)"),
          f.c("cobros", "Cobros configurados (si aplica)"),
          f.h("h3", "Arranque"),
          f.c("pruebas", "Agente probado con el cliente"),
          f.c("capacitacion", "Equipo capacitado"),
          f.d("arranque", "Fecha de arranque"),
          f.s("estado", "Estado", ["Pendiente", "En configuración", "En pruebas", "Atendiendo", "Pausado"], true),
          f.l("notas", "Pendientes y notas"),
        ],
      },
    ],
  },

  // ---------------------------------------------------------------------------------------- doctores y psicólogos (salud)
  salud: {
    borrow: ["psicologia"],
    fields: {
      "historial-clinico": [
        {
          after: "medicamentos",
          add: [
            f.h("hv", "Signos vitales"),
            f.n("peso", "Peso (kg)"),
            f.n("talla", "Talla (cm)"),
            f.t("presion", "Presión arterial"),
            f.n("fc", "Frecuencia cardiaca (lpm)"),
            f.n("temperatura", "Temperatura (°C)"),
            f.n("saturacion", "Saturación de oxígeno (%)"),
          ],
        },
      ],
      "plan-tratamiento": [
        {
          after: "tratamientos",
          add: [
            f.l("objetivos", "Objetivos del tratamiento"),
            f.s("frecuencia", "Frecuencia de las sesiones", ["Semanal", "Quincenal", "Mensual", "A demanda"]),
            f.d("inicio", "Fecha de inicio"),
            f.n("anticipo", "Anticipo (MXN)"),
          ],
        },
      ],
    },
    add: [
      {
        id: "consentimiento-informado",
        name: "Consentimiento informado",
        description: "Procedimiento, riesgos explicados y autorización firmada por el paciente.",
        icon: "shield",
        fields: [
          f.fecha("Fecha"),
          f.t("procedimiento", "Procedimiento o tratamiento", true),
          f.l("riesgos", "Riesgos y alternativas explicados", true),
          f.c("entendio", "El paciente entendió y resolvió sus dudas"),
          f.c("autoriza", "El paciente autoriza el procedimiento"),
          f.c("menor", "Es menor de edad: firma su tutor"),
          f.t("tutor", "Nombre del tutor"),
          f.t("testigo", "Testigo (nombre)"),
          f.t("responsable", "Profesional que explica", true),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "nota-evolucion",
        name: "Nota de evolución",
        description: "Seguimiento de cada consulta o sesión en formato SOAP.",
        icon: "file",
        fields: [
          f.fecha("Fecha de la consulta"),
          f.l("subjetivo", "Subjetivo (lo que refiere el paciente)", true),
          f.l("objetivo", "Objetivo (exploración y signos)"),
          f.l("analisis", "Análisis o impresión diagnóstica"),
          f.l("plan", "Plan"),
          f.d("proxima", "Próxima cita"),
          f.t("profesional", "Profesional que atiende", true),
        ],
      },
    ],
  },

  // ----------------------------------------------------------------------------------------------------------- dentistas
  dentista: {
    add: [
      {
        id: "consentimiento-dental",
        name: "Consentimiento informado dental",
        description: "Tratamiento, riesgos, anestesia y autorización firmada por el paciente.",
        icon: "shield",
        fields: [
          f.fecha("Fecha"),
          f.t("tratamiento", "Tratamiento", true),
          f.t("piezas", "Piezas a tratar"),
          f.s("anestesia", "Anestesia", ["Ninguna", "Local", "Sedación consciente"], true),
          f.l("riesgos", "Riesgos y alternativas explicados", true),
          f.c("entendio", "El paciente entendió y resolvió sus dudas"),
          f.c("autoriza", "El paciente autoriza el tratamiento"),
          f.c("menor", "Es menor de edad: firma su tutor"),
          f.t("tutor", "Nombre del tutor"),
          f.t("odontologo", "Odontólogo que explica", true),
        ],
      },
      {
        id: "seguimiento-postoperatorio",
        name: "Seguimiento postoperatorio",
        description: "Revisión por mensaje o llamada después de un tratamiento.",
        icon: "heart",
        fields: [
          f.fecha("Fecha del seguimiento"),
          f.t("tratamiento", "Tratamiento realizado", true),
          f.d("realizado", "Fecha del tratamiento"),
          f.s("evolucion", "Cómo va", ["Bien", "Con molestia leve", "Con dolor o inflamación", "Requiere cita urgente"], true),
          f.l("sintomas", "Síntomas que refiere"),
          f.l("indicaciones", "Indicaciones dadas"),
          f.c("cita", "Se agendó cita de revisión"),
          f.d("proxima", "Próxima revisión"),
        ],
      },
    ],
  },

  // ------------------------------------------------------------------------------------------------------ venta de casas
  inmobiliaria: {
    fields: {
      busqueda: [
        {
          after: "recamaras",
          add: [
            f.n("banos", "Baños (mínimo)"),
            f.n("estacionamientos", "Estacionamientos"),
            f.n("m2", "Metros cuadrados mínimos"),
            f.s("urgencia", "Para cuándo lo necesita", ["Esta semana", "Este mes", "De 1 a 3 meses", "Solo está viendo"]),
            f.s("pago", "Forma de pago", ["Contado", "Crédito bancario", "Infonavit o Fovissste", "Por definir"]),
            f.c("precalificado", "Ya está precalificado para un crédito"),
          ],
        },
      ],
      visita: [
        { after: "propiedad", add: [f.t("cliente", "Cliente"), f.t("asesor", "Asesor que atendió"), f.t("hora", "Hora de la visita")] },
        { after: "interes", add: [f.l("gusto", "Lo que más le gustó"), f.l("objeciones", "Objeciones o dudas")] },
        { add: [f.d("seguimiento", "Fecha de seguimiento")] },
      ],
    },
    add: [
      {
        id: "ficha-propiedad",
        name: "Ficha de propiedad",
        description: "Datos de la propiedad que captas para venderla o rentarla.",
        icon: "home",
        fields: [
          f.fecha("Fecha de captación"),
          f.t("direccion", "Dirección o colonia", true),
          f.s("tipo", "Tipo", ["Casa", "Departamento", "Terreno", "Local", "Oficina", "Bodega"], true),
          f.s("operacion", "Operación", ["Venta", "Renta", "Venta o renta"], true),
          f.n("precio", "Precio (MXN)", true),
          f.n("terreno", "Terreno (m²)"),
          f.n("construccion", "Construcción (m²)"),
          f.n("recamaras", "Recámaras"),
          f.n("banos", "Baños"),
          f.n("estacionamientos", "Estacionamientos"),
          f.n("antiguedad", "Antigüedad (años)"),
          f.s("escrituras", "Situación legal", ["Escriturada", "En trámite", "Con crédito vigente", "Por revisar"]),
          f.n("comision", "Comisión pactada (%)"),
          f.c("exclusiva", "Contrato de exclusiva firmado"),
          f.l("amenidades", "Amenidades y características"),
          f.t("propietario", "Propietario (nombre y teléfono)"),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "oferta-apartado",
        name: "Oferta o apartado",
        description: "Propiedad, oferta del cliente, apartado y condiciones.",
        icon: "key",
        fields: [
          f.fecha("Fecha"),
          f.t("propiedad", "Propiedad", true),
          f.t("cliente", "Cliente", true),
          f.n("oferta", "Oferta (MXN)", true),
          f.n("apartado", "Monto del apartado (MXN)"),
          f.s("pago", "Forma de pago", ["Contado", "Crédito bancario", "Infonavit o Fovissste", "Mixto"], true),
          f.d("limite", "Fecha límite para formalizar"),
          f.l("condiciones", "Condiciones"),
          f.s("estado", "Estado", ["Enviada al propietario", "Contraoferta", "Aceptada", "Rechazada", "Vencida"], true),
        ],
      },
    ],
  },

  // -------------------------------------------------------------------------------------------------------- venta de autos
  automotriz: {
    fields: {
      "ficha-vehiculo": [
        { after: "modelo", add: [f.t("version", "Versión")] },
        {
          after: "anio",
          add: [f.s("transmision", "Transmisión", ["Manual", "Automática"]), f.s("combustible", "Combustible", ["Gasolina", "Diésel", "Híbrido", "Eléctrico"])],
        },
        {
          after: "color",
          add: [
            f.n("propietarios", "Número de propietarios"),
            f.s("factura", "Factura", ["Original", "De agencia", "De reventa"]),
            f.c("tenencias", "Tenencias al corriente"),
            f.c("verificacion", "Verificación vigente"),
            f.n("precio", "Precio de lista (MXN)"),
            f.n("precio_min", "Precio mínimo aceptable (MXN)"),
            f.s("estatus", "Estatus", ["Disponible", "Apartado", "Vendido", "En preparación"], true),
          ],
        },
      ],
      "orden-servicio": [{ after: "falla", add: [f.s("prioridad", "Prioridad", ["Normal", "Urgente"]), f.d("entrega", "Fecha estimada de entrega")] }],
    },
    add: [
      {
        id: "prueba-manejo",
        name: "Prueba de manejo",
        description: "Unidad, cliente, licencia y cómo le fue.",
        icon: "car",
        fields: [
          f.fecha("Fecha de la prueba"),
          f.t("unidad", "Unidad", true),
          f.t("cliente", "Cliente", true),
          f.c("licencia", "Presentó licencia vigente"),
          f.c("identificacion", "Se dejó identificación"),
          f.t("vendedor", "Vendedor que acompañó"),
          f.n("km", "Kilometraje al salir"),
          f.l("comentarios", "Comentarios del cliente"),
          f.s("interes", "Interés", ["Alto", "Medio", "Bajo"], true),
          f.s("siguiente", "Siguiente paso", ["Cotizar", "Apartar", "Dar seguimiento", "Sin interés"], true),
        ],
      },
      {
        id: "apartado-unidad",
        name: "Apartado de unidad",
        description: "Anticipo, forma de pago y auto a cuenta.",
        icon: "wallet",
        fields: [
          f.fecha("Fecha del apartado"),
          f.t("unidad", "Unidad", true),
          f.t("cliente", "Cliente", true),
          f.n("anticipo", "Anticipo (MXN)", true),
          f.s("pago", "Forma de pago", ["Contado", "Crédito", "Mixto"], true),
          f.d("limite", "Fecha límite para liquidar"),
          f.h("h1", "Auto a cuenta"),
          f.t("cuenta_auto", "Marca y modelo"),
          f.n("cuenta_anio", "Año"),
          f.n("cuenta_km", "Kilometraje"),
          f.n("cuenta_valor", "Valor estimado (MXN)"),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },

  // ------------------------------------------------------------------------------------------------- agencias de viajes
  turismo: {
    fields: {
      reserva: [{ add: [f.s("estado", "Estado", ["Pendiente de pago", "Anticipo recibido", "Pagada", "Cancelada"], true), f.t("confirmacion", "Folio o confirmación"), f.d("limite", "Fecha límite de pago"), f.n("total", "Total (MXN)")] }],
      evento: [{ add: [f.t("contacto", "Contacto del evento"), f.n("anticipo", "Anticipo (MXN)"), f.s("estado", "Estado", ["Cotizado", "Apartado", "Pagado", "Realizado"])] }],
    },
    add: [
      {
        id: "cotizacion-viaje",
        name: "Cotización de viaje",
        description: "Destino, fechas, viajeros y costo por persona.",
        icon: "file",
        fields: [
          f.fecha("Fecha de la cotización"),
          f.t("destino", "Destino", true),
          f.d("salida", "Fecha de salida"),
          f.d("regreso", "Fecha de regreso"),
          f.n("adultos", "Adultos"),
          f.n("menores", "Menores"),
          f.t("edades", "Edades de los menores"),
          f.t("hospedaje", "Hospedaje"),
          f.t("transporte", "Transporte (vuelo, autobús…)"),
          f.l("incluye", "Qué incluye"),
          f.l("noincluye", "Qué no incluye"),
          f.n("por_persona", "Precio por persona (MXN)"),
          f.n("total", "Total (MXN)"),
          f.n("anticipo", "Anticipo para apartar (MXN)"),
          f.d("vigencia", "Vigencia de la cotización"),
          f.s("estado", "Estado", SINO_ESTADO_COT, true),
        ],
      },
      {
        id: "pasajeros",
        name: "Datos de pasajeros",
        description: "Nombre, documento y requerimientos de cada viajero.",
        icon: "briefcase",
        fields: [
          f.t("nombre", "Nombre completo (como en el documento)", true),
          f.d("nacimiento", "Fecha de nacimiento"),
          f.s("documento", "Documento", ["INE", "Pasaporte", "Visa", "Acta de nacimiento (menor)"], true),
          f.t("numero", "Número del documento"),
          f.d("vencimiento", "Vencimiento del documento"),
          f.t("nacionalidad", "Nacionalidad"),
          f.l("alergias", "Alergias o requerimientos médicos"),
          f.l("alimentos", "Preferencias de alimentos"),
          f.t("emergencia", "Contacto de emergencia (nombre y teléfono)"),
        ],
      },
    ],
  },

  // ------------------------------------------------------------------------------------------------------ venta de cursos
  educacion: {
    fields: {
      "expediente-alumno": [
        {
          after: "contacto",
          add: [
            f.d("nacimiento", "Fecha de nacimiento"),
            f.s("modalidad", "Modalidad", ["Presencial", "En línea", "Híbrida"]),
            f.t("grupo", "Grupo u horario"),
            f.t("medio", "Cómo se enteró"),
            f.l("objetivo", "Objetivo del alumno"),
          ],
        },
      ],
      "seguimiento-academico": [
        { after: "avance", add: [f.n("asistencia", "Asistencia (%)"), f.n("calificacion", "Calificación")] },
        { after: "tarea", add: [f.c("entregada", "Tarea entregada")] },
        { add: [f.d("proxima", "Próxima sesión o evaluación"), f.c("avisar", "Avisar al tutor")] },
      ],
    },
    add: [
      {
        id: "inscripcion",
        name: "Inscripción",
        description: "Curso, grupo, forma de pago y datos del tutor.",
        icon: "graduation",
        fields: [
          f.fecha("Fecha de inscripción"),
          f.t("alumno", "Alumno", true),
          f.t("curso", "Curso o programa", true),
          f.t("grupo", "Grupo u horario"),
          f.s("modalidad", "Modalidad", ["Presencial", "En línea", "Híbrida"], true),
          f.d("inicio", "Fecha de inicio"),
          f.n("costo", "Costo (MXN)"),
          f.n("descuento", "Descuento o beca (%)"),
          f.s("pago", "Forma de pago", ["Contado", "Mensualidades", "Transferencia", "Tarjeta"], true),
          f.n("anticipo", "Anticipo (MXN)"),
          f.t("tutor", "Tutor (si es menor)"),
          f.t("contacto", "Teléfono o correo de contacto"),
          f.c("reglamento", "Aceptó el reglamento y los términos"),
          f.s("estado", "Estado", ["Pendiente de pago", "Inscrito", "Baja"], true),
        ],
      },
      {
        id: "llamada-orientacion",
        name: "Llamada de orientación",
        description: "Lo que el interesado busca y qué curso le conviene.",
        icon: "book",
        fields: [
          f.fecha("Fecha de la llamada"),
          f.t("interesado", "Interesado", true),
          f.t("interes", "Curso de interés"),
          f.l("objetivo", "Qué quiere lograr", true),
          f.t("nivel", "Nivel o experiencia actual"),
          f.s("tiempo", "Tiempo disponible", ["Menos de 3 horas por semana", "De 3 a 6 horas por semana", "Más de 6 horas por semana"]),
          f.n("presupuesto", "Presupuesto (MXN)"),
          f.l("objeciones", "Dudas u objeciones"),
          f.t("recomendado", "Curso recomendado"),
          f.s("siguiente", "Siguiente paso", ["Inscribirse", "Clase muestra", "Dar seguimiento", "Sin interés"], true),
          f.d("seguimiento", "Fecha de seguimiento"),
        ],
      },
    ],
  },

  // -------------------------------------------------------------------------------------------------- salón y barbería
  belleza: {
    borrow: ["barberia"],
    fields: {
      "ficha-cliente": [
        { after: "tipo", add: [f.t("largo", "Largo o estado actual")] },
        { after: "alergias", add: [f.s("parche", "Prueba de parche", ["No aplica", "Hecha y sin reacción", "Pendiente"])] },
        { after: "preferencias", add: [f.t("cumple", "Cumpleaños"), f.t("estilista", "Estilista de preferencia"), f.c("fotos", "Autoriza fotos del resultado")] },
      ],
      "historial-servicios": [
        { after: "servicio", add: [f.t("estilista", "Estilista"), f.n("precio", "Precio cobrado (MXN)")] },
        { after: "resultado", add: [f.s("satisfaccion", "Satisfacción", ["Excelente", "Buena", "Regular", "Mala"])] },
      ],
    },
    add: [
      {
        id: "formula-color",
        name: "Fórmula de color",
        description: "Base, tono, mezcla y tiempos para repetir el mismo color.",
        icon: "paint",
        fields: [
          f.fecha("Fecha"),
          f.t("nivel", "Nivel y tono actual del cabello"),
          f.t("deseado", "Tono deseado", true),
          f.t("marca", "Marca y línea de color"),
          f.l("mezcla", "Mezcla (productos y proporciones)", true),
          f.s("oxidante", "Oxidante (volúmenes)", ["10", "20", "30", "40"]),
          f.n("tiempo", "Tiempo de aplicación (min)"),
          f.c("decoloracion", "Llevó decoloración"),
          f.l("resultado", "Resultado"),
          f.t("estilista", "Estilista"),
          f.d("retoque", "Retoque sugerido"),
        ],
      },
      {
        id: "paquete-evento",
        name: "Paquete de evento",
        description: "Novia, XV años o evento: servicios, personas y anticipo.",
        icon: "party",
        fields: [
          f.fecha("Fecha de la cotización"),
          f.d("evento", "Fecha del evento", true),
          f.s("tipo", "Tipo de evento", ["Novia", "XV años", "Graduación", "Sesión de fotos", "Otro"], true),
          f.n("personas", "Personas a atender"),
          f.l("servicios", "Servicios incluidos", true),
          f.t("hora", "Hora y lugar"),
          f.n("total", "Total (MXN)"),
          f.n("anticipo", "Anticipo (MXN)"),
          f.s("estado", "Estado", ["Cotizado", "Apartado", "Pagado", "Realizado"], true),
          f.l("notas", "Notas"),
        ],
      },
    ],
  },

  // -------------------------------------------------------------------------------------------- taller y servicios técnicos
  taller_mecanico: {
    add: [
      {
        id: "presupuesto-reparacion",
        name: "Presupuesto de reparación",
        description: "Refacciones, mano de obra y autorización del cliente.",
        icon: "calculator",
        fields: [
          f.fecha("Fecha del presupuesto"),
          f.t("vehiculo", "Vehículo y placas", true),
          f.l("diagnostico", "Diagnóstico", true),
          f.l("refacciones", "Refacciones (descripción y costo)"),
          f.n("refacciones_total", "Total de refacciones (MXN)"),
          f.n("mano_obra", "Mano de obra (MXN)"),
          f.n("total", "Total con IVA (MXN)", true),
          f.n("dias", "Días estimados de trabajo"),
          f.c("autorizado", "El cliente autorizó el trabajo"),
          f.t("autorizo", "Quién autorizó"),
          f.s("medio", "Cómo autorizó", ["En persona", "Por WhatsApp", "Por llamada"]),
          f.d("vigencia", "Vigencia del presupuesto"),
        ],
      },
      {
        id: "entrega-vehiculo",
        name: "Entrega del vehículo",
        description: "Trabajo realizado, garantía y cobro al entregar.",
        icon: "check",
        fields: [
          f.fecha("Fecha de entrega"),
          f.t("vehiculo", "Vehículo y placas", true),
          f.l("trabajo", "Trabajo realizado", true),
          f.c("piezas", "Se devolvieron las piezas cambiadas"),
          f.c("prueba", "Se probó con el cliente"),
          f.n("garantia", "Garantía (días)"),
          f.n("total", "Total cobrado (MXN)"),
          f.s("pago", "Forma de pago", ["Efectivo", "Tarjeta", "Transferencia", "Pendiente"], true),
          f.n("km", "Kilometraje al entregar"),
          f.d("proximo", "Próximo servicio sugerido"),
          f.l("recomendaciones", "Recomendaciones"),
        ],
      },
    ],
  },

  // ------------------------------------------------------------------------------------------------ tienda de productos
  comercio: {
    fields: {
      pedido: [
        { after: "fecha", add: [f.t("cliente", "Cliente", true)] },
        { after: "direccion", add: [f.t("telefono", "Teléfono de contacto")] },
        { add: [f.s("pago", "Forma de pago", ["Efectivo", "Tarjeta", "Transferencia", "Contra entrega"]), f.n("envio", "Costo de envío (MXN)")] },
      ],
    },
    add: [
      {
        id: "envio-entrega",
        name: "Envío y entrega",
        description: "Paquetería, guía y estado de cada envío.",
        icon: "truck",
        fields: [
          f.fecha("Fecha del pedido"),
          f.t("pedido", "Pedido o cliente", true),
          f.t("direccion", "Dirección de entrega", true),
          f.s("paqueteria", "Paquetería", ["Estafeta", "DHL", "FedEx", "Paquetexpress", "Mensajería propia", "Recoge en tienda"], true),
          f.t("guia", "Número de guía"),
          f.d("envio", "Fecha de envío"),
          f.d("estimada", "Fecha estimada de entrega"),
          f.n("costo", "Costo del envío (MXN)"),
          f.s("estado", "Estado", ["Preparando", "Enviado", "En camino", "Entregado", "Incidencia"], true),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "ficha-producto",
        name: "Ficha de producto",
        description: "Clave, precio, existencia y proveedor de cada artículo.",
        icon: "package",
        fields: [
          f.t("sku", "Clave o SKU", true),
          f.t("nombre", "Nombre del producto", true),
          f.t("categoria", "Categoría"),
          f.t("variantes", "Tallas o colores"),
          f.n("costo", "Costo (MXN)"),
          f.n("precio", "Precio de venta (MXN)", true),
          f.n("existencia", "Existencia"),
          f.n("minimo", "Existencia mínima para resurtir"),
          f.t("proveedor", "Proveedor"),
          f.d("resurtido", "Último resurtido"),
          f.l("notas", "Notas"),
        ],
      },
      {
        id: "cotizacion-mayoreo",
        name: "Cotización de mayoreo",
        description: "Productos, cantidades y descuento por volumen.",
        icon: "file",
        fields: [
          f.fecha("Fecha de la cotización"),
          f.t("cliente", "Cliente", true),
          f.l("productos", "Productos y cantidades", true),
          f.n("subtotal", "Subtotal (MXN)"),
          f.n("descuento", "Descuento por volumen (%)"),
          f.n("total", "Total (MXN)", true),
          f.t("entrega", "Tiempo de entrega"),
          f.d("vigencia", "Vigencia"),
          f.s("estado", "Estado", SINO_ESTADO_COT, true),
        ],
      },
    ],
  },
};

/** Agrega `extra` a `base` tras el campo `after` (o al final si no se indica o no existe). Puro. */
export function insertFields(base: FieldDef[], after: string | undefined, extra: FieldDef[]): FieldDef[] {
  const i = after ? base.findIndex((x) => x.id === after) : -1;
  if (i < 0) return [...base, ...extra];
  return [...base.slice(0, i + 1), ...extra, ...base.slice(i + 1)];
}

/**
 * El giro ya completo: sus formatos con los campos extra, luego sus formatos nuevos y, al final, lo que toma prestado de
 * otros giros (sin repetir nombres). `source` son los giros SIN completar, de donde se toma lo prestado.
 */
export function withPlus(b: BusinessType, source: readonly BusinessType[]): BusinessType {
  const plus = GIRO_PLUS[b.id];
  if (!plus) return b;
  const own = b.utilities.map((u) => {
    const inserts = plus.fields?.[u.id];
    if (!inserts || u.tool) return u;
    return { ...u, fields: inserts.reduce((fields, ins) => insertFields(fields, ins.after, ins.add), u.fields) };
  });
  const names = new Set(own.map((u) => u.name.toLowerCase()));
  const take = (list: readonly Utility[]) =>
    list.filter((u) => {
      const k = u.name.toLowerCase();
      if (names.has(k)) return false;
      names.add(k);
      return true;
    });
  const added = take(plus.add ?? []);
  const borrowed = take((plus.borrow ?? []).flatMap((id) => source.find((s) => s.id === id)?.utilities ?? []));
  return { ...b, utilities: [...own, ...added, ...borrowed] };
}
