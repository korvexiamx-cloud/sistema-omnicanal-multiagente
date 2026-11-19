import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  attrInstant,
  fmtDate,
  formatAttr,
  isLegacyValue,
  isPastValue,
  isValidIsoDate,
  normalizeAttr,
  normalizeAttributes,
  parseAttr,
  parseClock,
  parseNum,
  pastInfo,
  serializeAttr,
  unitFor,
  validateAttr,
  describeAttribute,
} from "@/lib/catalog-attr";
import { CATALOG_KINDS, CATALOG_KIND_META, type CatalogField } from "@/lib/catalog-kinds";
import { CatalogAttributeField } from "@/components/settings/catalog-attribute-field";
import { renderCatalogCaption } from "@/server/catalog/caption";
import { renderCatalog } from "@/server/ai/prompts";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;
const item = (o: Partial<CatalogItem>): CatalogItem =>
  ({
    id: "cat_1", organizationId: "org_1", kind: "producto", name: "Artículo", description: null, category: null,
    priceCents: 100000, offerPriceCents: null, taxRateBp: null, currency: "MXN", imageMime: null, videoMime: null,
    linkUrl: null, stock: null, attributes: null, available: true, bookable: false, invoiceable: true,
    createdAt: new Date(), updatedAt: new Date(), ...o,
  }) as CatalogItem;

const F = (o: Partial<CatalogField> & { type: NonNullable<CatalogField["type"]> }): CatalogField => ({ key: "k", label: "Campo", emoji: "•", ...o });
const field = (kind: (typeof CATALOG_KINDS)[number], key: string) => CATALOG_KIND_META[kind].fields.find((f) => f.key === key)!;

const ALL = CATALOG_KINDS.flatMap((k) => CATALOG_KIND_META[k].fields.map((f) => ({ kind: k, f })));
const typeOf = (f: CatalogField) => f.type ?? "text";

