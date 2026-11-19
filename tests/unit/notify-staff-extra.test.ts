import { describe, expect, it } from "vitest";
import { NOTIFY_EVENTS, parseNotifyConfig } from "@/lib/notify-config";
import { DEFAULT_STAFF_CONFIG, STAFF_TOPICS, matchStaffTopics, renderStaffAnswer, staffHelpText } from "@/lib/staff-config";

describe("avisos por Telegram", () => {
  it("los tres de siempre siguen encendidos y los nuevos arrancan apagados", () => {
    const cfg = parseNotifyConfig(null);
    expect(cfg.booking.enabled).toBe(true);
    expect(cfg.payment.enabled).toBe(true);
    expect(cfg.handoff.enabled).toBe(true);
    for (const id of ["booking_cancelled", "booking_moved", "new_contact", "deal_won", "ticket"] as const) {
      expect(cfg[id].enabled).toBe(false);
      expect(cfg[id].owner).toBe(true);
    }
  });

  it("lo que ya tenía configurado un negocio no cambia", () => {
    const cfg = parseNotifyConfig({ booking: { enabled: false }, payment: { owner: false } });
    expect(cfg.booking.enabled).toBe(false);
    expect(cfg.payment.owner).toBe(false);
    expect(cfg.deal_won.enabled).toBe(false);
  });

  it("cada aviso del catálogo existe en la configuración y tiene grupo", () => {
    const cfg = parseNotifyConfig({});
    for (const ev of NOTIFY_EVENTS) {
      expect(cfg[ev.id], ev.id).toBeDefined();
      expect(ev.group.length).toBeGreaterThan(0);
    }
  });
});

describe("consultas del modo staff", () => {
  it("reconoce las consultas nuevas por sus palabras", () => {
    const ids = (t: string) => matchStaffTopics(t, DEFAULT_STAFF_CONFIG).map((d) => d.id);
    expect(ids("resumen del día")).toContain("resumen_dia");
    expect(ids("quién está esperando")).toContain("sin_responder");
    expect(ids("cobros pendientes")).toContain("cobros_pendientes");
    expect(ids("mis tareas")).toContain("mis_tareas");
    expect(ids("tickets abiertos")).toContain("tickets_abiertos");
  });

  it("cada consulta usa solo variables que su respuesta sabe rellenar", () => {
    const known = new Set(["nombre", "fecha", "lista", "total", "citas", "nuevos", "sin_responder", "pendientes"]);
    for (const def of STAFF_TOPICS) {
      for (const v of def.variables) expect(known.has(v), `${def.id}.${v}`).toBe(true);
      for (const m of def.defaultTemplate.matchAll(/\{(\w+)\}/g)) expect(known.has(m[1]!), `${def.id}:{${m[1]}}`).toBe(true);
    }
  });

  it("el resumen del día muestra sus cifras (aunque sean 0) y las demás listas vacías, su texto", () => {
    const resumen = STAFF_TOPICS.find((d) => d.id === "resumen_dia")!;
    const out = renderStaffAnswer(resumen, DEFAULT_STAFF_CONFIG, {
      fecha: "2026-10-09",
      extra: { citas: 0, nuevos: 2, sin_responder: 0, pendientes: 1 },
    });
    expect(out).toContain("Citas: 0");
    expect(out).toContain("Clientes nuevos (24 h): 2");
    expect(out).toContain("Cobros pendientes: 1");
    const sin = STAFF_TOPICS.find((d) => d.id === "sin_responder")!;
    expect(renderStaffAnswer(sin, DEFAULT_STAFF_CONFIG, { lista: [], total: 0 })).toContain("Todo al día");
    const tareas = STAFF_TOPICS.find((d) => d.id === "mis_tareas")!;
    expect(renderStaffAnswer(tareas, DEFAULT_STAFF_CONFIG, { nombre: "Ana", lista: ["Llamar a Luis"], total: 1 })).toBe(
      "📝 Ana, tus tareas pendientes (1):\n• Llamar a Luis"
    );
  });

  it("la ayuda lista todas las consultas activas", () => {
    const help = staffHelpText(DEFAULT_STAFF_CONFIG);
    for (const def of STAFF_TOPICS) expect(help).toContain(def.label);
  });
});
