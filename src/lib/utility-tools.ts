/**
 * Calculadoras de las UTILIDADES (herramientas del giro): cada una es una definición declarativa (entradas + una función
 * pura que calcula) y una sola pantalla genérica las dibuja (`components/utilidades/utility-tool.tsx`). Agregar una
 * herramienta = una entrada en `UTILITY_TOOLS`. Todo es cálculo en el navegador: no guarda nada ni toca la base.
 *
 * Los valores son orientativos (rendimientos de obra, tablas de consumo…): cada pantalla lo dice en su nota.
 */

type ToolInput =
  | { kind: "number"; id: string; label: string; unit?: string; default: number; min?: number; step?: number; help?: string }
  | { kind: "select"; id: string; label: string; options: { value: string; label: string }[]; default: string; help?: string };

type ToolResult = { label: string; value: string; strong?: boolean; hint?: string };

export type ToolValues = Record<string, number | string>;

type UtilityToolDef = {
  id: ToolId;
  name: string;
  description: string;
  icon: ToolIcon;
  inputs: ToolInput[];
  compute: (v: ToolValues) => ToolResult[];
  /** Aviso que acompaña al resultado (rendimientos aproximados, no es consejo médico…). */
  note?: string;
};

type ToolIcon =
  | "calculator"
  | "ruler"
  | "hammer"
  | "paint"
  | "layers"
  | "percent"
  | "coins"
  | "home"
  | "heart"
  | "utensils"
  | "truck"
  | "printer"
  | "party"
  | "bed"
  | "shield"
  | "paw"
  | "wrench";

/* ------------------------------ formato ------------------------------ */

const money = (n: number) =>
  Number.isFinite(n) ? n.toLocaleString("es-MX", { style: "currency", currency: "MXN" }) : "—";
const dec = (n: number, d = 2) =>
  Number.isFinite(n) ? n.toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: d }) : "—";
const int = (n: number) => (Number.isFinite(n) ? Math.ceil(n - 1e-9).toLocaleString("es-MX") : "—");

const n = (v: ToolValues, id: string): number => {
  const x = Number(v[id]);
  return Number.isFinite(x) ? x : 0;
};
const s = (v: ToolValues, id: string): string => String(v[id] ?? "");
const pos = (x: number) => Math.max(0, x);

/** Cuota fija mensual (sistema francés). Con tasa 0 es solo capital entre meses. */
export function monthlyPayment(principal: number, annualRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
}

/** Piezas que caben en un pliego (mejor de las dos orientaciones, sin cortes en diagonal). */
export function piecesPerSheet(sheetW: number, sheetH: number, w: number, h: number): number {
  if (w <= 0 || h <= 0 || sheetW <= 0 || sheetH <= 0) return 0;
  const a = Math.floor(sheetW / w) * Math.floor(sheetH / h);
  const b = Math.floor(sheetW / h) * Math.floor(sheetH / w);
  return Math.max(a, b);
}

/* ------------------------------ herramientas ------------------------------ */

