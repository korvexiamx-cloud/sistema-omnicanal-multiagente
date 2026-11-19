import { describe, expect, it } from "vitest";
import { pickAssignee } from "@/server/ai/assign-rule";

const team = [
  { id: "u1", name: "Marta Dueña", specialty: null, isOwner: true },
  { id: "u2", name: "Laura Pérez", specialty: "Instalación, Mantenimiento", isOwner: false },
  { id: "u3", name: "Diego Ruiz", specialty: "Auditoría / Proyectos", isOwner: false },
];

describe("pickAssignee", () => {
  it("la persona que el cliente nombra manda sobre todo", () => {
    expect(pickAssignee({ candidates: team, customerTexts: ["quiero con Diego, aunque es de instalación"] })?.id).toBe("u3");
    expect(pickAssignee({ candidates: team, customerTexts: ["con Laura Pérez por favor"] })?.id).toBe("u2");
  });
  it("un cliente que se llama igual que alguien del equipo no se asigna a esa persona", () => {
    expect(pickAssignee({ candidates: team, customerTexts: ["hola, soy Laura y busco instalación"] })?.id).toBe("u2");
    expect(pickAssignee({ candidates: team, customerTexts: ["hola soy Diego, algo personalizado"] })?.id).toBe("u1");
  });
  it("por especialidad (con variantes de la palabra)", () => {
    expect(pickAssignee({ candidates: team, customerTexts: ["me interesa la instalación"] })?.id).toBe("u2");
    expect(pickAssignee({ candidates: team, customerTexts: ["necesito mantenimientos"] })?.id).toBe("u2");
    expect(pickAssignee({ candidates: team, customerTexts: ["busco un auditor"] })?.id).toBe("u3");
  });
  it("empate entre especialidades → asesor principal, sin adivinar", () => {
    expect(pickAssignee({ candidates: team, customerTexts: ["instalación y auditoría"] })?.id).toBe("u1");
  });
  it("sin coincidencia → asesor principal, aunque el modelo haya elegido a otro", () => {
    expect(pickAssignee({ candidates: team, customerTexts: ["algo personalizado"], modelChoice: { id: "u3" } })?.id).toBe("u1");
  });
  it("sin dueño en la lista → lo del modelo si es válido; si no, nadie", () => {
    const sinDueno = team.filter((t) => !t.isOwner);
    expect(pickAssignee({ candidates: sinDueno, customerTexts: ["hola"], modelChoice: { id: "u3" } })?.id).toBe("u3");
    expect(pickAssignee({ candidates: sinDueno, customerTexts: ["hola"], modelChoice: { id: "zzz" } })).toBeNull();
    expect(pickAssignee({ candidates: [], customerTexts: ["hola"] })).toBeNull();
  });
  it("un término corto no confunde por coincidencia parcial", () => {
    const t = [{ id: "a", name: "Ana López", specialty: "SEO", isOwner: false }, { id: "b", name: "Beto Cruz", specialty: null, isOwner: true }];
    expect(pickAssignee({ candidates: t, customerTexts: ["quiero seo para mi tienda"] })?.id).toBe("a");
    expect(pickAssignee({ candidates: t, customerTexts: ["necesito seguros"] })?.id).toBe("b");
  });
});
