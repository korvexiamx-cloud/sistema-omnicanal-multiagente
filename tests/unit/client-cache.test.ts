import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedGet, invalidateCache } from "@/lib/client-cache";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("cachedGet", () => {
  beforeEach(() => {
    invalidateCache();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("deduplica peticiones en vuelo y reutiliza la respuesta dentro del TTL", async () => {
    const f = vi.fn(async () => json({ a: 1 }));
    vi.stubGlobal("fetch", f);
    const [r1, r2] = await Promise.all([cachedGet("/api/x"), cachedGet("/api/x")]);
    expect(await r1.json()).toEqual({ a: 1 });
    expect(await r2.json()).toEqual({ a: 1 });
    await cachedGet("/api/x");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("cada llamada recibe un Response propio (el cuerpo se puede leer varias veces)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ok: true })));
    const a = await cachedGet("/api/y");
    const b = await cachedGet("/api/y");
    expect(a).not.toBe(b);
    expect(await a.json()).toEqual(await b.json());
  });

  it("vuelve a pedir pasado el TTL", async () => {
    const f = vi.fn(async () => json({ n: 1 }));
    vi.stubGlobal("fetch", f);
    await cachedGet("/api/z", 1000);
    vi.advanceTimersByTime(1500);
    await cachedGet("/api/z", 1000);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("invalidateCache (con prefijo) fuerza una lectura nueva", async () => {
    const f = vi.fn(async () => json({ n: 1 }));
    vi.stubGlobal("fetch", f);
    await cachedGet("/api/settings/team");
    await cachedGet("/api/pipeline/stages");
    invalidateCache("/api/settings/team");
    await cachedGet("/api/settings/team");
    await cachedGet("/api/pipeline/stages");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("un error (4xx/5xx) NO se guarda: el siguiente intento vuelve a pedir", async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ error: "x" }, 500)).mockResolvedValueOnce(json({ ok: 1 }));
    vi.stubGlobal("fetch", f);
    const bad = await cachedGet("/api/e");
    expect(bad.status).toBe(500);
    const good = await cachedGet("/api/e");
    expect(good.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("un fallo de red tampoco se guarda", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce(json({ ok: 1 }));
    vi.stubGlobal("fetch", f);
    await expect(cachedGet("/api/n")).rejects.toThrow("red");
    expect((await cachedGet("/api/n")).ok).toBe(true);
  });
});
