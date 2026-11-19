import { describe, expect, it } from "vitest";
import { detectInfoTopic, renderLocationAnswer, renderServicesAnswer, renderTeamAnswer, teamTermsFromRole } from "@/server/ai/direct-answers";

describe("detectInfoTopic", () => {
  it("ubicación", () => {
    for (const t of ["¿Dónde están?", "donde se ubican", "me pasas la ubicación", "¿Cuál es su dirección?", "cómo llego", "Dónde quedan?"]) {
      expect(detectInfoTopic(t), t).toBe("ubicacion");
    }
  });

  it("equipo", () => {
    for (const t of ["¿Quiénes son los especialistas?", "qué profesionales tienen", "cuántos especialistas hay", "quiénes atienden", "¿quiénes son los asesores?"]) {
      expect(detectInfoTopic(t), t).toBe("equipo");
    }
  });

  it("servicios", () => {
    for (const t of ["¿Qué servicios tienen?", "qué tratamientos manejan", "qué ofrecen", "me mandas el catálogo"]) {
      expect(detectInfoTopic(t), t).toBe("servicios");
    }
  });

  it("si mezcla otra cosa o no es clara, no interviene", () => {
    for (const t of [
      "¿Dónde están y cuánto cuesta una limpieza?",
      "quiero agendar, ¿dónde están?",
      "dónde está mi cita",
      "¿qué servicios tienen y a qué hora abren?",
      "hola",
      "gracias",
      "dónde están y quiénes son los especialistas",
      "",
    ]) {
      expect(detectInfoTopic(t), t).toBeNull();
    }
  });

  it("un mensaje largo no cuenta como pregunta simple", () => {
    expect(detectInfoTopic("Hola buenas tardes, quería saber un poco más sobre ustedes, me gustaría ver dónde están ubicados y todo eso")).toBeNull();
  });
});

describe("respuestas", () => {
  it("ubicación: dirección y mapas; sin datos útiles no responde", () => {
    const t = renderLocationAnswer([
      { name: "SUCURSAL CENTRO", address: "PLAZA PRINCIPAL 123", googleMapsUrl: "https://maps.app.goo.gl/abc", appleMapsUrl: null },
    ]);
    expect(t).toContain("SUCURSAL CENTRO");
    expect(t).toContain("PLAZA PRINCIPAL 123");
    expect(t).toContain("https://maps.app.goo.gl/abc");
    expect(renderLocationAnswer([{ name: "Sala", address: null }])).toBeNull();
    expect(renderLocationAnswer([])).toBeNull();
  });

  it("equipo: nombres y especialidad", () => {
    const t = renderTeamAnswer([{ name: "ELENA", specialty: "Especialidad A" }, { name: "MARTA", specialty: null }]);
    expect(t).toContain("• ELENA — Especialidad A");
    expect(t).toContain("• MARTA");
    expect(renderTeamAnswer([])).toBeNull();
  });

  it("servicios: solo nombres, sin repetir ni inventar precios", () => {
    const t = renderServicesAnswer([{ name: "Servicio A" }, { name: "Servicio A" }, { name: "Servicio B (paquete)" }]);
    expect(t).toContain("• Servicio A");
    expect(t!.match(/Servicio A/g)).toHaveLength(1);
    expect(t).not.toContain("$");
    expect(renderServicesAnswer([])).toBeNull();
  });
});

describe("equipo según el rol del negocio", () => {
  it("deriva los plurales del nombre del rol", () => {
    expect(teamTermsFromRole("Instructor")).toEqual(["instructores"]);
    expect(teamTermsFromRole("Asesor/a")).toEqual(["asesores", "asesoras"]);
    expect(teamTermsFromRole("Profesional")).toEqual([]);
    expect(teamTermsFromRole("Agente de ventas")).toEqual([]);
    expect(teamTermsFromRole(null)).toEqual([]);
  });
  it("reconoce el rol del negocio como pregunta de equipo", () => {
    const teamTerms = teamTermsFromRole("Instructor");
    expect(detectInfoTopic("¿qué instructores tienen?")).toBeNull();
    expect(detectInfoTopic("¿qué instructores tienen?", { teamTerms })).toBe("equipo");
    expect(detectInfoTopic("cuántos instructores hay", { teamTerms })).toBe("equipo");
  });
  it("los términos de cada negocio (instructores, asesores…) salen del rol, no del código", () => {
    expect(detectInfoTopic("qué instructores tienen")).toBeNull();
    expect(detectInfoTopic("¿Quiénes son los instructores?", { teamTerms: teamTermsFromRole("Instructor") })).toBe("equipo");
  });
  it("no se confunde con mensajes mezclados", () => {
    const teamTerms = teamTermsFromRole("Asesor/a");
    expect(detectInfoTopic("quiero agendar con los asesores", { teamTerms })).toBeNull();
  });
});

describe("no secuestra mensajes que no son la pregunta de información", () => {
  it.each([
    "Mi dirección es Calle Reforma 123",
    "mi dirección es Av. Juárez 45, colonia centro",
    "te comparto mi ubicación",
    "les mando mi ubicación ahorita",
    "mi ubicación actual es el parque",
    "estoy en la calle 5 de mayo",
  ])("ubicación del cliente: %s", (t) => {
    expect(detectInfoTopic(t), t).toBeNull();
  });

  it.each([
    "quiero hablar con el equipo de ventas",
    "me comunican con el equipo de soporte?",
    "pásame con alguien del equipo",
    "necesito hablar con el equipo",
  ])("pedir una persona o un área no devuelve la lista de profesionales: %s", (t) => {
    expect(detectInfoTopic(t), t).toBeNull();
  });

  it("las preguntas reales siguen contestándose", () => {
    expect(detectInfoTopic("¿cuál es su dirección?")).toBe("ubicacion");
    expect(detectInfoTopic("me mandas la ubicación")).toBe("ubicacion");
    expect(detectInfoTopic("¿quiénes son el equipo?")).toBe("equipo");
    expect(detectInfoTopic("su equipo")).toBe("equipo");
  });
});