describe("registro: cada campo declara su tipo", () => {
  it("no hay claves repetidas dentro de una sección y hay campos tipados en las 20", () => {
    for (const k of CATALOG_KINDS) {
      const keys = CATALOG_KIND_META[k].fields.map((f) => f.key);
      expect(new Set(keys).size, k).toBe(keys.length);
      expect(CATALOG_KIND_META[k].fields.some((f) => typeOf(f) !== "text"), `${k} sin campos tipados`).toBe(true);
    }
  });

  it("select/multiselect traen opciones; las unidades existen donde hace falta; los rangos y `after` apuntan a algo real", () => {
    for (const { kind, f } of ALL) {
      const id = `${kind}.${f.key}`;
      const t = typeOf(f);
      if (t === "select" || t === "multiselect") expect(f.options?.length, id).toBeGreaterThan(1);
      if (t === "number" || t === "dimensions") expect(f.units?.length, id).toBeGreaterThan(0);
      if (t === "integer" && f.units) expect(f.units.length, id).toBeGreaterThan(0);
      if (f.after) {
        const other = CATALOG_KIND_META[kind].fields.find((x) => x.key === f.after);
        expect(other, `${id} after`).toBeDefined();
        expect(typeOf(other!), id).toBe(t);
      }
      if (f.expires) expect(["date", "datetime"], id).toContain(t);
    }
  });

  it("toda fecha, hora, medida, monto, duración, año o sí/no tiene el tipo que le toca (nada de texto plano)", () => {
    const rules: [RegExp, string[]][] = [
      [/^(fecha|fecha_\w+|valido_hasta|disponible_desde|disponible_hasta)$/, ["date"]],
      [/^(hora|checkin|checkout)$/, ["time"]],
      [/^horario/, ["schedule", "timerange"]],
      [/^(kilometraje|area|terreno|tamano_hab|almacenamiento|ram|pantalla|bateria|camara|peso)$/, ["number"]],
      [/^medida$/, ["dimensions"]],
      [/^(anio|anios_compatibles)$/, ["year"]],
      [/^(monto|mantenimiento|cuota_inscripcion)$/, ["money"]],
      [/^(duracion|tiempo_\w+|plazo|garantia|antiguedad|vigencia|prueba_gratis|pausa|pedido_anticipado)$/, ["duration"]],
      [/^(domicilio|mascotas|estacionamiento|recibe_auto|cita_previa|financiamiento|urgencias|prueba_alergia|certificado|reposicion|devoluciones|visita_tecnica|aval|mensaje_tarjeta)$/, ["boolean"]],
      [/^(tasa|cat|anticipo|becas|salud_bateria)$/, ["percent"]],
      [/^(transmision|combustible|condicion|modalidad|nivel|tipo_refaccion|periodo|operacion|traccion|tipo_inmueble|tamano)$/, ["select"]],
      [/^(incluye|no_incluye|etiquetas|amenidades|servicios|idiomas|idioma|alergenos|requisitos)$/, ["chips"]],
      [/^(destino|sale_desde|ubicacion|lugar)$/, ["place"]],
    ];
    const bad: string[] = [];
    for (const { kind, f } of ALL) {
      for (const [re, types] of rules) {
        if (re.test(f.key) && !types.includes(typeOf(f))) bad.push(`${kind}.${f.key}=${typeOf(f)} (debía ser ${types.join("/")})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("el texto plano que queda es solo texto libre por diseño (nombres, descripciones, marcas…)", () => {
    const TEXT_BY_DESIGN = new Set([
      "marca", "modelo", "sku", "presentacion", "material", "profesional", "version", "color", "motor", "plan", "implementacion",
      "procesador", "sistema_operativo", "instructor", "plataforma_acceso", "direccion", "organizador", "acceso", "sucursales",
      "categoria_menu", "empaque", "tipo_habitacion", "camas", "vista", "tipo_producto", "especialidad", "especialista",
      "tipo_servicio", "estilista", "zona", "tipo_trabajo", "tipo_obra",
    ]);

    const textual = ALL.filter(({ f }) => typeOf(f) === "text").map(({ f }) => f.key);
    const stray = [...new Set(textual)].filter((k) => !TEXT_BY_DESIGN.has(k));
    expect(stray).toEqual([]);
  });

  it("los campos de fecha de viajes, cursos y eventos relacionan fin con inicio y marcan lo vigente", () => {
    expect(field("viaje", "fecha_regreso").after).toBe("fecha_salida");
    expect(field("viaje", "fecha_salida").expires).toBe("item");
    expect(field("curso", "fecha_fin").after).toBe("fecha_inicio");
    expect(field("evento", "fecha_fin").after).toBe("fecha");
    expect(field("hospedaje", "disponible_hasta").after).toBe("disponible_desde");
  });
});

describe("fechas", () => {
  it("valida el calendario: bisiestos y 29 de febrero", () => {
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2100-02-29")).toBe(false);
    expect(isValidIsoDate("2000-02-29")).toBe(true);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-04-31")).toBe(false);
    expect(isValidIsoDate("2026-12-31")).toBe(true);
  });

  const date = field("viaje", "fecha_salida");
  it("guarda ISO y lo muestra largo sin correr el día por zona horaria", () => {
    expect(normalizeAttr(date, "2026-12-15")).toEqual({ ok: true, value: "2026-12-15" });
    expect(formatAttr(date, "2026-12-15")).toBe("15 de diciembre de 2026");
    expect(formatAttr(date, "2026-01-01")).toBe("1 de enero de 2026");
    expect(formatAttr(date, "2026-12-31")).toBe("31 de diciembre de 2026");
    expect(fmtDate("2026-12-15", "en")).toBe("December 15, 2026");
  });

  it("lee formas comunes escritas a mano y las pasa a ISO", () => {
    expect(normalizeAttr(date, "15/12/2026")).toEqual({ ok: true, value: "2026-12-15" });
    expect(normalizeAttr(date, "15 de diciembre de 2026")).toEqual({ ok: true, value: "2026-12-15" });
  });

  it("rechaza fechas inválidas con un mensaje claro y deja lo viejo sin año como valor anterior", () => {
    const bad = normalizeAttr(date, "2026-02-30");
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.message).toContain("Fecha de salida");
    expect(isLegacyValue(date, "15 de diciembre")).toBe(true);
    expect(formatAttr(date, "15 de diciembre")).toBe("15 de diciembre");
    expect(parseAttr(date, "")).toEqual({ state: "empty" });
  });

  it("fecha y hora y hora sueltas", () => {
    const dt = F({ type: "datetime" });
    expect(normalizeAttr(dt, "2026-12-15T20:00")).toEqual({ ok: true, value: "2026-12-15T20:00" });
    expect(normalizeAttr(dt, "2026-12-15 8:00")).toEqual({ ok: true, value: "2026-12-15T08:00" });
    expect(formatAttr(dt, "2026-12-15T20:00")).toMatch(/15 de diciembre de 2026.*8:00/);
    expect(validateAttr(dt, "2026-12-15")).not.toBeNull();
    const t = F({ type: "time" });
    expect(parseClock("8:00 pm")).toBe("20:00");
    expect(parseClock("12 am")).toBe("00:00");
    expect(parseClock("25:00")).toBeNull();
    expect(normalizeAttr(t, "9:05")).toEqual({ ok: true, value: "09:05" });
    expect(formatAttr(t, "20:00")).toMatch(/8:00/);
  });

  it("los datetime se leen en la zona del negocio (incluido el cambio de horario)", () => {
    const dt = F({ type: "datetime" });
    // Ciudad de México (UTC-6 todo el año desde 2022): 20:00 local = 02:00 UTC del día siguiente.
    expect(attrInstant(dt, "2026-12-15T20:00", "America/Mexico_City")?.toISOString()).toBe("2026-12-16T02:00:00.000Z");
    // Misma hora de pared en otra zona = otro instante.
    expect(attrInstant(dt, "2026-12-15T20:00", "Asia/Tokyo")?.toISOString()).toBe("2026-12-15T11:00:00.000Z");
    // Nueva York cambia de horario el 8 de marzo de 2026: antes UTC-5, después UTC-4; una hora inexistente no lanza.
    expect(attrInstant(dt, "2026-03-07T12:00", "America/New_York")?.toISOString()).toBe("2026-03-07T17:00:00.000Z");
    expect(attrInstant(dt, "2026-03-09T12:00", "America/New_York")?.toISOString()).toBe("2026-03-09T16:00:00.000Z");
    expect(attrInstant(dt, "2026-03-08T02:30", "America/New_York")).toBeInstanceOf(Date);
  });

  it("una fecha pura vence al terminar ese día en la zona del negocio, no en UTC", () => {
    // 14 oct 2026, 23:30 en Ciudad de México = 15 oct 05:30 UTC: el 14 todavía es hoy.
    const lateNight = new Date("2026-10-15T05:30:00Z");
    expect(isPastValue(date, "2026-10-14", lateNight, "America/Mexico_City")).toBe(false);
    expect(isPastValue(date, "2026-10-13", lateNight, "America/Mexico_City")).toBe(true);
    expect(isPastValue(date, "2026-10-14", lateNight, "UTC")).toBe(true);
    // Un datetime vence a su hora.
    const dt = F({ type: "datetime" });
    expect(isPastValue(dt, "2026-10-14T23:45", lateNight, "America/Mexico_City")).toBe(false);
    expect(isPastValue(dt, "2026-10-14T22:00", lateNight, "America/Mexico_City")).toBe(true);
  });
});

describe("validación cruzada de fechas", () => {
  it("la fecha de regreso no puede ser anterior a la de salida (viaje); igual en curso, evento y hospedaje", () => {
    const bad = normalizeAttributes("viaje", { fecha_salida: "2026-12-20", fecha_regreso: "2026-12-15" }, null);
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.problems[0]!.message).toBe("«Fecha de regreso» no puede ser anterior a «Fecha de salida».");
    expect(normalizeAttributes("viaje", { fecha_salida: "2026-12-15", fecha_regreso: "2026-12-15" }, null).ok).toBe(true);
    expect(normalizeAttributes("viaje", { fecha_salida: "2026-12-15", fecha_regreso: "2026-12-20" }, null).ok).toBe(true);
    expect(normalizeAttributes("curso", { fecha_inicio: "2026-11-02", fecha_fin: "2026-10-01" }, null).ok).toBe(false);
    expect(normalizeAttributes("evento", { fecha: "2026-11-02", fecha_fin: "2026-11-01" }, null).ok).toBe(false);
    expect(normalizeAttributes("hospedaje", { disponible_desde: "2026-06-02", disponible_hasta: "2026-06-01" }, null).ok).toBe(false);
  });

  it("un par ya guardado que nadie tocó no bloquea el guardado", () => {
    const existing = { fecha_salida: "2026-12-20", fecha_regreso: "2026-12-15" };
    expect(normalizeAttributes("viaje", { ...existing, destino: "Cancún" }, existing).ok).toBe(true);
  });
});

describe("números, montos, duraciones y unidades", () => {
  const km = field("vehiculo", "kilometraje");
  it("número con unidad: guarda «45000 km» y lo muestra «45,000 km»", () => {
    expect(normalizeAttr(km, "45000")).toEqual({ ok: true, value: "45000 km" });
    expect(normalizeAttr(km, "45,000 km")).toEqual({ ok: true, value: "45000 km" });
    expect(normalizeAttr(km, "30000 mi")).toEqual({ ok: true, value: "30000 mi" });
    expect(formatAttr(km, "45000 km")).toBe("45,000 km");
    expect(validateAttr(km, "-5 km")).not.toBeNull();
    expect(validateAttr(km, "mucho")).not.toBeNull();
    expect(validateAttr(km, "5000000 km")).toContain("entre 0 y");
  });

  it("superficie con m² y alias (m2, mts2, metros cuadrados)", () => {
    const area = field("inmueble", "area");
    expect(normalizeAttr(area, "120 m²")).toEqual({ ok: true, value: "120 m²" });
    expect(normalizeAttr(area, "85 m2")).toEqual({ ok: true, value: "85 m²" });
    expect(normalizeAttr(area, "85,5 mts2")).toEqual({ ok: true, value: "85.5 m²" });
    expect(formatAttr(area, "85 m²")).toBe("85 m²");
    expect(normalizeAttr(area, "2 ha")).toEqual({ ok: true, value: "2 ha" });
  });

  it("monto con moneda: 1500.00 MXN, otras monedas y moneda del artículo", () => {
    const m = field("inmueble", "mantenimiento");
    expect(normalizeAttr(m, "$1,200")).toEqual({ ok: true, value: "1200.00 MXN" });
    expect(normalizeAttr(m, "1200 usd")).toEqual({ ok: true, value: "1200.00 USD" });
    expect(normalizeAttr(m, "1200", { defaultCurrency: "COP" })).toEqual({ ok: true, value: "1200.00 COP" });
    expect(formatAttr(m, "1500.00 MXN")).toBe("$1,500.00 MXN");
    expect(formatAttr(m, "99.5 EUR")).toContain("99.50 EUR");
    expect(formatAttr(m, "1200.00 USD")).toBe("$1,200.00 USD");
    expect(validateAttr(m, "1200 XYZ")).not.toBeNull();
    expect(validateAttr(m, "doce mil")).not.toBeNull();
    expect(formatAttr(m, "1200.00 MXN: al mes")).toBe("$1,200.00 MXN (al mes)");
  });

  it("rango de montos (monto de un crédito)", () => {
    const monto = field("financiero", "monto");
    expect(normalizeAttr(monto, "5000-100000 MXN")).toEqual({ ok: true, value: "5000.00-100000.00 MXN" });
    expect(formatAttr(monto, "5000.00-100000.00 MXN")).toBe("$5,000.00 MXN a $100,000.00 MXN");
    expect(validateAttr(monto, "100000-5000 MXN")).toContain("«hasta» no puede ser menor");
    expect(formatAttr(monto, "Desde $5,000 hasta $100,000")).toBe("Desde $5,000 hasta $100,000");
  });

  it("duración: cantidad + unidad, singular y plural, y compatible con la agenda", () => {
    const d = field("viaje", "duracion");
    expect(normalizeAttr(d, "5 noches")).toEqual({ ok: true, value: "5 noches" });
    expect(normalizeAttr(d, "1 noche")).toEqual({ ok: true, value: "1 noche" });
    expect(formatAttr(d, "1 día")).toBe("1 día");
    expect(formatAttr(d, "5 días: 4 noches")).toBe("5 días (4 noches)");
    expect(unitFor("horas", 1)).toBe("hora");
    const svc = field("servicio", "duracion");
    expect(normalizeAttr(svc, "45 min")).toEqual({ ok: true, value: "45 minutos" });
    expect(normalizeAttr(svc, "1 h 30 min")).toEqual({ ok: true, value: "90 minutos" });
    expect(normalizeAttr(svc, "2 horas")).toEqual({ ok: true, value: "2 horas" });
    expect(validateAttr(svc, "5")).not.toBeNull();
    const plazo = field("financiero", "plazo");
    expect(normalizeAttr(plazo, "6 a 36 meses")).toEqual({ ok: true, value: "6-36 meses" });
    expect(formatAttr(plazo, "6-36 meses")).toBe("6 a 36 meses");
  });

  it("año, porcentaje y dimensiones", () => {
    const anio = field("vehiculo", "anio");
    expect(normalizeAttr(anio, "2022")).toEqual({ ok: true, value: "2022" });
    expect(validateAttr(anio, "1850")).not.toBeNull();
    expect(validateAttr(anio, "2099", { now: new Date("2026-10-14T00:00:00Z") })).not.toBeNull();
    expect(validateAttr(anio, "2027", { now: new Date("2026-10-14T00:00:00Z") })).toBeNull();
    expect(formatAttr(field("automotriz", "anios_compatibles"), "2012-2020")).toBe("2012 a 2020");
    const pct = field("viaje", "anticipo");
    expect(normalizeAttr(pct, "30")).toEqual({ ok: true, value: "30 %" });
    expect(normalizeAttr(pct, "30%: para apartar")).toEqual({ ok: true, value: "30 %: para apartar" });
    expect(validateAttr(pct, "150")).not.toBeNull();
    const dim = field("producto", "medida");
    expect(normalizeAttr(dim, "30 x 20 x 10 cm")).toEqual({ ok: true, value: "30 x 20 x 10 cm" });
    expect(normalizeAttr(dim, "30×20")).toEqual({ ok: true, value: "30 x 20 cm" });
    expect(formatAttr(dim, "30 x 20 x 10 cm")).toBe("30 × 20 × 10 cm");
    expect(isLegacyValue(dim, "30 x 20 x 10 cm · 1.2 kg")).toBe(true);
  });

  it("parseNum entiende comas y puntos", () => {
    expect(parseNum("1,500")).toBe(1500);
    expect(parseNum("1,5")).toBe(1.5);
    expect(parseNum("1.500,50")).toBe(1500.5);
    expect(parseNum("abc")).toBeNull();
  });
});

describe("listas, selects, sí/no y horarios", () => {
  it("select: la opción de la lista, sin importar acentos ni mayúsculas, y rechaza lo ajeno", () => {
    const t = field("vehiculo", "transmision");
    expect(normalizeAttr(t, "automatica")).toEqual({ ok: true, value: "Automática" });
    expect(validateAttr(t, "turbo")).toContain("Transmisión");
  });

  it("select con nota: «Bajo pedido en 5 días» se entiende como opción + detalle", () => {
    const d = field("producto", "disponibilidad");
    expect(normalizeAttr(d, "Bajo pedido: 5 días")).toEqual({ ok: true, value: "Bajo pedido: 5 días" });
    const p = parseAttr(d, "Inmediata / bajo pedido");
    expect(p.state).toBe("ok");
    expect(formatAttr(d, "Bajo pedido: 5 días")).toBe("Bajo pedido (5 días)");
  });

  it("boolean: Sí / No, con detalle opcional; el texto que no es Sí/No queda como valor anterior", () => {
    const b = field("hospedaje", "mascotas");
    expect(normalizeAttr(b, "sí")).toEqual({ ok: true, value: "Sí" });
    expect(normalizeAttr(b, "No")).toEqual({ ok: true, value: "No" });
    expect(normalizeAttr(b, "Sí, solo razas pequeñas")).toEqual({ ok: true, value: "Sí: solo razas pequeñas" });
    expect(formatAttr(b, "Sí: solo razas pequeñas")).toBe("Sí (solo razas pequeñas)");
    expect(formatAttr(b, "No")).toBe("No");
    expect(isLegacyValue(b, "Se aceptan")).toBe(true);
    expect(isLegacyValue(b, "No se aceptan")).toBe(true);
    expect(serializeAttr(b, { bool: null })).toBe("");
  });

  it("chips: separa por ; o por coma, sin repetidos, y se guardan con «; »", () => {
    const inc = field("viaje", "incluye");
    expect(normalizeAttr(inc, "Vuelo, hotel y traslados")).toEqual({ ok: true, value: "Vuelo; hotel y traslados" });
    expect(normalizeAttr(inc, "Vuelo; Hotel; vuelo")).toEqual({ ok: true, value: "Vuelo; Hotel" });
    expect(formatAttr(inc, "Vuelo; Hotel")).toBe("Vuelo, Hotel");
    expect(serializeAttr(inc, { items: ["a;b", "c"] })).toBe("a,b; c");
  });

  it("multiselect: solo opciones de la lista", () => {
    const tr = field("viaje", "transporte");
    expect(normalizeAttr(tr, "avión; autobús")).toEqual({ ok: true, value: "Avión; Autobús" });
    expect(validateAttr(tr, "cohete")).not.toBeNull();
  });

  it("horarios: horas y días", () => {
    const h = field("servicio", "horario");
    expect(normalizeAttr(h, "Lun a Vie 9:00–18:00")).toEqual({ ok: true, value: "Lun, Mar, Mié, Jue, Vie 09:00-18:00" });
    expect(formatAttr(h, "Lun, Mar, Mié, Jue, Vie 09:00-18:00")).toMatch(/^Lun a Vie · 9:00.*6:00/);
    expect(normalizeAttr(h, "Sábados 9:00-13:00")).toEqual({ ok: true, value: "Sáb 09:00-13:00" });
    const r = field("alimento", "horario_servicio");
    expect(normalizeAttr(r, "8:00 a 12:00")).toEqual({ ok: true, value: "08:00-12:00" });
    expect(isLegacyValue(r, "solo desayunos")).toBe(true);
  });

  it("url, correo y teléfono", () => {
    expect(validateAttr(F({ type: "url" }), "https://ejemplo.com/a")).toBeNull();
    expect(validateAttr(F({ type: "url" }), "javascript:alert(1)")).not.toBeNull();
    expect(normalizeAttr(F({ type: "url" }), "ejemplo.com")).toEqual({ ok: true, value: "https://ejemplo.com" });
    expect(validateAttr(F({ type: "email" }), "a@b")).not.toBeNull();
    expect(normalizeAttr(F({ type: "email" }), "A@B.com")).toEqual({ ok: true, value: "a@b.com" });
    expect(validateAttr(F({ type: "phone" }), "+52 55 1234 5678")).toBeNull();
    expect(validateAttr(F({ type: "phone" }), "123")).not.toBeNull();
  });
});

describe("artículos ya guardados (texto libre antiguo)", () => {
  it("lo que nadie tocó se conserva aunque no encaje con el tipo", () => {
    const existing = { fecha_salida: "15 de diciembre", duracion: "5 días / 4 noches", destino: "Cancún" };
    const r = normalizeAttributes("viaje", { ...existing, transporte: "Avión" }, existing);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.attributes.fecha_salida).toBe("15 de diciembre");
      expect(r.attributes.duracion).toBe("5 días / 4 noches");
      expect(r.attributes.transporte).toBe("Avión");
    }
  });

  it("lo nuevo que no encaja se rechaza con un mensaje; las claves libres y sucias pasan", () => {
    const r = normalizeAttributes("viaje", { fecha_salida: "15 de diciembre" }, null);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]!.message).toContain("«Fecha de salida»");
    const free = normalizeAttributes("producto", { campo_propio: "lo que sea", marca: "X" }, null);
    expect(free.ok && free.attributes).toEqual({ campo_propio: "lo que sea", marca: "X" });
  });

  it("el texto libre se muestra tal cual en la ficha y en el prompt", () => {
    const it = item({ kind: "viaje", attributes: { fecha_salida: "15 de diciembre", duracion: "5 días / 4 noches" } });
    expect(renderCatalogCaption(it)).toContain("Fecha de salida: 15 de diciembre");
    expect(renderCatalog([it])).toContain("Fecha de salida: 15 de diciembre");
  });
});

describe("ficha y prompt con valores formateados", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  const viaje = item({
    kind: "viaje",
    name: "Escapada",
    attributes: {
      destino: "Cancún",
      fecha_salida: "2026-12-15",
      fecha_regreso: "2026-12-20",
      duracion: "5 días: 4 noches",
      transporte: "Avión; Autobús",
      incluye: "Vuelo; Hotel",
    },
  });

  it("la ficha de WhatsApp lee «Fecha de salida: 15 de diciembre de 2026»", () => {
    const c = renderCatalogCaption(viaje, { now });
    expect(c).toContain("Fecha de salida: 15 de diciembre de 2026");
    expect(c).toContain("Fecha de regreso: 20 de diciembre de 2026");
    expect(c).toContain("Transporte: Avión, Autobús");
    expect(c).toContain("Duración: 5 días (4 noches)");
    expect(c).not.toContain("2026-12-15");
  });

  it("el prompt trae las mismas etiquetas con valores legibles", () => {
    const p = renderCatalog([viaje], undefined, { now });
    expect(p).toContain("Fecha de salida: 15 de diciembre de 2026");
    expect(p).toContain("Incluye: Vuelo, Hotel");
    expect(p).not.toContain("FECHA PASADA");
  });

  it("montos, medidas y sí/no salen como los lee una persona, en cualquier sección", () => {
    const inm = item({ kind: "inmueble", attributes: { area: "85 m²", mantenimiento: "1500.00 MXN", operacion: "Venta" } });
    const hosp = item({ kind: "hospedaje", attributes: { mascotas: "Sí", tamano_hab: "35 m²" } });
    const txt = renderCatalog([inm, hosp]);
    expect(txt).toContain("Área construida: 85 m²");
    expect(txt).toContain("Cuota de mantenimiento: $1,500.00 MXN");
    expect(txt).toContain("Acepta mascotas: Sí");
    expect(renderCatalogCaption(inm)).toContain("Área construida: 85 m²");
  });

  it("la moneda del artículo se respeta en el precio y como moneda por omisión de un monto", () => {
    const usd = item({ kind: "inmueble", currency: "USD", priceCents: 150000, attributes: { mantenimiento: "300" } });
    expect(renderCatalogCaption(usd)).toMatch(/\$1,500\.00 USD|USD\s?1,500\.00/);
    expect(renderCatalogCaption(usd)).toContain("Cuota de mantenimiento: $300.00 USD");
    const cop = item({ currency: "COP", priceCents: 50000000 });
    expect(renderCatalogCaption(cop)).toContain("COP");
    expect(renderCatalog([cop])).toContain("COP");
  });

  it("un viaje cuya salida ya pasó se marca como fecha pasada y no vigente (ficha y prompt)", () => {
    const viejo = item({ kind: "viaje", name: "Viaje viejo", attributes: { fecha_salida: "2026-08-01", fecha_regreso: "2026-08-05" } });
    const p = renderCatalog([viejo], undefined, { now });
    expect(p).toContain("Fecha de salida: 1 de agosto de 2026 (fecha pasada)");
    expect(p).toContain("FECHA PASADA");
    expect(p).toContain("NO lo ofrezcas");
    expect(renderCatalogCaption(viejo, { now })).toContain("ya pasó");
    // evento y curso igual; una promoción vencida solo marca el dato, no el artículo
    expect(pastInfo("evento", { fecha: "2026-01-01" }, { now }).itemPast).toBe(true);
    expect(pastInfo("curso", { fecha_inicio: "2027-01-01" }, { now }).itemPast).toBe(false);
    const promo = pastInfo("producto", { valido_hasta: "2026-09-01" }, { now });
    expect(promo.itemPast).toBe(false);
    expect(promo.pastKeys.has("valido_hasta")).toBe(true);
    expect(describeAttribute("producto", "valido_hasta", "2026-09-01", { now, past: promo }).text).toBe("1 de septiembre de 2026 (fecha pasada)");
  });

  it("hoy todavía no es «pasado»: se usa la zona horaria del negocio", () => {
    const hoy = pastInfo("evento", { fecha: "2026-10-14" }, { now: new Date("2026-10-15T05:30:00Z"), timeZone: "America/Mexico_City" });
    expect(hoy.itemPast).toBe(false);
  });
});

describe("el formulario pinta el control de cada tipo (render de servidor)", () => {
  const form = (kind: (typeof CATALOG_KINDS)[number], values: Record<string, string> = {}) =>
    renderToStaticMarkup(
      createElement(
        "form",
        null,
        CATALOG_KIND_META[kind].fields.map((f) =>
          createElement(CatalogAttributeField, { key: f.key, field: f, idPrefix: "t", value: values[f.key] ?? "", onChange: () => {}, siblings: values })
        )
      )
    );

  it("viaje: calendario en salida y regreso (con mínimo), listas, selects y lugar", () => {
    const html = form("viaje", { fecha_salida: "2026-12-15" });
    expect((html.match(/<input[^>]*\stype="date"/g) ?? []).length).toBe(2);
    expect(html).toContain('id="t-fecha_regreso"');
    expect(html).toMatch(/id="t-fecha_regreso"[^>]*min="2026-12-15"/);
    expect(html).toContain('list="catalog-place-suggestions"');
    expect(html).toContain("Avión");
    expect(html).toContain('aria-label="Unidad de Duración"');
    expect(html).not.toContain("p. ej. 15 de diciembre");
  });

  it("vehículo: año, kilometraje con unidad km/mi, selects de transmisión y combustible", () => {
    const html = form("vehiculo");
    expect(html).toMatch(/aria-label="Unidad de Kilometraje"/);
    expect(html).toContain("<option value=\"mi\">");
    expect(html).toContain("Automática");
    expect(html).toContain("Gasolina");
    expect(html).toContain('placeholder="AAAA"');
    expect(html).toContain('role="radiogroup"');
  });

  it("inmueble: superficie con m²/ft²/ha, monto con moneda y lista de amenidades", () => {
    const html = form("inmueble");
    expect(html).toContain("m²");
    expect(html).toContain("ft²");
    expect(html).toContain('aria-label="Moneda de Cuota de mantenimiento"');
    expect(html).toContain("Alberca");
  });

  it("curso, evento y hospedaje: fechas con calendario, horas y horarios", () => {
    expect(form("curso")).toMatch(/<input[^>]*\stype="date"/);
    const ev = form("evento");
    expect((ev.match(/<input[^>]*\stype="date"/g) ?? []).length).toBe(2);
    expect(ev).toMatch(/<input[^>]*\stype="time"/);
    const h = form("hospedaje");
    expect((h.match(/<input[^>]*\stype="date"/g) ?? []).length).toBe(2);
    expect((h.match(/<input[^>]*\stype="time"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("las 20 secciones se pintan sin romper y con un control por campo", () => {
    for (const k of CATALOG_KINDS) {
      const html = form(k);
      for (const f of CATALOG_KIND_META[k].fields) expect(html, `${k}.${f.key}`).toContain(f.label);
    }
  });

  it("un valor antiguo que no encaja sale como «Valor anterior» con el control vacío", () => {
    const html = form("viaje", { fecha_salida: "15 de diciembre" });
    expect(html).toContain("Valor anterior:");
    expect(html).toContain("15 de diciembre");
    expect(html).toMatch(/id="t-fecha_salida"[^>]*value=""/);
  });
});
