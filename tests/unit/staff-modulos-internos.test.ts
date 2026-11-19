import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAFF_CONFIG,
  matchStaffTopics,
  pickTagFromText,
  renderStaffAnswer,
  staffTopicAllowed,
  STAFF_TOPICS,
} from "@/lib/staff-config";

const def = (id: string) => STAFF_TOPICS.find((t) => t.id === id)!;
const ids = (text: string) => matchStaffTopics(text, DEFAULT_STAFF_CONFIG).map((d) => d.id);

describe("modo staff: tareas, etiquetas, macros y contabilidad", () => {
  it("reconoce cada consulta nueva", () => {
    expect(ids("tareas vencidas")).toEqual(["tareas_vencidas"]);
    expect(ids("tareas del equipo")).toEqual(["tareas_equipo"]);
    expect(ids("etiquetas")).toEqual(["etiquetas"]);
    expect(ids("contactos con etiqueta VIP")).toEqual(["etiqueta_contactos"]);
    expect(ids("qué macros hay")).toEqual(["macros"]);
    expect(ids("cuánto hemos cobrado")).toEqual(["cobrado_mes"]);
    expect(ids("últimas facturas")).toEqual(["recibos_recientes"]);
    expect(ids("facturas pendientes")).toEqual(["facturas_pendientes"]);
  });

  it("no pisa las consultas que ya existían", () => {
    expect(ids("mis tareas")).toEqual(["mis_tareas"]);
    expect(ids("cobros pendientes")).toEqual(["cobros_pendientes"]);
    expect(ids("por cobrar")).toEqual(["cobros_pendientes"]);
    expect(ids("citas de hoy")).toEqual(["citas_hoy"]);
  });

  it("las internas piden página; las de siempre no", () => {
    const requires = Object.fromEntries(STAFF_TOPICS.map((t) => [t.id, t.requires ?? null]));
    expect(requires.tareas_equipo).toBe("tasks");
    expect(requires.tareas_vencidas).toBe("tasks");
    expect(requires.etiquetas).toBe("tags");
    expect(requires.etiqueta_contactos).toBe("tags");
    expect(requires.macros).toBe("settings-automations");
    expect(requires.cobrado_mes).toBe("payments");
    expect(requires.recibos_recientes).toBe("invoicing");
    expect(requires.facturas_pendientes).toBe("invoicing");
    for (const id of ["mis_citas", "citas_hoy", "clientes_nuevos", "mis_tareas", "servicios"]) {
      expect(requires[id], id).toBeNull();
    }
  });

  describe("staffTopicAllowed", () => {
    const cobrado = def("cobrado_mes");
    it("sin acceso resuelto (sin cuenta en el CRM) se niega lo interno y se permite lo demás", () => {
      expect(staffTopicAllowed(cobrado, null)).toBe(false);
      expect(staffTopicAllowed(def("citas_hoy"), null)).toBe(true);
    });
    it("propietario/admin ven todo; un rol solo las páginas que tiene", () => {
      expect(staffTopicAllowed(cobrado, { full: true, pages: new Set() })).toBe(true);
      expect(staffTopicAllowed(cobrado, { full: false, pages: new Set(["payments"]) })).toBe(true);
      expect(staffTopicAllowed(cobrado, { full: false, pages: new Set(["tasks", "tags"]) })).toBe(false);
    });
  });

  describe("pickTagFromText", () => {
    it("encuentra la etiqueta nombrada, sin importar acentos ni mayúsculas", () => {
      expect(pickTagFromText(["VIP", "Moroso", "Recién llegado"], "contactos con etiqueta vip")).toBe("VIP");
      expect(pickTagFromText(["VIP", "Recién llegado"], "con la etiqueta recien llegado")).toBe("Recién llegado");
    });
    it("gana la más específica y no confunde una palabra dentro de otra", () => {
      expect(pickTagFromText(["Cliente", "Cliente VIP"], "con etiqueta cliente vip")).toBe("Cliente VIP");
      expect(pickTagFromText(["IP"], "con etiqueta vip")).toBeNull();
    });
    it("sin coincidencia o sin texto devuelve null", () => {
      expect(pickTagFromText(["VIP"], "con etiqueta moroso")).toBeNull();
      expect(pickTagFromText(["VIP"], null)).toBeNull();
    });
  });

  it("las respuestas usan sus plantillas y el texto de «vacío»", () => {
    const cfg = DEFAULT_STAFF_CONFIG;
    expect(renderStaffAnswer(def("cobrado_mes"), cfg, { fecha: "octubre de 2026", lista: ["$1,740.00 — 1 en línea, 0 manuales"], total: 1 })).toBe(
      "💰 Cobrado en octubre de 2026:\n• $1,740.00 — 1 en línea, 0 manuales"
    );
    expect(renderStaffAnswer(def("cobrado_mes"), cfg, { fecha: "octubre de 2026", lista: [], total: 0 })).toContain("Todavía no hay cobros");
    expect(renderStaffAnswer(def("etiqueta_contactos"), cfg, { nombre: "", lista: [], total: 0 })).toContain("No encontré esa etiqueta");
    expect(renderStaffAnswer(def("etiqueta_contactos"), cfg, { nombre: "VIP", lista: ["Ana", "Luis"], total: 2 })).toBe(
      "🏷️ Contactos con la etiqueta «VIP» (2):\n• Ana\n• Luis"
    );
  });
});
