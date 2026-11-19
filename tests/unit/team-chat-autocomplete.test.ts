import { describe, expect, it } from "vitest";
import { extractMentions, findMentionContext, mentionOptions, mentionToken } from "@/lib/team-chat";

const members = [
  { userId: "u_ana", name: "Ana López" },
  { userId: "u_juan", name: "Juan Pérez" },
  { userId: "u_juan2", name: "Juan Carlos Soto" },
  { userId: "u_jose", name: "José Ramírez" },
];

describe("findMentionContext", () => {
  it("detecta una @ recién escrita", () => {
    expect(findMentionContext("@", 1)).toEqual({ start: 0, query: "" });
    expect(findMentionContext("hola @ju", 8)).toEqual({ start: 5, query: "ju" });
  });

  it("solo mira hasta el cursor", () => {
    // el cursor está justo después de '@ju', aunque el texto siga
    expect(findMentionContext("hola @ju mundo", 8)).toEqual({ start: 5, query: "ju" });
  });

  it("no hay mención si ya se cerró con un espacio o no empieza una palabra", () => {
    expect(findMentionContext("hola @juan ", 11)).toBeNull();
    expect(findMentionContext("correo@dominio", 14)).toBeNull();
    expect(findMentionContext("sin arroba", 10)).toBeNull();
  });

  it("acepta acentos y guion bajo en lo ya escrito", () => {
    expect(findMentionContext("@José_Ra", 8)).toEqual({ start: 0, query: "José_Ra" });
  });

  it("después de un salto de línea también cuenta", () => {
    expect(findMentionContext("uno\n@an", 7)).toEqual({ start: 4, query: "an" });
  });
});

describe("mentionToken", () => {
  it("usa el primer nombre cuando es único", () => {
    expect(mentionToken(members[0]!, members)).toBe("Ana");
    expect(mentionToken(members[3]!, members)).toBe("José");
  });

  it("si otra persona comparte primer nombre, usa el nombre completo con _", () => {
    expect(mentionToken(members[1]!, members)).toBe("Juan_Pérez");
    expect(mentionToken(members[2]!, members)).toBe("Juan_Carlos_Soto");
  });

  it("lo que inserta realmente nombra a ESA persona (ida y vuelta con extractMentions)", () => {
    for (const m of members) {
      const token = mentionToken(m, members);
      const others = members.filter((x) => x.userId !== m.userId);
      expect(extractMentions(`@${token} hola`, members, others[0]!.userId)).toContain(m.userId);
    }
    // y el token de un Juan NO avisa al otro Juan
    expect(extractMentions("@Juan_Pérez", members, "u_ana")).toEqual(["u_juan"]);
  });
});

describe("mentionOptions", () => {
  it("con solo '@' ofrece @todos y los miembros, sin mí", () => {
    const o = mentionOptions(members, "", "u_ana");
    expect(o[0]).toMatchObject({ label: "@todos", token: "todos" });
    expect(o.map((x) => x.label)).toEqual(["@todos", "José Ramírez", "Juan Carlos Soto", "Juan Pérez"]);
  });

  it("filtra por el inicio de cualquier palabra del nombre, sin acentos ni mayúsculas", () => {
    expect(mentionOptions(members, "jo", "u_ana").map((x) => x.label)).toEqual(["José Ramírez"]);
    expect(mentionOptions(members, "RAMI", "u_ana").map((x) => x.label)).toEqual(["José Ramírez"]);
    expect(mentionOptions(members, "juan", "u_ana").map((x) => x.label)).toEqual([
      "Juan Carlos Soto",
      "Juan Pérez",
    ]);
  });

  it("'@to' sugiere @todos; sin coincidencias no sugiere nada", () => {
    expect(mentionOptions(members, "to", "u_ana")[0]?.token).toBe("todos");
    expect(mentionOptions(members, "zzz", "u_ana")).toEqual([]);
  });

  it("nunca me ofrece a mí mismo", () => {
    expect(mentionOptions(members, "ana", "u_ana").map((x) => x.key)).not.toContain("u_ana");
  });

  it("respeta el límite", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ userId: `u${i}`, name: `Persona ${i}` }));
    expect(mentionOptions(many, "", "x", 6)).toHaveLength(6);
  });
});
