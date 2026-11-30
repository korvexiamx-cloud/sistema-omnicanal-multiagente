import { describe, expect, it } from "vitest";
import { OPERATOR_DEFAULTS, resolveOperator, toPublicOperator } from "@/lib/operator";

describe("operador de la instancia", () => {
  it("sin variables, los valores son los de siempre (nada cambia en una instancia existente)", () => {
    expect(resolveOperator({})).toEqual(OPERATOR_DEFAULTS);
    expect(OPERATOR_DEFAULTS.name).toBe("Sistema Omnicanal");
    expect(OPERATOR_DEFAULTS.shortName).toBe("Sistema Omnicanal");
    expect(OPERATOR_DEFAULTS.supportLabel).toBe("SOPORTE");
    expect(OPERATOR_DEFAULTS.platformName).toBe("Sistema Omnicanal");
  });

  it("con solo OPERATOR_NAME, el producto, el soporte y la forma corta salen de ese nombre (sin heredar el nombre por defecto)", () => {
    const o = resolveOperator({ OPERATOR_NAME: "Acme Software" });
    expect(o.name).toBe("Acme Software");
    expect(o.shortName).toBe("Acme Software");
    expect(o.platformName).toBe("Acme Software CRM");
    expect(o.supportLabel).toBe("SOPORTE ACME SOFTWARE");
  });

  it("cada campo se puede fijar aparte", () => {
    const o = resolveOperator({
      OPERATOR_NAME: "Acme Software",
      OPERATOR_SHORT_NAME: "Acme",
      OPERATOR_PLATFORM_NAME: "Acme Hub",
      OPERATOR_SUPPORT_LABEL: "AYUDA ACME",
      OPERATOR_EMAIL: "hola@acme.test",
      OPERATOR_PHONE: "+52 55 0000 0000",
    });
    expect(o).toMatchObject({
      name: "Acme Software",
      shortName: "Acme",
      platformName: "Acme Hub",
      supportLabel: "AYUDA ACME",
      email: "hola@acme.test",
      phone: "+52 55 0000 0000",
    });
  });

  it("las URLs: sin «/» final; lo que no es http(s) se ignora y queda el valor por defecto", () => {
    expect(resolveOperator({ OPERATOR_SITE_URL: "https://acme.test/" }).siteUrl).toBe("https://acme.test");
    expect(resolveOperator({ OPERATOR_SITE_URL: "javascript:alert(1)" }).siteUrl).toBe(OPERATOR_DEFAULTS.siteUrl);
    expect(resolveOperator({ OPERATOR_SITE_URL: "no es una url" }).siteUrl).toBe(OPERATOR_DEFAULTS.siteUrl);
    expect(resolveOperator({ OPERATOR_PANEL_URL: "https://panel.acme.test//" }).panelUrl).toBe("https://panel.acme.test");
  });

  it("ADMIN_PANEL_URL (la de siempre) sigue valiendo; OPERATOR_PANEL_URL manda si están las dos", () => {
    expect(resolveOperator({ ADMIN_PANEL_URL: "https://panel.viejo.test" }).panelUrl).toBe("https://panel.viejo.test");
    expect(
      resolveOperator({ ADMIN_PANEL_URL: "https://panel.viejo.test", OPERATOR_PANEL_URL: "https://panel.nuevo.test" }).panelUrl
    ).toBe("https://panel.nuevo.test");
  });

  it("valores vacíos o en blanco se tratan como no puestos", () => {
    expect(resolveOperator({ OPERATOR_NAME: "   ", OPERATOR_EMAIL: "" })).toEqual(OPERATOR_DEFAULTS);
  });

  it("al navegador solo viajan nombre, soporte y web (no el correo ni el teléfono)", () => {
    const pub = toPublicOperator(resolveOperator({}));
    expect(Object.keys(pub).sort()).toEqual(["name", "platformName", "shortName", "siteUrl", "supportLabel"]);
  });
});

describe("traducción de los textos que nombran al operador", () => {
  it("la frase en inglés sale igual con el operador de siempre y con otro", async () => {
    const { buildTranslator } = await import("@/lib/i18n-dom");
    const { DICT_EN } = await import("@/lib/i18n-dict-en");
    const tr = buildTranslator(DICT_EN);
    expect(tr("; ya los usas. Pide a Sistema Omnicanal más.")).toBe("; you already use them. Ask Sistema Omnicanal for more.");
    expect(tr("; ya los usas. Pide a Acme más.")).toBe("; you already use them. Ask Acme for more.");
    expect(tr("La conexión de Instagram la activa Acme por ti: escríbenos y dejamos tu cuenta lista.")).toBe(
      "Acme sets up the Instagram connection for you: write to us and we'll get your account ready."
    );
  });
});
