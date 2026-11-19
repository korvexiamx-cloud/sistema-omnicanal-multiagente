import { describe, expect, it } from "vitest";
import {
  assessSignupRisk,
  isReviewable,
  normalizeWebsite,
  signupRequestSchema,
  validateNewPassword,
} from "@/lib/signup-request";

const base = {
  businessName: "Clínica Sonrisa",
  ownerName: "Ana Pérez",
  email: "ana@sonrisa.mx",
  phone: "+52 686 123 4567",
  businessKind: "clínica dental",
  website: "https://sonrisa.mx",
  description: "Atendemos pacientes por WhatsApp y agendamos citas de limpieza y ortodoncia.",
  acceptTerms: true as const,
};

describe("solicitud de cuenta: esquema", () => {
  it("acepta una solicitud completa y normaliza el correo", () => {
    const r = signupRequestSchema.safeParse({ ...base, email: "  ANA@Sonrisa.MX " });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe("ana@sonrisa.mx");
  });

  it("exige aceptar los términos", () => {
    expect(signupRequestSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
  });

  it("rechaza teléfono inválido y descripción muy corta", () => {
    expect(signupRequestSchema.safeParse({ ...base, phone: "abc" }).success).toBe(false);
    expect(signupRequestSchema.safeParse({ ...base, description: "corta" }).success).toBe(false);
  });

  it("el campo trampa es opcional y vacío por omisión", () => {
    const r = signupRequestSchema.parse(base);
    expect(r.company_website).toBe("");
  });
});

describe("solicitud de cuenta: alertas de riesgo", () => {
  it("una solicitud normal no genera alertas", () => {
    const r = assessSignupRisk({ ...base, emailVerified: true });
    expect(r.flags).toEqual([]);
    expect(r.level).toBe("low");
  });

  it("detecta temas que Meta prohíbe (nivel alto)", () => {
    const r = assessSignupRisk({ ...base, description: "Organizamos rifas y sorteos semanales por WhatsApp." });
    expect(r.flags).toContain("prohibited_topic");
    expect(r.level).toBe("high");
  });

  it("detecta correos desechables (nivel alto)", () => {
    const r = assessSignupRisk({ ...base, email: "x@mailinator.com" });
    expect(r.flags).toContain("disposable_email");
    expect(r.level).toBe("high");
  });

  it("sin página ni red social solo es una alerta informativa", () => {
    const r = assessSignupRisk({ ...base, website: "" });
    expect(r.flags).toEqual(["no_website"]);
    expect(r.level).toBe("low");
  });

  it("acortadores y enlaces inválidos suben a nivel medio", () => {
    expect(assessSignupRisk({ ...base, website: "bit.ly/abc" }).flags).toContain("url_shortener");
    expect(assessSignupRisk({ ...base, website: "bit.ly/abc" }).level).toBe("medium");
    expect(assessSignupRisk({ ...base, website: "no es una url" }).flags).toContain("invalid_url");
  });

  it("correo sin verificar y duplicado suman alertas medias", () => {
    const r = assessSignupRisk({ ...base, emailVerified: false, duplicateEmail: true });
    expect(r.flags).toEqual(expect.arrayContaining(["email_unverified", "duplicate_email"]));
    expect(r.level).toBe("medium");
  });

  it("no se confunde con palabras parecidas", () => {
    const r = assessSignupRisk({ ...base, description: "Vendemos artículos de papelería y regalos para cumpleaños infantiles." });
    expect(r.flags).not.toContain("prohibited_topic");
  });
});

describe("solicitud de cuenta: enlace y contraseña", () => {
  it("normaliza direcciones web", () => {
    expect(normalizeWebsite("sonrisa.mx")).toBe("https://sonrisa.mx/");
    expect(normalizeWebsite("http://sonrisa.mx/a")).toBe("http://sonrisa.mx/a");
    expect(normalizeWebsite("javascript:alert(1)")).toBeNull();
    expect(normalizeWebsite("localhost")).toBeNull();
    expect(normalizeWebsite("")).toBeNull();
  });

  it("valida la contraseña nueva", () => {
    expect(validateNewPassword("corta1")).not.toBeNull();
    expect(validateNewPassword("sololetrasaqui")).not.toBeNull();
    expect(validateNewPassword("12345678901")).not.toBeNull();
    expect(validateNewPassword("Segura2026x")).toBeNull();
    expect(validateNewPassword("ana.perez2026", "ana.perez@sonrisa.mx")).not.toBeNull();
  });

  it("solo una solicitud pendiente se puede revisar", () => {
    expect(isReviewable("pending")).toBe(true);
    for (const s of ["pending_verification", "approved", "rejected", "activated"]) expect(isReviewable(s)).toBe(false);
  });
});
