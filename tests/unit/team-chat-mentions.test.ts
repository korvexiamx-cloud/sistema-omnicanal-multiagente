import { describe, expect, it } from "vitest";
import { extractMentions } from "@/lib/team-chat";

const members = [
  { userId: "u_ana", name: "Ana López" },
  { userId: "u_juan", name: "Juan Pérez" },
  { userId: "u_jose", name: "José Luis Ramírez" },
  { userId: "u_juan2", name: "Juan Carlos Soto" },
];

describe("extractMentions", () => {
  it("reconoce el primer nombre: '@juan donde estas?'", () => {
    // Hay dos Juan: a los dos les llega el aviso.
    expect(extractMentions("@juan donde estas ?", members, "u_ana").sort()).toEqual(["u_juan", "u_juan2"]);
  });

  it("ignora mayúsculas y acentos", () => {
    expect(extractMentions("@JOSE ven", members, "u_ana")).toEqual(["u_jose"]);
    expect(extractMentions("hola @José", members, "u_ana")).toEqual(["u_jose"]);
  });

  it("reconoce el nombre completo pegado para distinguir homónimos", () => {
    expect(extractMentions("@juan_perez ¿dónde estás?", members, "u_ana")).toEqual(["u_juan"]);
    expect(extractMentions("@juan.carlos.soto", members, "u_ana")).toEqual(["u_juan2"]);
    expect(extractMentions("@juanperez", members, "u_ana")).toEqual(["u_juan"]);
  });

  it("'@todos' avisa a todo el equipo, menos a quien escribe", () => {
    expect(extractMentions("@todos reunión a las 5", members, "u_ana").sort()).toEqual([
      "u_jose",
      "u_juan",
      "u_juan2",
    ]);
    expect(extractMentions("@equipo atención", members, "u_ana")).toHaveLength(3);
  });

  it("nunca incluye al autor", () => {
    expect(extractMentions("@ana yo misma", members, "u_ana")).toEqual([]);
  });

  it("puntuación pegada al nombre no estorba", () => {
    expect(extractMentions("gracias @jose, listo", members, "u_ana")).toEqual(["u_jose"]);
    expect(extractMentions("¿@jose?", members, "u_ana")).toEqual(["u_jose"]);
    expect(extractMentions("va @jose.", members, "u_ana")).toEqual(["u_jose"]);
  });

  it("no hay falsos positivos: nombres parciales, correos o sin @", () => {
    expect(extractMentions("@juanito", members, "u_ana")).toEqual([]);
    expect(extractMentions("escríbeme a correo@dominio.com", members, "u_ana")).toEqual([]);
    expect(extractMentions("juan donde estas", members, "u_ana")).toEqual([]);
    expect(extractMentions("@", members, "u_ana")).toEqual([]);
  });

  it("sin miembros o sin menciones devuelve vacío", () => {
    expect(extractMentions("@juan", [], "u_ana")).toEqual([]);
    expect(extractMentions("hola equipo", members, "u_ana")).toEqual([]);
  });

  it("varias menciones y repetidas no duplican", () => {
    expect(extractMentions("@jose @jose y @juan_perez", members, "u_ana").sort()).toEqual(["u_jose", "u_juan"]);
  });
});
