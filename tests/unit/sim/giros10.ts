import type { createSim } from "./harness";

/**
 * Los 10 giros más comunes del producto, todos con el MISMO núcleo: vender productos o servicios y agendar con uno o más
 * especialistas. Nada aquí es especial de un giro: cambian solo los datos (servicios, especialistas, catálogo). Si un
 * flujo funciona en uno y falla en otro, el núcleo tiene una colisión.
 */
export type Giro = {
  id: string;
  negocio: string;
  servicios: { nombre: string; min: number }[];
  especialistas: string[];
  catalogo: { kind: string; nombre: string; precio: number }[];
  /** Cómo pregunta el cliente por algo del catálogo, y a qué artículo se refiere. */
  consulta: { frase: string; nombre: string; precio: number };
};

export const GIROS: Giro[] = [
  { id: "venta de agentes de IA", negocio: "Agencia Cerebro Digital", servicios: [{ nombre: "Demo del sistema", min: 30 }], especialistas: ["Luis Prado", "Ana Ibarra"], catalogo: [{ kind: "suscripcion", nombre: "Plan Negocio chico", precio: 599 }, { kind: "suscripcion", nombre: "Plan Negocio grande", precio: 2299 }], consulta: { frase: "el Plan Negocio chico", nombre: "Plan Negocio chico", precio: 599 } },
  { id: "doctores", negocio: "Consultorio Salud Plena", servicios: [{ nombre: "Consulta general", min: 30 }, { nombre: "Chequeo anual", min: 60 }], especialistas: ["Dra. Carmen Soto", "Dr. Raúl Mena", "Dra. Elena Ríos"], catalogo: [{ kind: "servicio", nombre: "Consulta general", precio: 700 }, { kind: "servicio", nombre: "Chequeo anual", precio: 1800 }], consulta: { frase: "el chequeo anual", nombre: "Chequeo anual", precio: 1800 } },
  { id: "dentistas", negocio: "Clínica Dental Sonrisa", servicios: [{ nombre: "Limpieza dental", min: 60 }, { nombre: "Valoración", min: 30 }], especialistas: ["Dra. Marisol Vega", "Dr. Pablo Cruz"], catalogo: [{ kind: "servicio", nombre: "Limpieza dental", precio: 650 }, { kind: "servicio", nombre: "Valoración", precio: 300 }], consulta: { frase: "la limpieza dental", nombre: "Limpieza dental", precio: 650 } },
  { id: "venta de casas", negocio: "Bienes Raíces Hogar Firme", servicios: [{ nombre: "Visita a propiedad", min: 60 }], especialistas: ["Jorge Salas", "Paola Nieto"], catalogo: [{ kind: "inmueble", nombre: "Casa Lomas 3 recámaras", precio: 2450000 }, { kind: "inmueble", nombre: "Departamento Centro", precio: 1350000 }], consulta: { frase: "la Casa Lomas", nombre: "Casa Lomas 3 recámaras", precio: 2450000 } },
  { id: "venta de autos", negocio: "Autos del Valle", servicios: [{ nombre: "Prueba de manejo", min: 45 }], especialistas: ["Ricardo Luna", "Sofía Páez"], catalogo: [{ kind: "vehiculo", nombre: "Sedán Aura 2022", precio: 289000 }, { kind: "vehiculo", nombre: "Camioneta Roca 2021", precio: 459000 }], consulta: { frase: "el Sedán Aura", nombre: "Sedán Aura 2022", precio: 289000 } },
  { id: "agencia de viajes", negocio: "Viajes Horizonte", servicios: [{ nombre: "Asesoría de viaje", min: 45 }], especialistas: ["Mariana Beltrán", "Iván Olmos"], catalogo: [{ kind: "viaje", nombre: "Paquete Cancún 5 días", precio: 14900 }, { kind: "viaje", nombre: "Paquete Oaxaca 3 días", precio: 6800 }], consulta: { frase: "el Paquete Cancún", nombre: "Paquete Cancún 5 días", precio: 14900 } },
  { id: "venta de cursos", negocio: "Academia Impulsa", servicios: [{ nombre: "Llamada de orientación", min: 20 }], especialistas: ["Daniela Rojas"], catalogo: [{ kind: "curso", nombre: "Curso de Ventas Online", precio: 1490 }, { kind: "curso", nombre: "Curso de Excel Pro", precio: 890 }], consulta: { frase: "el Curso de Excel", nombre: "Curso de Excel Pro", precio: 890 } },
  { id: "salón y barbería", negocio: "Salón Estilo y Color", servicios: [{ nombre: "Corte de cabello", min: 30 }, { nombre: "Tinte completo", min: 90 }], especialistas: ["Karla Mora", "Beto Núñez", "Lupita Vera"], catalogo: [{ kind: "servicio", nombre: "Corte de cabello", precio: 250 }, { kind: "servicio", nombre: "Tinte completo", precio: 900 }], consulta: { frase: "el tinte", nombre: "Tinte completo", precio: 900 } },
  { id: "taller y servicios técnicos", negocio: "Taller Mecánico El Pistón", servicios: [{ nombre: "Diagnóstico", min: 60 }, { nombre: "Servicio mayor", min: 120 }], especialistas: ["Chuy Ortega", "Memo Ramos"], catalogo: [{ kind: "servicio", nombre: "Diagnóstico", precio: 350 }, { kind: "servicio", nombre: "Servicio mayor", precio: 2800 }], consulta: { frase: "el servicio mayor", nombre: "Servicio mayor", precio: 2800 } },
  { id: "tienda de productos", negocio: "Tienda Casa Nova", servicios: [{ nombre: "Asesoría en tienda", min: 30 }], especialistas: ["Gaby Torres"], catalogo: [{ kind: "producto", nombre: "Chamarra Alpina", precio: 1290 }, { kind: "producto", nombre: "Tenis Ruta", precio: 1650 }], consulta: { frase: "la Chamarra Alpina", nombre: "Chamarra Alpina", precio: 1290 } },
];

