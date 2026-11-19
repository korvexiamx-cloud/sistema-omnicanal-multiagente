import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isLockedAllowedPath } from "@/lib/locked-paths";

const ROOT = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("cuenta bloqueada: solo Mi plan y Soporte", () => {
  it("permite /account y /soporte (y sus subrutas), nada más", () => {
    expect(isLockedAllowedPath("/account")).toBe(true);
    expect(isLockedAllowedPath("/account/facturas")).toBe(true);
    expect(isLockedAllowedPath("/soporte")).toBe(true);
    expect(isLockedAllowedPath("/soporte/x")).toBe(true);
    expect(isLockedAllowedPath("/soportes")).toBe(false);
    expect(isLockedAllowedPath("/accounting")).toBe(false);
    expect(isLockedAllowedPath("/comunicacion")).toBe(false);
    expect(isLockedAllowedPath("/")).toBe(false);
  });

  it("las rutas del chat de soporte aceptan cuentas bloqueadas (si no, no se puede escribir)", () => {
    for (const f of [
      "src/app/api/support/route.ts",
      "src/app/api/support/read/route.ts",
      "src/app/api/support/files/[messageId]/[fileId]/route.ts",
    ]) {
      expect(read(f), f).toMatch(/allowLocked:\s*true/);
    }
  });

  it("el menú muestra «Soporte» y no se bloquea", () => {
    expect(read("src/components/nav-config.ts")).toMatch(/href: "\/soporte", label: "Soporte", icon: LifeBuoy[^}]*lockable: false/);
  });

  it("el consumo de IA se puede ver en «Mi plan» con la cuenta bloqueada", () => {
    expect(read("src/app/api/settings/ai/usage/route.ts")).toMatch(/allowLocked:\s*true/);
  });

  it("el aviso de respuestas de Soporte funciona con la cuenta bloqueada", () => {
    expect(read("src/app/api/support/unread/route.ts")).toMatch(/allowLocked:\s*true/);
    const nav = read("src/components/app-nav.tsx");
    expect(nav).toContain("/api/support/unread");
    expect(nav).toMatch(/useTabAlerts\([^)]*supportUnread/);
  });
});
