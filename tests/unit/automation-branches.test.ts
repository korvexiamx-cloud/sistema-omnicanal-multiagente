import { describe, expect, it } from "vitest";
import {
  compileSteps,
  flowIssues,
  macroStepsError,
  MAX_DEPTH,
  MAX_TOTAL_STEPS,
  parseProgram,
  stepSchema,
  stepsLimitError,
  walkProgram,
  type FlowCondition,
  type FlowStep,
} from "@/lib/automation-flows";

const send = (text: string): FlowStep => ({ type: "send_text", text });
const tagged: FlowCondition[] = [{ type: "has_tag", tagId: "t" }];
const branch = (then: FlowStep[], els: FlowStep[], conditions: FlowCondition[] = tagged): FlowStep => ({
  type: "branch",
  conditions,
  then,
  else: els,
});
const texts = (acts: ReturnType<typeof walkProgram>) => acts.map((a) => (a.type === "send_text" ? a.text : a.type));

describe("ramas «Si… / Si no…»", () => {
  it("se aplana a «si no, salta» y «al terminar el sí, salta al final»", () => {
    const program = compileSteps([send("a"), branch([send("sí")], [send("no")]), send("z")]);
    expect(program.map((p) => p.type)).toEqual(["send_text", "if", "send_text", "goto", "send_text", "send_text"]);
    expect(program[1]).toMatchObject({ type: "if", elseTo: 4 });
    expect(program[3]).toMatchObject({ type: "goto", to: 5 });
  });

  it("recorre solo la rama que toca y sigue después", () => {
    const program = compileSteps([send("a"), branch([send("sí")], [send("no")]), send("z")]);
    expect(texts(walkProgram(program, () => true))).toEqual(["a", "sí", "z"]);
    expect(texts(walkProgram(program, () => false))).toEqual(["a", "no", "z"]);
  });

  it("una rama sin «No» simplemente sigue de largo", () => {
    const program = compileSteps([branch([send("sí")], []), send("z")]);
    expect(texts(walkProgram(program, () => false))).toEqual(["z"]);
  });

  it("ramas dentro de ramas y una espera dentro de una rama conservan su orden", () => {
    const steps: FlowStep[] = [
      branch([branch([send("sí-sí")], [{ type: "wait", minutes: 5 }, send("sí-no")])], [send("no")]),
      send("fin"),
    ];
    const program = compileSteps(steps);
    // Se cumple la condición de la rama externa y NO la de la interna.
    let n = 0;
    const out = walkProgram(program, () => n++ === 0);
    expect(texts(out)).toEqual(["wait", "sí-no", "fin"]);
  });

  it("un guardia «seguir solo si…» detiene el recorrido", () => {
    const program = compileSteps([send("a"), { type: "only_if", conditions: tagged }, send("b")]);
    expect(texts(walkProgram(program, () => false))).toEqual(["a"]);
    expect(texts(walkProgram(program, () => true))).toEqual(["a", "b"]);
  });

  it("un programa guardado de antes (lineal) sigue siendo válido", () => {
    expect(parseProgram([{ type: "send_text", text: "hola" }, { type: "wait", minutes: 5 }, { type: "raro" }])).toHaveLength(2);
  });

  it("revisión: pide condición y algo que hacer, y señala la ruta del paso incompleto", () => {
    const issues = flowIssues({
      conditions: [],
      steps: [send("ok"), branch([{ type: "add_tag", tagId: "" }], [], []), branch([], [], tagged)],
    });
    expect(issues).toContain("Paso 2: agrega al menos una condición.");
    expect(issues).toContain("Paso 2 → Sí → paso 1: elige la etiqueta.");
    expect(issues).toContain("Paso 3: agrega algo que hacer en alguna de las dos ramas.");
  });

  it("límites: anidado y total de pasos", () => {
    let nested: FlowStep[] = [send("hondo")];
    for (let i = 0; i < MAX_DEPTH; i++) nested = [branch(nested, [])];
    expect(stepsLimitError(nested)).toMatch(/ramas/);
    expect(stepsLimitError([branch([send("a")], [])])).toBeNull();
    const many = Array.from({ length: MAX_TOTAL_STEPS + 1 }, () => send("x"));
    expect(stepsLimitError(many)).toMatch(/Demasiados/);
  });

  it("una espera dentro de una rama también invalida una macro", () => {
    expect(macroStepsError([branch([{ type: "wait", minutes: 5 }], [])])).not.toBeNull();
  });

  it("el esquema acepta ramas anidadas y rechaza una rama mal formada", () => {
    expect(stepSchema.safeParse(branch([branch([send("a")], [])], [send("b")])).success).toBe(true);
    expect(stepSchema.safeParse({ type: "branch", conditions: [], then: "no" }).success).toBe(false);
  });
});