/** Siembra un negocio simulado con los especialistas, servicios y catálogo del giro (todo por datos, nada por giro). */
export async function sembrarGiro(sim: Awaited<ReturnType<typeof createSim>>, g: Giro) {
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const pros = g.especialistas.map((name) => ({ id: newId("agendaProfessional"), name }));
  await sim.db.insert(schema.agendaProfessional).values(
    pros.map((p) => ({ id: p.id, organizationId: sim.organizationId, name: p.name, specialty: g.servicios[0]!.nombre })) as never
  );
  await sim.db.insert(schema.agendaService).values(
    g.servicios.map((s) => ({ id: newId("agendaService"), organizationId: sim.organizationId, name: s.nombre, durationMinutes: s.min, professionalIds: pros.map((p) => p.id) })) as never
  );
  await sim.db.insert(schema.catalogItem).values(
    g.catalogo.map((c) => ({ id: newId("catalogItem"), organizationId: sim.organizationId, kind: c.kind, name: c.nombre, priceCents: Math.round(c.precio * 100) })) as never
  );
}

/**
 * Giros INVENTADOS (fase 5 del plan «una instancia por cliente»): no existen en `business-types` ni en ningún dato del
 * producto. Si todo el recorrido (agenda, ficha, precio, cobro, traspaso) funciona con ellos sin tocar el núcleo, el
 * núcleo es neutral. Formas a propósito distintas: renta por hora, un solo especialista con decimales en el precio, y
 * un giro con muchos especialistas y artículos de precio muy alto.
 */
export const GIROS_INVENTADOS: Giro[] = [
  { id: "renta de drones", negocio: "Aerovista Drones", servicios: [{ nombre: "Sesión de vuelo", min: 90 }, { nombre: "Capacitación de piloto", min: 240 }], especialistas: ["Nico Alba", "Reyna Duarte"], catalogo: [{ kind: "renta", nombre: "Dron Halcón por hora", precio: 480 }, { kind: "renta", nombre: "Paquete Boda aérea", precio: 7350 }], consulta: { frase: "el Dron Halcón", nombre: "Dron Halcón por hora", precio: 480 } },
  { id: "escuela de buceo", negocio: "Buceo Coral Azul", servicios: [{ nombre: "Bautizo de buceo", min: 120 }], especialistas: ["Tomás Quiroz"], catalogo: [{ kind: "curso", nombre: "Curso Open Water", precio: 5499.5 }, { kind: "equipo", nombre: "Renta de regulador", precio: 149.9 }], consulta: { frase: "el Curso Open Water", nombre: "Curso Open Water", precio: 5499.5 } },
  { id: "yates y embarcaciones", negocio: "Náutica Marea Alta", servicios: [{ nombre: "Recorrido de inspección", min: 75 }, { nombre: "Prueba de navegación", min: 150 }], especialistas: ["Cap. Aurelio Bravo", "Cap. Delia Fierro", "Cap. Wenceslao Pardo", "Inés Cabrera"], catalogo: [{ kind: "embarcacion", nombre: "Velero Brisa 32 pies", precio: 3890000 }, { kind: "embarcacion", nombre: "Lancha Tiburón 21", precio: 1275000 }], consulta: { frase: "el Velero Brisa", nombre: "Velero Brisa 32 pies", precio: 3890000 } },
];

/** Los 10 de siempre más los inventados: lo que recorren las pruebas «por giro». */
export const GIROS_TODOS: Giro[] = [...GIROS, ...GIROS_INVENTADOS];
