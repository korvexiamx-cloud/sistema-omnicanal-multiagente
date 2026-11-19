// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAutosave } from "@/components/use-autosave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ save, onApi }: { save: (v: { on: boolean }) => Promise<boolean>; onApi: (set: (v: boolean) => void) => void }) {
  const [on, setOn] = useState(false);
  onApi(setOn);
  const { status } = useAutosave({ value: { on }, ready: true, save, delay: 10 });
  return createElement("span", null, status);
}

describe("useAutosave (render real, sin resetKey)", () => {
  it("guarda el cambio de una casilla aunque el componente no pase resetKey (bug de Modo staff)", async () => {
    const save = vi.fn(async () => true);
    let setOn: ((v: boolean) => void) | null = null;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => {
      root.render(createElement(Harness, { save, onApi: (s) => (setOn = s) }));
    });
    expect(save).not.toHaveBeenCalled(); // la primera carga es la línea base
    await act(async () => {
      setOn!(true);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ on: true });
    expect(el.textContent).toBe("saved");
    await act(async () => root.unmount());
  });
});
