import { describe, expect, it } from "vitest";
import { explainProfileError, isFallbackContactName, metaSubcode, pickDisplayName } from "@/lib/profile-lookup";

describe("nombre de respaldo", () => {
  it("reconoce «Contacto de …» y nada más", () => {
    expect(isFallbackContactName("Contacto de Messenger")).toBe(true);
    expect(isFallbackContactName("Contacto de Instagram")).toBe(true);
    expect(isFallbackContactName("Contacto de WhatsApp")).toBe(true);
    expect(isFallbackContactName("  Contacto de Messenger  ")).toBe(true);
    expect(isFallbackContactName("Mario Mendoza")).toBe(false);
    expect(isFallbackContactName("Contacto de la familia Pérez, cliente")).toBe(false);
    expect(isFallbackContactName("")).toBe(false);
    expect(isFallbackContactName(null)).toBe(false);
  });
});

describe("nombre a mostrar", () => {
  it("nombre y apellido, o nombre completo, o @usuario; nunca un id", () => {
    expect(pickDisplayName({ first_name: "Ana", last_name: "López" })).toBe("Ana López");
    expect(pickDisplayName({ first_name: "Ana" })).toBe("Ana");
    expect(pickDisplayName({ name: "Ana López" })).toBe("Ana López");
    expect(pickDisplayName({ username: "ana.lopez" })).toBe("@ana.lopez");
    expect(pickDisplayName({ username: "@ana.lopez" })).toBe("@ana.lopez");
    expect(pickDisplayName({ first_name: " ", last_name: "", name: " ", username: "" })).toBeNull();
    expect(pickDisplayName({})).toBeNull();
  });
});

describe("motivo del error de Meta", () => {
  it("token vencido: pide reconectar el canal", () => {
    expect(explainProfileError("messenger", { code: 190 })).toMatch(/reconecta el canal/);
    expect(explainProfileError("instagram", { status: 401 })).toMatch(/reconecta el canal/);
  });

  it("sin perfil disponible (2018218): la cuenta se creó con teléfono o no es pública", () => {
    expect(explainProfileError("messenger", { code: 100, subcode: 2018218 })).toMatch(/teléfono|no es público/);
  });

  it("permisos: dice qué le falta a la app, distinto en Messenger y en Instagram", () => {
    const m = explainProfileError("messenger", { code: 100 });
    expect(m).toMatch(/Business Asset User Profile Access/);
    const i = explainProfileError("instagram", { code: 10 });
    expect(i).toMatch(/instagram_manage_messages/);
    expect(explainProfileError("messenger", { status: 403 })).toMatch(/Business Asset User Profile Access/);
  });

  it("sin conexión o error raro: mensaje claro, sin inventar un permiso", () => {
    expect(explainProfileError("messenger", { status: 0 })).toMatch(/No se pudo contactar a Meta/);
    const raro = explainProfileError("messenger", { status: 500, message: "boom" });
    expect(raro).toContain("500");
    expect(raro).toContain("boom");
    expect(raro).not.toMatch(/Business Asset/);
  });

  it("saca el subcódigo del cuerpo del error de Graph", () => {
    expect(metaSubcode({ error: { error_subcode: 2018218 } })).toBe(2018218);
    expect(metaSubcode({ error: {} })).toBeNull();
    expect(metaSubcode(null)).toBeNull();
    expect(metaSubcode("texto")).toBeNull();
  });
});
