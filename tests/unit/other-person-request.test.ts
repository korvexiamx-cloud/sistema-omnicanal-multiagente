import { describe, expect, it } from "vitest";
import { wantsOtherPerson } from "@/lib/other-person-request";

describe("wantsOtherPerson", () => {
  it.each([
    "Mejor quiero que me atienda otra persona",
    "¿quiénes más hay?",
    "quiero cambiar de especialista",
    "¿con quién más se puede?",
    "prefiero otra instructora",
    "¿hay alguien más?",
    "que me atienda otro",
    "quiero otra masajista",
    "me puede atender otro entrenador",
    "quiero cambiar de entrenador",
    "¿puede ser con otra asesora?",
    "quiero cambiar de asesor",
  ])("detecta: %s", (t) => expect(wantsOtherPerson(t)).toBe(true));

  it.each([
    "A las 16:00",
    "con Marta a las 4",
    "gracias",
    "quiero cambiar mi cita a otra hora",
    "mejor otro día",
    "otra fecha por favor",
    "quiero cambiar de horario",
    "cámbiala al viernes",
    "quiero cambiar al lunes",
    "tengo otra pregunta",
    "",
    null,
    undefined,
  ])("no detecta: %s", (t) => expect(wantsOtherPerson(t as string | null | undefined)).toBe(false));
});

import { mentionsAnyName } from "@/lib/other-person-request";

describe("mentionsAnyName", () => {
  const team = ["MARTA RODRIGUEZ", "ELENA MARTINEZ"];
  it("detecta nombre de pila o apellido, sin importar acentos ni mayúsculas", () => {
    expect(mentionsAnyName("quiero con Marta", team)).toBe(true);
    expect(mentionsAnyName("con la especialista Martínez", team)).toBe(true);
  });
  it("no detecta cuando no nombra a nadie", () => {
    expect(mentionsAnyName("quiero otra masajista a la misma hora", team)).toBe(false);
    expect(mentionsAnyName("", team)).toBe(false);
    expect(mentionsAnyName(null, team)).toBe(false);
  });
});
