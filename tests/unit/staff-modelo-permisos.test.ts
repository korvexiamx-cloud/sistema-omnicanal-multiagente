import { describe, expect, it } from "vitest";
import { staffModelBlocksAllowed } from "@/lib/staff-config";

/** El asistente interno CON MODELO solo ve los datos de las secciones que la persona puede ver en el CRM. */
describe("modo staff con modelo · permisos por bloque de datos", () => {
  it("acceso completo (propietario o administrador): todo", () => {
    expect(staffModelBlocksAllowed({ full: true, pages: new Set() })).toEqual({ bookings: true, leads: true, clients: true, catalog: true });
  });

  it("solo algunas secciones: solo esos bloques", () => {
    expect(staffModelBlocksAllowed({ full: false, pages: new Set(["bookings", "catalog"]) })).toEqual({
      bookings: true,
      leads: false,
      clients: false,
      catalog: true,
    });
  });

  it("sin acceso a nada, o sin poder identificar a la persona en el CRM: nada", () => {
    const nada = { bookings: false, leads: false, clients: false, catalog: false };
    expect(staffModelBlocksAllowed({ full: false, pages: new Set() })).toEqual(nada);
    expect(staffModelBlocksAllowed(null)).toEqual(nada);
  });

  it("un permiso de otra sección no abre estos bloques", () => {
    expect(staffModelBlocksAllowed({ full: false, pages: new Set(["tasks", "invoicing"]) }).leads).toBe(false);
  });
});