export const TOOL_IDS = [
  "madera",
  "concreto",
  "pintura",
  "piso",
  "block",
  "margen",
  "iva",
  "credito",
  "hipoteca",
  "imc",
  "calorias",
  "receta-costo",
  "flete",
  "impresion",
  "evento",
  "hospedaje",
  "seguro-prima",
  "alimento-mascota",
  "cotizador-servicio",
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

const num = (
  id: string,
  label: string,
  def: number,
  extra: { unit?: string; min?: number; step?: number; help?: string } = {}
): ToolInput => ({ kind: "number", id, label, default: def, min: 0, ...extra });

/** Materiales por m³ de concreto hecho en obra (valores usuales y aproximados). */
const CONCRETE_MIX: Record<string, { cementKg: number; sandM3: number; gravelM3: number; waterL: number }> = {
  "150": { cementKg: 330, sandM3: 0.55, gravelM3: 0.65, waterL: 190 },
  "200": { cementKg: 380, sandM3: 0.52, gravelM3: 0.63, waterL: 190 },
  "250": { cementKg: 430, sandM3: 0.5, gravelM3: 0.62, waterL: 190 },
};

const PET_FACTOR: Record<string, number> = {
  perro_cachorro: 2.0,
  perro_adulto: 1.6,
  perro_activo: 1.8,
  perro_sobrepeso: 1.0,
  gato_cachorro: 2.5,
  gato_adulto: 1.2,
  gato_sobrepeso: 0.8,
};

export const UTILITY_TOOLS: Record<ToolId, UtilityToolDef> = {
  madera: {
    id: "madera",
    name: "Cálculo de madera",
    description: "Pies tablares, metros cúbicos y costo de una lista de tablas o vigas.",
    icon: "ruler",
    inputs: [
      num("grosor", "Grosor", 1, { unit: "pulgadas", step: 0.25 }),
      num("ancho", "Ancho", 4, { unit: "pulgadas", step: 0.25 }),
      num("largo", "Largo", 2.44, { unit: "metros", step: 0.01 }),
      num("piezas", "Número de piezas", 10, { step: 1 }),
      num("merma", "Merma o desperdicio", 10, { unit: "%", step: 1 }),
      num("precio", "Precio por pie tablar", 0, { unit: "MXN", step: 0.5, help: "Opcional: déjalo en 0 si solo quieres el volumen." }),
    ],
    compute: (v) => {
      const largoFt = n(v, "largo") / 0.3048;
      const porPieza = (n(v, "grosor") * n(v, "ancho") * largoFt) / 12;
      const total = porPieza * n(v, "piezas");
      const conMerma = total * (1 + pos(n(v, "merma")) / 100);
      const out: ToolResult[] = [
        { label: "Pies tablares por pieza", value: dec(porPieza) },
        { label: "Pies tablares (sin merma)", value: dec(total) },
        { label: "Pies tablares a comprar (con merma)", value: dec(conMerma), strong: true },
        { label: "Volumen", value: `${dec(conMerma * 0.00235974, 3)} m³` },
      ];
      if (n(v, "precio") > 0) out.push({ label: "Costo estimado", value: money(conMerma * n(v, "precio")), strong: true });
      return out;
    },
    note: "Pie tablar = 1 pulgada × 12 pulgadas × 12 pulgadas. Los largos se convierten de metros a pies.",
  },
  concreto: {
    id: "concreto",
    name: "Cálculo de concreto",
    description: "Metros cúbicos y materiales (cemento, arena, grava y agua) para una losa, firme o zapata.",
    icon: "layers",
    inputs: [
      num("largo", "Largo", 5, { unit: "metros", step: 0.1 }),
      num("ancho", "Ancho", 4, { unit: "metros", step: 0.1 }),
      num("espesor", "Espesor", 10, { unit: "cm", step: 1 }),
      num("desperdicio", "Desperdicio", 5, { unit: "%", step: 1 }),
      {
        kind: "select",
        id: "fc",
        label: "Resistencia (f'c)",
        default: "200",
        options: [
          { value: "150", label: "150 kg/cm² (firmes y banquetas)" },
          { value: "200", label: "200 kg/cm² (losas y castillos)" },
          { value: "250", label: "250 kg/cm² (columnas y trabes)" },
        ],
      },
    ],
    compute: (v) => {
      const vol = ((n(v, "largo") * n(v, "ancho") * n(v, "espesor")) / 100) * (1 + pos(n(v, "desperdicio")) / 100);
      const mix = CONCRETE_MIX[s(v, "fc")] ?? CONCRETE_MIX["200"]!;
      const cement = vol * mix.cementKg;
      return [
        { label: "Concreto necesario", value: `${dec(vol, 2)} m³`, strong: true },
        { label: "Cemento", value: `${int(cement)} kg`, hint: `${int(cement / 50)} bultos de 50 kg` },
        { label: "Arena", value: `${dec(vol * mix.sandM3, 2)} m³` },
        { label: "Grava", value: `${dec(vol * mix.gravelM3, 2)} m³` },
        { label: "Agua", value: `${int(vol * mix.waterL)} litros` },
      ];
    },
    note: "Dosificaciones aproximadas para concreto hecho en obra; confirma con tu ingeniero o proveedor.",
  },
  pintura: {
    id: "pintura",
    name: "Cálculo de pintura",
    description: "Litros, cubetas y galones de pintura para una superficie.",
    icon: "paint",
    inputs: [
      num("area", "Superficie a pintar", 40, { unit: "m²", step: 1 }),
      num("huecos", "Puertas y ventanas a descontar", 4, { unit: "m²", step: 0.5 }),
      num("manos", "Manos de pintura", 2, { step: 1 }),
      num("rendimiento", "Rendimiento de la pintura", 10, { unit: "m² por litro", step: 0.5, help: "Viene en la etiqueta; entre 8 y 12 es común." }),
    ],
    compute: (v) => {
      const neta = pos(n(v, "area") - n(v, "huecos"));
      const litros = n(v, "rendimiento") > 0 ? (neta * Math.max(1, n(v, "manos"))) / n(v, "rendimiento") : 0;
      return [
        { label: "Superficie neta", value: `${dec(neta)} m²` },
        { label: "Pintura necesaria", value: `${dec(litros, 1)} litros`, strong: true },
        { label: "Cubetas de 19 litros", value: dec(litros / 19, 1), hint: `Compra ${int(litros / 19)}` },
        { label: "Galones de 3.8 litros", value: dec(litros / 3.785, 1), hint: `Compra ${int(litros / 3.785)}` },
      ];
    },
    note: "Más una mano de sellador en superficies nuevas. El rendimiento real depende de la superficie.",
  },
  piso: {
    id: "piso",
    name: "Cálculo de piso y azulejo",
    description: "Piezas, cajas y pegazulejo para cubrir una superficie.",
    icon: "layers",
    inputs: [
      num("area", "Superficie a cubrir", 20, { unit: "m²", step: 0.5 }),
      num("largo", "Largo de la pieza", 60, { unit: "cm", step: 1 }),
      num("ancho", "Ancho de la pieza", 60, { unit: "cm", step: 1 }),
      num("merma", "Merma por cortes", 10, { unit: "%", step: 1 }),
      num("porCaja", "Piezas por caja", 0, { step: 1, help: "Déjalo en 0 si se vende por pieza." }),
    ],
    compute: (v) => {
      const pieceM2 = (n(v, "largo") * n(v, "ancho")) / 10000;
      const area = n(v, "area") * (1 + pos(n(v, "merma")) / 100);
      const pieces = pieceM2 > 0 ? area / pieceM2 : 0;
      const out: ToolResult[] = [
        { label: "Superficie con merma", value: `${dec(area)} m²` },
        { label: "Piezas", value: int(pieces), strong: true },
      ];
      if (n(v, "porCaja") > 0) {
        const boxes = Math.ceil(pieces / n(v, "porCaja") - 1e-9);
        out.push({ label: "Cajas", value: String(boxes), strong: true, hint: `${dec(boxes * n(v, "porCaja") * pieceM2)} m² comprados` });
      }
      out.push({ label: "Pegazulejo (≈ 4 kg por m²)", value: `${int((n(v, "area") * 4) / 20)} bultos de 20 kg` });
      return out;
    },
    note: "El consumo de pegazulejo es aproximado; depende del formato de la pieza y del llana usada.",
  },
  block: {
    id: "block",
    name: "Cálculo de block para muro",
    description: "Piezas de block para levantar un muro, descontando puertas y ventanas.",
    icon: "home",
    inputs: [
      num("largo", "Largo del muro", 6, { unit: "metros", step: 0.1 }),
      num("alto", "Alto del muro", 2.5, { unit: "metros", step: 0.1 }),
      num("huecos", "Puertas y ventanas a descontar", 2, { unit: "m²", step: 0.5 }),
      num("merma", "Merma", 5, { unit: "%", step: 1 }),
      num("precio", "Precio por pieza", 0, { unit: "MXN", step: 0.5, help: "Opcional." }),
    ],
    compute: (v) => {
      const area = pos(n(v, "largo") * n(v, "alto") - n(v, "huecos"));
      const pieces = area * 12.5 * (1 + pos(n(v, "merma")) / 100);
      const out: ToolResult[] = [
        { label: "Superficie del muro", value: `${dec(area)} m²` },
        { label: "Block de 20 × 40 cm", value: `${int(pieces)} piezas`, strong: true, hint: "12.5 piezas por m²" },
      ];
      if (n(v, "precio") > 0) out.push({ label: "Costo del block", value: money(Math.ceil(pieces) * n(v, "precio")), strong: true });
      return out;
    },
    note: "Considera 12.5 piezas por m² (block de 20 × 40 cm). El mortero y el refuerzo se calculan aparte.",
  },
  margen: {
    id: "margen",
    name: "Precio de venta por margen",
    description: "De tu costo y el margen que quieres, el precio de venta con y sin IVA.",
    icon: "percent",
    inputs: [
      num("costo", "Costo del producto", 100, { unit: "MXN", step: 1 }),
      num("margen", "Margen deseado sobre el precio", 30, { unit: "%", step: 1, help: "Ganancia como % del precio de venta." }),
      num("iva", "IVA", 16, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const m = Math.min(Math.max(n(v, "margen"), 0), 95) / 100;
      const price = n(v, "costo") / (1 - m);
      const profit = price - n(v, "costo");
      return [
        { label: "Precio de venta (sin IVA)", value: money(price), strong: true },
        { label: "Precio con IVA", value: money(price * (1 + pos(n(v, "iva")) / 100)), strong: true },
        { label: "Utilidad por pieza", value: money(profit) },
        { label: "Sobre el costo (markup)", value: `${dec(n(v, "costo") > 0 ? (profit / n(v, "costo")) * 100 : 0, 1)} %` },
      ];
    },
  },
  iva: {
    id: "iva",
    name: "Calculadora de IVA",
    description: "Agrega el IVA a un subtotal o desglósalo de un total.",
    icon: "percent",
    inputs: [
      {
        kind: "select",
        id: "modo",
        label: "¿Qué quieres hacer?",
        default: "agregar",
        options: [
          { value: "agregar", label: "Agregar IVA a un subtotal" },
          { value: "desglosar", label: "Desglosar el IVA de un total" },
        ],
      },
      num("monto", "Monto", 1000, { unit: "MXN", step: 1 }),
      {
        kind: "select",
        id: "tasa",
        label: "Tasa",
        default: "16",
        options: [
          { value: "16", label: "16 %" },
          { value: "8", label: "8 % (frontera)" },
          { value: "0", label: "0 %" },
        ],
      },
    ],
    compute: (v) => {
      const rate = Number(s(v, "tasa")) / 100;
      const amount = n(v, "monto");
      const sub = s(v, "modo") === "desglosar" ? amount / (1 + rate) : amount;
      const iva = sub * rate;
      return [
        { label: "Subtotal", value: money(sub) },
        { label: `IVA (${dec(rate * 100, 0)} %)`, value: money(iva) },
        { label: "Total", value: money(sub + iva), strong: true },
      ];
    },
  },
  credito: {
    id: "credito",
    name: "Simulador de crédito",
    description: "Mensualidad, intereses y total a pagar de un préstamo.",
    icon: "coins",
    inputs: [
      num("monto", "Monto del crédito", 50000, { unit: "MXN", step: 1000 }),
      num("tasa", "Tasa anual", 36, { unit: "%", step: 0.5 }),
      num("plazo", "Plazo", 12, { unit: "meses", step: 1 }),
      num("comision", "Comisión por apertura", 0, { unit: "%", step: 0.5 }),
    ],
    compute: (v) => {
      const pmt = monthlyPayment(n(v, "monto"), n(v, "tasa"), n(v, "plazo"));
      const total = pmt * n(v, "plazo");
      const fee = (n(v, "monto") * pos(n(v, "comision"))) / 100;
      return [
        { label: "Mensualidad", value: money(pmt), strong: true },
        { label: "Intereses totales", value: money(pos(total - n(v, "monto"))) },
        { label: "Total a pagar", value: money(total), strong: true },
        ...(fee > 0 ? [{ label: "Comisión por apertura", value: money(fee) }, { label: "Costo total con comisión", value: money(total + fee) }] : []),
      ];
    },
    note: "Cuota fija, sin IVA sobre intereses, seguros ni otros cargos. No es una oferta: es una simulación.",
  },
  hipoteca: {
    id: "hipoteca",
    name: "Simulador hipotecario",
    description: "Enganche, mensualidad, ingreso requerido y gastos para comprar una vivienda.",
    icon: "home",
    inputs: [
      num("valor", "Valor de la vivienda", 1500000, { unit: "MXN", step: 10000 }),
      num("enganche", "Enganche", 20, { unit: "%", step: 1 }),
      num("tasa", "Tasa anual", 11, { unit: "%", step: 0.1 }),
      num("anios", "Plazo", 20, { unit: "años", step: 1 }),
      num("gastos", "Gastos de escrituración", 5, { unit: "% del valor", step: 0.5 }),
    ],
    compute: (v) => {
      const down = (n(v, "valor") * pos(n(v, "enganche"))) / 100;
      const loan = pos(n(v, "valor") - down);
      const months = n(v, "anios") * 12;
      const pmt = monthlyPayment(loan, n(v, "tasa"), months);
      const fees = (n(v, "valor") * pos(n(v, "gastos"))) / 100;
      return [
        { label: "Enganche", value: money(down) },
        { label: "Monto del crédito", value: money(loan) },
        { label: "Mensualidad", value: money(pmt), strong: true },
        { label: "Ingreso mensual requerido", value: money(pmt / 0.3), hint: "Si la mensualidad es el 30 % del ingreso" },
        { label: "Intereses durante el crédito", value: money(pos(pmt * months - loan)) },
        { label: "Gastos de escrituración", value: money(fees) },
        { label: "Dinero inicial (enganche + gastos)", value: money(down + fees), strong: true },
      ];
    },
    note: "Simulación con cuota fija; no incluye seguros ni avalúo. La institución define las condiciones reales.",
  },
  imc: {
    id: "imc",
    name: "Índice de masa corporal (IMC)",
    description: "IMC, categoría y rango de peso saludable.",
    icon: "heart",
    inputs: [num("peso", "Peso", 70, { unit: "kg", step: 0.5 }), num("estatura", "Estatura", 170, { unit: "cm", step: 1 })],
    compute: (v) => {
      const m = n(v, "estatura") / 100;
      if (m <= 0 || n(v, "peso") <= 0) return [{ label: "IMC", value: "—" }];
      const imc = n(v, "peso") / (m * m);
      const cat =
        imc < 18.5 ? "Bajo peso" : imc < 25 ? "Peso normal" : imc < 30 ? "Sobrepeso" : imc < 35 ? "Obesidad grado I" : imc < 40 ? "Obesidad grado II" : "Obesidad grado III";
      return [
        { label: "IMC", value: dec(imc, 1), strong: true },
        { label: "Categoría (OMS)", value: cat, strong: true },
        { label: "Peso saludable para esta estatura", value: `${dec(18.5 * m * m, 1)} – ${dec(24.9 * m * m, 1)} kg` },
      ];
    },
    note: "El IMC es una referencia general; no sustituye la valoración de un profesional de la salud.",
  },
  calorias: {
    id: "calorias",
    name: "Calorías diarias",
    description: "Metabolismo basal y calorías para mantener, bajar o subir de peso.",
    icon: "heart",
    inputs: [
      {
        kind: "select",
        id: "sexo",
        label: "Sexo",
        default: "m",
        options: [
          { value: "m", label: "Hombre" },
          { value: "f", label: "Mujer" },
        ],
      },
      num("edad", "Edad", 30, { unit: "años", step: 1 }),
      num("peso", "Peso", 70, { unit: "kg", step: 0.5 }),
      num("estatura", "Estatura", 170, { unit: "cm", step: 1 }),
      {
        kind: "select",
        id: "actividad",
        label: "Actividad física",
        default: "1.55",
        options: [
          { value: "1.2", label: "Sedentaria (casi nada de ejercicio)" },
          { value: "1.375", label: "Ligera (1–3 días por semana)" },
          { value: "1.55", label: "Moderada (3–5 días por semana)" },
          { value: "1.725", label: "Alta (6–7 días por semana)" },
          { value: "1.9", label: "Muy alta (entrenamiento doble)" },
        ],
      },
    ],
    compute: (v) => {
      const bmr = 10 * n(v, "peso") + 6.25 * n(v, "estatura") - 5 * n(v, "edad") + (s(v, "sexo") === "f" ? -161 : 5);
      const keep = bmr * Number(s(v, "actividad"));
      return [
        { label: "Metabolismo basal", value: `${int(bmr)} kcal` },
        { label: "Para mantener el peso", value: `${int(keep)} kcal`, strong: true },
        { label: "Para bajar de peso (−500)", value: `${int(keep - 500)} kcal` },
        { label: "Para subir de peso (+300)", value: `${int(keep + 300)} kcal` },
      ];
    },
    note: "Fórmula de Mifflin-St Jeor: estimación general, no un plan de alimentación.",
  },
  "receta-costo": {
    id: "receta-costo",
    name: "Costeo de receta o platillo",
    description: "Costo por porción o pieza y precio de venta sugerido.",
    icon: "utensils",
    inputs: [
      num("ingredientes", "Costo de los ingredientes", 300, { unit: "MXN", step: 1 }),
      num("otros", "Otros costos (gas, empaque, mano de obra)", 60, { unit: "MXN", step: 1 }),
      num("rendimiento", "Porciones o piezas que rinde", 12, { step: 1 }),
      num("margen", "Margen deseado sobre el precio", 65, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const total = n(v, "ingredientes") + n(v, "otros");
      const per = n(v, "rendimiento") > 0 ? total / n(v, "rendimiento") : 0;
      const m = Math.min(Math.max(n(v, "margen"), 0), 95) / 100;
      const price = per / (1 - m);
      return [
        { label: "Costo total", value: money(total) },
        { label: "Costo por porción o pieza", value: money(per), strong: true },
        { label: "Precio de venta sugerido", value: money(price), strong: true },
        { label: "Costo de ingredientes sobre el precio", value: `${dec(price > 0 ? ((n(v, "ingredientes") / Math.max(1, n(v, "rendimiento"))) / price) * 100 : 0, 1)} %` },
      ];
    },
  },
  flete: {
    id: "flete",
    name: "Cotizador de flete o mudanza",
    description: "Costo de un servicio por distancia, ayudantes y horas de maniobra.",
    icon: "truck",
    inputs: [
      num("km", "Distancia (ida y vuelta)", 30, { unit: "km", step: 1 }),
      num("tarifaKm", "Tarifa por kilómetro", 18, { unit: "MXN", step: 0.5 }),
      num("ayudantes", "Ayudantes", 2, { step: 1 }),
      num("horas", "Horas de maniobra", 3, { step: 0.5 }),
      num("tarifaHora", "Tarifa por hora de cada ayudante", 120, { unit: "MXN", step: 5 }),
      num("extras", "Casetas, empaque y otros", 0, { unit: "MXN", step: 10 }),
      num("margen", "Utilidad", 25, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const cost = n(v, "km") * n(v, "tarifaKm") + n(v, "ayudantes") * n(v, "horas") * n(v, "tarifaHora") + n(v, "extras");
      const total = cost * (1 + pos(n(v, "margen")) / 100);
      return [
        { label: "Costo del servicio", value: money(cost) },
        { label: "Precio al cliente", value: money(total), strong: true },
        { label: "Anticipo sugerido (50 %)", value: money(total / 2) },
      ];
    },
  },
  impresion: {
    id: "impresion",
    name: "Cálculo de impresión",
    description: "Piezas por pliego, pliegos a comprar y precio por pieza.",
    icon: "printer",
    inputs: [
      num("cantidad", "Cantidad de piezas", 1000, { step: 50 }),
      num("w", "Ancho de la pieza", 9, { unit: "cm", step: 0.5 }),
      num("h", "Alto de la pieza", 5.5, { unit: "cm", step: 0.5 }),
      num("sheetW", "Ancho del pliego", 90, { unit: "cm", step: 1 }),
      num("sheetH", "Alto del pliego", 64, { unit: "cm", step: 1 }),
      num("merma", "Merma de impresión", 8, { unit: "%", step: 1 }),
      num("precioPliego", "Precio del pliego", 12, { unit: "MXN", step: 0.5 }),
      num("impresion", "Costo de impresión por pliego", 6, { unit: "MXN", step: 0.5 }),
      num("margen", "Utilidad", 40, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const per = piecesPerSheet(n(v, "sheetW"), n(v, "sheetH"), n(v, "w"), n(v, "h"));
      if (per === 0) return [{ label: "Piezas por pliego", value: "La pieza no cabe en el pliego", strong: true }];
      const sheets = Math.ceil((n(v, "cantidad") / per) * (1 + pos(n(v, "merma")) / 100) - 1e-9);
      const cost = sheets * (n(v, "precioPliego") + n(v, "impresion"));
      const total = cost * (1 + pos(n(v, "margen")) / 100);
      return [
        { label: "Piezas por pliego", value: String(per) },
        { label: "Pliegos a comprar", value: String(sheets), strong: true },
        { label: "Costo", value: money(cost) },
        { label: "Precio al cliente", value: money(total), strong: true },
        { label: "Precio por pieza", value: money(n(v, "cantidad") > 0 ? total / n(v, "cantidad") : 0) },
      ];
    },
    note: "No incluye acabados (suaje, laminado, doblez) ni el diseño.",
  },
  evento: {
    id: "evento",
    name: "Cotizador de evento",
    description: "Total por invitados, renta del salón, extras, servicio e IVA.",
    icon: "party",
    inputs: [
      num("invitados", "Invitados", 100, { step: 5 }),
      num("porPersona", "Costo por persona (banquete)", 450, { unit: "MXN", step: 10 }),
      num("renta", "Renta del salón", 15000, { unit: "MXN", step: 500 }),
      num("extras", "Extras (decoración, música, mobiliario)", 8000, { unit: "MXN", step: 500 }),
      num("servicio", "Servicio o propina", 10, { unit: "%", step: 1 }),
      num("iva", "IVA", 16, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const sub = n(v, "invitados") * n(v, "porPersona") + n(v, "renta") + n(v, "extras");
      const service = (sub * pos(n(v, "servicio"))) / 100;
      const iva = ((sub + service) * pos(n(v, "iva"))) / 100;
      const total = sub + service + iva;
      return [
        { label: "Subtotal", value: money(sub) },
        { label: "Servicio", value: money(service) },
        { label: "IVA", value: money(iva) },
        { label: "Total del evento", value: money(total), strong: true },
        { label: "Por invitado", value: money(n(v, "invitados") > 0 ? total / n(v, "invitados") : 0) },
        { label: "Anticipo sugerido (50 %)", value: money(total / 2) },
      ];
    },
  },
  hospedaje: {
    id: "hospedaje",
    name: "Cotizador de hospedaje",
    description: "Total de una estancia: noches, habitaciones, IVA e impuesto de hospedaje.",
    icon: "bed",
    inputs: [
      num("noches", "Noches", 2, { step: 1 }),
      num("habitaciones", "Habitaciones", 1, { step: 1 }),
      num("tarifa", "Tarifa por noche (por habitación)", 1500, { unit: "MXN", step: 50 }),
      num("iva", "IVA", 16, { unit: "%", step: 1 }),
      num("ish", "Impuesto al hospedaje", 3, { unit: "%", step: 0.5, help: "Cambia según el estado; confírmalo con tu contador." }),
    ],
    compute: (v) => {
      const sub = n(v, "noches") * n(v, "habitaciones") * n(v, "tarifa");
      const iva = (sub * pos(n(v, "iva"))) / 100;
      const ish = (sub * pos(n(v, "ish"))) / 100;
      const total = sub + iva + ish;
      return [
        { label: "Hospedaje", value: money(sub) },
        { label: "IVA", value: money(iva) },
        { label: "Impuesto al hospedaje", value: money(ish) },
        { label: "Total de la estancia", value: money(total), strong: true },
        { label: "Por noche", value: money(n(v, "noches") > 0 ? total / n(v, "noches") : 0) },
      ];
    },
  },
  "seguro-prima": {
    id: "seguro-prima",
    name: "Prima y comisión",
    description: "Prima por pago según la forma de pago y comisión estimada.",
    icon: "shield",
    inputs: [
      num("prima", "Prima anual", 12000, { unit: "MXN", step: 100 }),
      {
        kind: "select",
        id: "pagos",
        label: "Forma de pago",
        default: "1",
        options: [
          { value: "1", label: "Anual (1 pago)" },
          { value: "2", label: "Semestral (2 pagos)" },
          { value: "4", label: "Trimestral (4 pagos)" },
          { value: "12", label: "Mensual (12 pagos)" },
        ],
      },
      num("recargo", "Recargo por pago fraccionado", 0, { unit: "%", step: 0.5, help: "Lo fija la aseguradora." }),
      num("comision", "Tu comisión sobre la prima", 10, { unit: "%", step: 0.5 }),
    ],
    compute: (v) => {
      const pays = Math.max(1, Number(s(v, "pagos")));
      const withSurcharge = pays === 1 ? n(v, "prima") : n(v, "prima") * (1 + pos(n(v, "recargo")) / 100);
      return [
        { label: "Prima por pago", value: money(withSurcharge / pays), strong: true },
        { label: "Total del año", value: money(withSurcharge) },
        { label: "Comisión estimada", value: money((n(v, "prima") * pos(n(v, "comision"))) / 100) },
      ];
    },
  },
  "alimento-mascota": {
    id: "alimento-mascota",
    name: "Ración de alimento para mascotas",
    description: "Gramos al día y cuánto dura un bulto, según el peso y la etapa.",
    icon: "paw",
    inputs: [
      {
        kind: "select",
        id: "etapa",
        label: "Mascota",
        default: "perro_adulto",
        options: [
          { value: "perro_cachorro", label: "Perro cachorro" },
          { value: "perro_adulto", label: "Perro adulto esterilizado" },
          { value: "perro_activo", label: "Perro adulto activo" },
          { value: "perro_sobrepeso", label: "Perro con sobrepeso" },
          { value: "gato_cachorro", label: "Gato cachorro" },
          { value: "gato_adulto", label: "Gato adulto esterilizado" },
          { value: "gato_sobrepeso", label: "Gato con sobrepeso" },
        ],
      },
      num("peso", "Peso", 10, { unit: "kg", step: 0.5 }),
      num("kcal", "Calorías del alimento", 3600, { unit: "kcal por kg", step: 50, help: "Viene en la etiqueta del bulto." }),
      num("bulto", "Tamaño del bulto", 15, { unit: "kg", step: 0.5 }),
    ],
    compute: (v) => {
      const rer = 70 * Math.pow(Math.max(0, n(v, "peso")), 0.75);
      const mer = rer * (PET_FACTOR[s(v, "etapa")] ?? 1.6);
      const grams = n(v, "kcal") > 0 ? (mer / n(v, "kcal")) * 1000 : 0;
      return [
        { label: "Energía diaria", value: `${int(mer)} kcal` },
        { label: "Ración diaria", value: `${int(grams)} g`, strong: true },
        { label: "Duración del bulto", value: grams > 0 ? `${int((n(v, "bulto") * 1000) / grams)} días` : "—", strong: true },
      ];
    },
    note: "Es una guía general; el veterinario ajusta la ración según la condición de cada mascota.",
  },
  "cotizador-servicio": {
    id: "cotizador-servicio",
    name: "Cotizador de servicio",
    description: "Mano de obra por horas, materiales con ganancia, traslado e IVA.",
    icon: "wrench",
    inputs: [
      num("horas", "Horas de trabajo", 3, { step: 0.5 }),
      num("tarifa", "Tarifa por hora", 350, { unit: "MXN", step: 10 }),
      num("materiales", "Materiales o gastos", 500, { unit: "MXN", step: 10 }),
      num("margenMat", "Ganancia sobre materiales", 20, { unit: "%", step: 1 }),
      num("traslado", "Traslado o visita", 150, { unit: "MXN", step: 10 }),
      num("iva", "IVA", 16, { unit: "%", step: 1 }),
    ],
    compute: (v) => {
      const labour = n(v, "horas") * n(v, "tarifa");
      const materials = n(v, "materiales") * (1 + pos(n(v, "margenMat")) / 100);
      const sub = labour + materials + n(v, "traslado");
      const iva = (sub * pos(n(v, "iva"))) / 100;
      return [
        { label: "Mano de obra", value: money(labour) },
        { label: "Materiales", value: money(materials) },
        { label: "Subtotal", value: money(sub) },
        { label: "IVA", value: money(iva) },
        { label: "Total", value: money(sub + iva), strong: true },
        { label: "Anticipo sugerido (50 %)", value: money((sub + iva) / 2) },
      ];
    },
  },
};

export function isToolId(id: unknown): id is ToolId {
  return typeof id === "string" && (TOOL_IDS as readonly string[]).includes(id);
}

/** Valores iniciales de una herramienta (los `default` de sus entradas). */
export function toolDefaults(tool: UtilityToolDef): ToolValues {
  return Object.fromEntries(tool.inputs.map((i) => [i.id, i.default]));
}
