import { describe, expect, it } from "vitest";
import { BLOCK_REASONS, blockBodySchema, blockReasonLabel } from "@/lib/contact-block";
import { accessFromDefinition, builtinRole } from "@/lib/permissions";

describe("bloqueo de contactos — validación", () => {
  it("el motivo es obligatorio y viene de la lista", () => {
    expect(blockBodySchema.safeParse({}).success).toBe(false);
    expect(blockBodySchema.safeParse({ reason: "inventado" }).success).toBe(false);
    for (const r of BLOCK_REASONS.filter((x) => x.id !== "otro")) {
      expect(blockBodySchema.safeParse({ reason: r.id }).success).toBe(true);
    }
  });
  it("con «Otro» la nota es obligatoria", () => {
    expect(blockBodySchema.safeParse({ reason: "otro" }).success).toBe(false);
    expect(blockBodySchema.safeParse({ reason: "otro", note: "   " }).success).toBe(false);
    expect(blockBodySchema.safeParse({ reason: "otro", note: "Pidió que no le escribamos" }).success).toBe(true);
  });
  it("las etiquetas de la lista", () => {
    expect(BLOCK_REASONS.map((r) => r.label)).toEqual([
      "Spam",
      "Acoso o groserías",
      "Cliente no deseado",
      "Número equivocado",
      "Competencia o pruebas",
      "Otro",
    ]);
    expect(blockReasonLabel("spam")).toBe("Spam");
  });
});

describe("bloqueo de contactos — permisos por defecto", () => {
  const can = (key: string, role: string) => {
    const def = builtinRole(key)!;
    return accessFromDefinition(role, { name: def.name, capabilities: def.capabilities, pages: def.pages }).capabilities.has("contacts_block");
  };
  it("propietario y administrador siempre; Manager por defecto", () => {
    expect(accessFromDefinition("owner", null).capabilities.has("contacts_block")).toBe(true);
    expect(accessFromDefinition("admin", null).capabilities.has("contacts_block")).toBe(true);
    expect(can("manager", "member")).toBe(true);
  });
  it("los demás roles base no la tienen", () => {
    for (const k of ["support", "sales", "user", "member"]) expect(can(k, "member")).toBe(false);
  });
});
