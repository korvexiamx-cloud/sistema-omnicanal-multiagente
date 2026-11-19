import { afterEach, describe, expect, it, vi } from "vitest";
import { NAV_REFRESH_EVENT, requestNavRefresh } from "@/lib/nav-counters";

describe("aviso al menú para releer los contadores", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sin ventana (servidor) no hace nada ni lanza", () => {
    expect(() => requestNavRefresh()).not.toThrow();
  });

  it("dispara el evento que escucha el menú", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const onRefresh = vi.fn();
    target.addEventListener(NAV_REFRESH_EVENT, onRefresh);
    requestNavRefresh();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
