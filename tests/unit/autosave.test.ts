import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutosaveController, BaselineGate } from "@/lib/autosave";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function make(saveImpl: (v: string) => Promise<boolean> = async () => true) {
  const save = vi.fn(saveImpl);
  const statuses: string[] = [];
  const c = new AutosaveController<string>({ save, delay: 500, onStatus: (s) => statuses.push(s) });
  return { c, save, statuses };
}

describe("AutosaveController", () => {
  it("el primer valor es la línea base y no se guarda", async () => {
    const { c, save } = make();
    c.update("a");
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).not.toHaveBeenCalled();
  });

  it("junta varios cambios en un solo guardado (debounce) con el último valor", async () => {
    const { c, save, statuses } = make();
    c.baseline("a");
    c.update("b");
    await vi.advanceTimersByTimeAsync(300);
    c.update("bc");
    await vi.advanceTimersByTimeAsync(300);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("bc");
    expect(statuses.at(-1)).toBe("saved");
  });

  it("no guarda si el valor vuelve a lo ya guardado", async () => {
    const { c, save, statuses } = make();
    c.baseline("a");
    c.update("b");
    c.update("a");
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toBe("idle");
  });

  it("un cambio durante el guardado se guarda después, sin solaparse", async () => {
    let release: (() => void) | undefined;
    const calls: string[] = [];
    const { c } = make(
      (v) =>
        new Promise<boolean>((resolve) => {
          calls.push(v);
          release = () => resolve(true);
        })
    );
    c.baseline("a");
    c.update("b");
    await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual(["b"]);
    c.update("c"); // llega con el primero en vuelo
    await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual(["b"]); // aún no: no se solapan
    release?.();
    await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual(["b", "c"]);
    release?.();
    await vi.advanceTimersByTimeAsync(10);
  });

  it("si falla queda en error y «flush» reintenta", async () => {
    let ok = false;
    const { c, save, statuses } = make(async () => ok);
    c.baseline("a");
    c.update("b");
    await vi.advanceTimersByTimeAsync(600);
    expect(statuses.at(-1)).toBe("error");
    ok = true;
    await c.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("una excepción al guardar cuenta como error, no revienta", async () => {
    const { c, statuses } = make(async () => {
      throw new Error("red");
    });
    c.baseline("a");
    c.update("b");
    await vi.advanceTimersByTimeAsync(600);
    expect(statuses.at(-1)).toBe("error");
  });

  it("dispose guarda lo pendiente sin esperar", async () => {
    const { c, save } = make();
    c.baseline("a");
    c.update("b");
    c.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledWith("b");
  });
});

describe("AutosaveController: el servidor normaliza lo guardado", () => {
  it("si save devuelve { value } eso cuenta como guardado y no se vuelve a guardar", async () => {
    const calls: string[] = [];
    const statuses: string[] = [];
    const c = new AutosaveController<string>({
      delay: 500,
      onStatus: (s) => statuses.push(s),
      save: async (v) => {
        calls.push(v);
        return { value: `${v}!` }; // p. ej. ids nuevos devueltos por el servidor
      },
    });
    c.baseline("a");
    c.update("b");
    await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual(["b"]);
    c.update("b!"); // la pantalla se actualiza con lo devuelto
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toEqual(["b"]);
    expect(statuses.at(-1)).toBe("saved");
  });
});

describe("BaselineGate (cuándo re-toma la línea base el hook)", () => {
  it("sin resetKey toma la base UNA vez: un cambio del valor ya no la mueve", () => {
    const g = new BaselineGate();
    expect(g.ready).toBe(false);
    expect(g.take(undefined)).toBe(true);
    expect(g.ready).toBe(true);
    // Cada cambio de valor vuelve a correr el efecto: no debe re-tomar la base (eso dejaba sin guardar Modo staff).
    expect(g.take(undefined)).toBe(false);
    expect(g.take(undefined)).toBe(false);
  });

  it("re-toma la base solo cuando cambia resetKey", () => {
    const g = new BaselineGate();
    expect(g.take(0)).toBe(true);
    expect(g.take(0)).toBe(false);
    expect(g.take(1)).toBe(true);
    expect(g.take(1)).toBe(false);
    expect(g.take("x")).toBe(true);
  });
});
