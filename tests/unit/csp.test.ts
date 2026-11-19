import { describe, expect, it } from "vitest";
import nextConfig, { ASSET_CSP, CSP } from "../../next.config";

const directive = (name: string) =>
  CSP.split("; ")
    .find((d) => d.startsWith(`${name} `))
    ?.slice(name.length + 1)
    .split(" ") ?? [];

describe("CSP del CRM", () => {
  it("cubre todas las directivas de carga (nada cae al default por descuido)", () => {
    for (const d of ["default-src", "script-src", "style-src", "img-src", "media-src", "font-src", "connect-src", "frame-src", "object-src", "base-uri", "form-action", "frame-ancestors"]) {
      expect(directive(d).length, d).toBeGreaterThan(0);
    }
  });

  it("nadie puede enmarcar el CRM ni cargar plugins, y la base y los formularios son la propia instancia", () => {
    expect(directive("frame-ancestors")).toEqual(["'none'"]);
    expect(directive("object-src")).toEqual(["'none'"]);
    expect(directive("base-uri")).toEqual(["'self'"]);
    expect(directive("form-action")).toEqual(["'self'"]);
  });

  it("scripts solo propios y el SDK de Facebook (sin comodines)", () => {
    const s = directive("script-src");
    expect(s).toContain("'self'");
    expect(s).toContain("https://connect.facebook.net");
    expect(s).not.toContain("*");
    expect(s).not.toContain("https:");
    expect(s).not.toContain("data:");
  });

  it("el visor legal puede enmarcar example.com y nada más de terceros salvo Facebook", () => {
    const f = directive("frame-src");
    expect(f).toContain("https://example.com");
    expect(f).not.toContain("*");
    expect(f).not.toContain("https:");
  });

  it("la CSP se manda en todas las rutas junto con las demás cabeceras de seguridad", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*")!;
    const keys = all.headers.map((h) => h.key);
    expect(keys).toEqual(
      expect.arrayContaining(["Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options"]),
    );
    expect(all.headers.find((h) => h.key === "Content-Security-Policy")!.value).toBe(CSP);
  });

  it("el logo y el icono (pueden ser SVG subidos por el negocio) se sirven SIN permiso de ejecutar nada", async () => {
    const rules = await nextConfig.headers!();
    // Las reglas de esta lista pisan las cabeceras de la ruta y las posteriores pisan a las anteriores: la de marca va DESPUÉS.
    const general = rules.findIndex((r) => r.source === "/:path*");
    const branding = rules.findIndex((r) => r.source === "/api/branding/:path*");
    expect(branding).toBeGreaterThan(general);
    expect(rules[branding]!.headers.find((h) => h.key === "Content-Security-Policy")!.value).toBe(ASSET_CSP);
    expect(ASSET_CSP).toContain("default-src 'none'");
    expect(ASSET_CSP).not.toContain("script-src");
  });
});
