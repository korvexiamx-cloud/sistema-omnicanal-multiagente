import { describe, expect, it } from "vitest";
import { agentActionSchema, degradeAction } from "@/server/ai/actions";
import { isOpenTask, TASK_STATUSES, TASK_STATUS_LABEL } from "@/lib/tasks";
import { describeTicketEvent, ticketCreateSchema, ticketPatchSchema } from "@/lib/tickets";

describe("tickets: esquemas", () => {
  it("exige título y rechaza prioridades o estados inventados", () => {
    expect(ticketCreateSchema.safeParse({ title: "  " }).success).toBe(false);
    expect(ticketCreateSchema.safeParse({ title: "No llegó", priority: "urgente" }).success).toBe(true);
    expect(ticketCreateSchema.safeParse({ title: "x", priority: "critica" }).success).toBe(false);
    expect(ticketPatchSchema.safeParse({ status: "resuelto" }).success).toBe(true);
    expect(ticketPatchSchema.safeParse({ status: "pendiente" }).success).toBe(false);
  });
  it("describe el historial en español", () => {
    expect(describeTicketEvent({ kind: "status", fromValue: "abierto", toValue: "resuelto" })).toBe("Estado: Abierto → Resuelto");
    expect(describeTicketEvent({ kind: "assignee", fromValue: null, toValue: "Ana" })).toBe("Responsable: sin asignar → Ana");
    expect(describeTicketEvent({ kind: "created", fromValue: null, toValue: null })).toBe("Ticket creado");
  });
});

describe("tareas", () => {
  it("cuatro estados; «realizada» (dato histórico) se llama Completada", () => {
    expect(TASK_STATUSES).toEqual(["pendiente", "en_proceso", "realizada", "cancelada"]);
    expect(TASK_STATUS_LABEL.realizada).toBe("Completadas");
    expect(TASK_STATUS_LABEL.cancelada).toBe("Canceladas");
  });
  it("solo pendiente y en proceso cuentan como abiertas (y pueden vencer)", () => {
    expect(isOpenTask("pendiente")).toBe(true);
    expect(isOpenTask("en_proceso")).toBe(true);
    expect(isOpenTask("realizada")).toBe(false);
    expect(isOpenTask("cancelada")).toBe(false);
  });
});

describe("acción create_ticket del agente", () => {
  const act = { action: "create_ticket", title: "Pedido no llegó", priority: "alta" };
  it("solo existe si el negocio la activó", () => {
    expect(agentActionSchema({ agenda: false, pagos: false, tickets: true }).safeParse(act).success).toBe(true);
    expect(agentActionSchema({ agenda: false, pagos: false }).safeParse(act).success).toBe(false);
  });
  it("rechaza prioridades fuera de catálogo y títulos vacíos", () => {
    const s = agentActionSchema({ agenda: false, pagos: false, tickets: true });
    expect(s.safeParse({ ...act, priority: "critica" }).success).toBe(false);
    expect(s.safeParse({ action: "create_ticket", title: "" }).success).toBe(false);
  });
  it("se degrada a su reply (o a nada)", () => {
    expect(degradeAction({ ...act, reply: "Lo reviso" } as never)).toEqual({ action: "reply", text: "Lo reviso" });
    expect(degradeAction(act as never)).toEqual({ action: "none" });
  });
});
