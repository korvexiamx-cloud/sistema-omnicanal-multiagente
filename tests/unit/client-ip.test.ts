import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/client-ip";

const h = (o: Record<string, string>) => new Headers(o);

describe("clientIp", () => {
  it("prefiere x-real-ip del proxy", () => {
    expect(clientIp(h({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" }))).toBe("1.1.1.1");
  });
  it("ignora el primer valor falsificable de x-forwarded-for", () => {
    expect(clientIp(h({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" }))).toBe("2.2.2.2");
  });
  it("rotar la cabecera falsa no cambia la identidad", () => {
    const a = clientIp(h({ "x-forwarded-for": "1.1.1.1, 3.3.3.3" }));
    const b = clientIp(h({ "x-forwarded-for": "8.8.8.8, 3.3.3.3" }));
    expect(a).toBe(b);
  });
  it("usa el fallback sin cabeceras", () => {
    expect(clientIp(h({}), "local")).toBe("local");
    expect(clientIp(null)).toBe("unknown");
  });
});
