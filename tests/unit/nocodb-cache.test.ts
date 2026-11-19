import { describe, expect, it } from "vitest";
import { TtlCache } from "@/server/kb/nocodb";

describe("caché de NocoDB (columnas y resultados)", () => {
  it("devuelve lo guardado mientras no venza y lo olvida después", () => {
    const cache = new TtlCache<string>(1000, 10);
    cache.set("k", "v", 0);
    expect(cache.get("k", 999)).toBe("v");
    expect(cache.get("k", 1001)).toBeUndefined();
    // Lo vencido se borra: otra lectura tampoco lo encuentra.
    expect(cache.get("k", 1002)).toBeUndefined();
  });

  it("con el tope lleno saca el más viejo y no crece sin límite", () => {
    const cache = new TtlCache<number>(60_000, 3);
    cache.set("a", 1, 0);
    cache.set("b", 2, 1);
    cache.set("c", 3, 2);
    cache.set("d", 4, 3);
    expect(cache.get("a", 4)).toBeUndefined();
    expect(cache.get("b", 4)).toBe(2);
    expect(cache.get("d", 4)).toBe(4);
  });

  it("actualizar una llave que ya existe no saca a otra", () => {
    const cache = new TtlCache<number>(60_000, 2);
    cache.set("a", 1, 0);
    cache.set("b", 2, 1);
    cache.set("a", 10, 2);
    expect(cache.get("a", 3)).toBe(10);
    expect(cache.get("b", 3)).toBe(2);
  });

  it("clear lo vacía", () => {
    const cache = new TtlCache<number>(1000);
    cache.set("a", 1, 0);
    cache.clear();
    expect(cache.get("a", 1)).toBeUndefined();
  });
});
