// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { CatalogSalesToggle } from "@/components/agent/catalog-sales-toggle";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function montar() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(createElement(CatalogSalesToggle)); });
  await flush();
  return { el, root };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("CatalogSalesToggle", () => {
  it("muestra el estado guardado y al marcarlo lo guarda con PUT", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? Response.json({ autoRecordSales: true })
        : Response.json({ autoRecordSales: false })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { el, root } = await montar();
    const box = el.querySelector("input[type=checkbox]") as HTMLInputElement;
    expect(box).toBeTruthy();
    expect(box.checked).toBe(false);
    expect(el.textContent).toContain("Registrar la venta y descontar inventario");

    await act(async () => { box.click(); });
    await flush();
    const put = fetchMock.mock.calls.find((c) => c[1]?.method === "PUT")!;
    expect(put[0]).toBe("/api/catalog/settings");
    expect(JSON.parse(put[1]!.body as string)).toEqual({ autoRecordSales: true });
    expect((el.querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(true);
    await act(async () => root.unmount());
  });

  it("si guardar falla, avisa y deja la casilla como estaba", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT" ? new Response(null, { status: 500 }) : Response.json({ autoRecordSales: false })
    ));
    const { el, root } = await montar();
    await act(async () => { (el.querySelector("input[type=checkbox]") as HTMLInputElement).click(); });
    await flush();
    expect(el.textContent).toContain("No se pudo guardar");
    expect((el.querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(false);
    await act(async () => root.unmount());
  });

  it("sin permiso o con el catálogo apagado (la ruta responde 403/404) no pinta nada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const { el, root } = await montar();
    expect(el.querySelector("input")).toBeNull();
    expect(el.textContent).toBe("");
    await act(async () => root.unmount());
  });
});
