import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConditionsEditor, defaultCondition, defaultStep, type AutomationOptions } from "@/components/settings/automation-editors";
import { FlowCanvas, StartNode, paletteTypes } from "@/components/settings/flow-canvas";
import {
  CONDITION_LABEL,
  MAX_DEPTH,
  STEP_LABEL,
  type FlowCondition,
  type FlowStep,
  type FlowStepType,
} from "@/lib/automation-flows";

const options: AutomationOptions = {
  tags: [{ id: "tag_1", name: "VIP" }],
  stages: [
    { id: "stg_1", name: "NUEVO", kind: "open" },
    { id: "stg_2", name: "PERDIDO", kind: "lost" },
  ],
  catalog: [{ id: "cat_1", name: "Servicio A" }],
  locations: [{ id: "loc_1", name: "Sucursal Centro" }],
  profiles: [{ userId: "u_1", name: "Dra. Ana" }],
  members: [{ userId: "u_1", name: "Ana" }],
};

const noop = () => {};

function canvas(steps: FlowStep[], allowWait = true) {
  return renderToStaticMarkup(
    createElement(FlowCanvas, {
      start: createElement(StartNode, { title: "Cuándo arranca" }),
      filter: { conditions: [], onChange: noop },
      steps,
      onChange: noop,
      options,
      allowWait,
      endLabel: "Fin del flujo",
    })
  );
}

describe("lienzo de macros y flujos (render de servidor)", () => {
  it("pinta una tarjeta por paso, con su etiqueta y lo que hace en palabras", () => {
    const types = (Object.keys(STEP_LABEL) as FlowStepType[]).filter((t) => t !== "branch");
    const html = canvas(types.map((t) => defaultStep(t)));
    for (const t of types) expect(html).toContain(STEP_LABEL[t]);
    expect(html).toContain("Cuándo arranca");
    expect(html).toContain("Fin del flujo");
    // Sin lo elegido, la tarjeta dice qué falta.
    expect(html).toContain("Falta completar");
    expect(html).toContain("Sin filtro: sigue siempre");
  });

  it("una rama se abre en «Sí» y «No» con los pasos de cada lado, y usa los nombres reales", () => {
    const branch: FlowStep = {
      id: "b1",
      type: "branch",
      conditions: [{ type: "has_tag", tagId: "tag_1" }],
      then: [{ id: "a", type: "add_tag", tagId: "tag_1" }],
      else: [{ id: "c", type: "send_text", text: "Hola, ¿en qué te ayudo?" }],
    };
    const html = canvas([branch]);
    expect(html).toContain("Sí se cumple");
    expect(html).toContain("No se cumple");
    expect(html).toContain("tiene la etiqueta «VIP»");
    expect(html).toContain("Etiqueta «VIP»");
    expect(html).toContain("Hola, ¿en qué te ayudo?");
  });

  it("una lista vacía invita a agregar el primer paso", () => {
    expect(canvas([])).toContain("Agrega el primer paso");
  });

  it("el menú de pasos: una macro no espera y las ramas tienen tope de anidado", () => {
    expect(paletteTypes(true, 1)).toContain("wait");
    expect(paletteTypes(false, 1)).not.toContain("wait");
    expect(paletteTypes(true, 1)).toContain("branch");
    expect(paletteTypes(true, MAX_DEPTH)).not.toContain("branch");
  });

  it("dibuja cada tipo de condición y un paso con una referencia que ya no existe", () => {
    const types = Object.keys(CONDITION_LABEL) as FlowCondition["type"][];
    const html = renderToStaticMarkup(
      createElement(ConditionsEditor, { conditions: types.map(defaultCondition), onChange: noop, options })
    );
    for (const t of types) expect(html).toContain(CONDITION_LABEL[t]);

    const gone = canvas([{ id: "x", type: "add_tag", tagId: "tag_borrada" }]);
    expect(gone).toContain("etiqueta borrada");
  });
});
