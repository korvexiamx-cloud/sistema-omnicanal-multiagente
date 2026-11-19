import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentModeCard } from "@/components/agent/agent-mode-card";

const render = (value: "legacy" | "agent") =>
  renderToStaticMarkup(createElement(AgentModeCard, { value, onChange: async () => undefined }));

describe("interruptor del modo agente", () => {
  it("en modo clásico sale apagado", () => {
    const html = render("legacy");
    expect(html).toContain("Modo agente (experimental)");
    expect(html).not.toContain("checked");
  });

  it("en modo agente sale encendido", () => {
    expect(render("agent")).toContain("checked");
  });
});
