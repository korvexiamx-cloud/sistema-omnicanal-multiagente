// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeEventSource {
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = 1;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener() {}
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

describe("SSE: reconecta cuando el navegador cierra la conexión (502/401)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("tras un error con la conexión cerrada abre una nueva, y la reconexión avisa a los consumidores", async () => {
    const { useEvents } = await import("@/components/use-events");
    const onReconnect = vi.fn();
    function Probe() {
      useEvents({ onReconnect });
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    expect(FakeEventSource.instances).toHaveLength(1);

    const first = FakeEventSource.instances[0]!;
    first.readyState = FakeEventSource.CLOSED; // lo que hace el navegador ante un 502
    first.onerror?.();
    expect(FakeEventSource.instances).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(2_100);
    });
    expect(FakeEventSource.instances).toHaveLength(2);

    FakeEventSource.instances[1]!.onopen?.();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });
});
