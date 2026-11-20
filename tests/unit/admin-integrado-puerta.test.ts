import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * La puerta del panel integrado: con la capa de plataforma apagada `/admin/*` no existe (404), y solo el súper-admin de
 * la sesión del CRM entra — páginas y acciones de servidor por igual. Sin segundo login ni llave de servicio.
 */

const session = vi.hoisted(() => ({ superAdmin: false }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  isCurrentUserSuperAdmin: async () => session.superAdmin,
  requireSuperAdmin: async () => {
    const { UnauthorizedError } = await import("@/lib/auth/session");
    if (!session.superAdmin) throw new UnauthorizedError("No autorizado");
    return { userId: "usr_1", email: "operador@example.com" };
  },
}));

beforeEach(() => {
  session.superAdmin = false;
});
afterEach(() => {
  delete process.env.PLATFORM_ADMIN_API;
  delete process.env.PLATFORM_MODE;
});

describe("puerta del panel de administración", () => {
  it("con la capa de plataforma apagada la página no existe, aunque seas súper-admin", async () => {
    const { requirePanelPage } = await import("@/server/admin/guard");
    session.superAdmin = true;
    process.env.PLATFORM_MODE = "off";
    await expect(requirePanelPage()).rejects.toThrow("NEXT_NOT_FOUND");
    process.env.PLATFORM_MODE = "off";
    process.env.PLATFORM_ADMIN_API = "off";
    await expect(requirePanelPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("PLATFORM_MODE=off + PLATFORM_ADMIN_API=on deja administrar la instancia al súper-admin", async () => {
    const { requirePanelPage } = await import("@/server/admin/guard");
    session.superAdmin = true;
    process.env.PLATFORM_MODE = "off";
    process.env.PLATFORM_ADMIN_API = "on";
    await expect(requirePanelPage()).resolves.toBeUndefined();
  });

  it("quien no es súper-admin sale a la Bandeja y no puede ejecutar acciones", async () => {
    const { requirePanelPage, requirePanelAction } = await import("@/server/admin/guard");
    await expect(requirePanelPage()).rejects.toThrow("NEXT_REDIRECT:/comunicacion/bandeja");
    await expect(requirePanelAction()).rejects.toThrow("No autorizado");
  });

  it("una acción de servidor de un no autorizado devuelve el error y no toca nada", async () => {
    const actions = await import("@/app/(app)/admin/actions");
    const form = new FormData();
    form.set("id", "org_1");
    form.set("suspend", "1");
    expect(await actions.setClientSuspendedAction(null, form)).toEqual({ error: "No autorizado" });
    expect(await actions.saveStripeKeyAction(null, form)).toEqual({ error: "No autorizado" });
    expect(await actions.deleteClientAction(null, form)).toEqual({ error: "No autorizado" });
    expect(await actions.approveSignupAction(null, form)).toEqual({ error: "No autorizado" });
  });

  it("con la capa apagada las acciones también se niegan al súper-admin", async () => {
    const actions = await import("@/app/(app)/admin/actions");
    session.superAdmin = true;
    process.env.PLATFORM_ADMIN_API = "off";
    expect(await actions.setClientSuspendedAction(null, new FormData())).toEqual({ error: "No autorizado" });
  });

  it("valida los datos antes de tocar la base (súper-admin, formularios incompletos o inválidos)", async () => {
    const actions = await import("@/app/(app)/admin/actions");
    session.superAdmin = true;
    const f = (o: Record<string, string>) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(o)) fd.set(k, v);
      return fd;
    };
    expect(await actions.createClientAction(null, f({ businessName: "N", ownerName: "D", ownerEmail: "no-es-correo", ownerPassword: "12345678" }))).toMatchObject({ error: expect.stringContaining("correo") });
    expect(await actions.createClientAction(null, f({ businessName: "N", ownerName: "D", ownerEmail: "a@b.co", ownerPassword: "corta" }))).toMatchObject({ error: expect.stringContaining("contraseña") });
    expect(await actions.saveStripeKeyAction(null, f({ key: "pk_test_nope" }))).toMatchObject({ error: expect.stringContaining("llave secreta") });
    expect(await actions.saveWebhookSecretAction(null, f({ secret: "x" }))).toMatchObject({ error: expect.stringContaining("whsec_") });
    expect(await actions.setAiMultiplierAction(null, f({ id: "o", multiplier: "0.5" }))).toMatchObject({ error: expect.stringContaining("menor a 1") });
    expect(await actions.setAiMultiplierAction(null, f({ id: "o", multiplier: "99" }))).toMatchObject({ error: expect.stringContaining("50") });
    expect(await actions.setMaxAgentsAction(null, f({ id: "o", maxAgents: "0" }))).toMatchObject({ error: expect.stringContaining("al menos 1") });
    expect(await actions.setMaxLocationsAction(null, f({ id: "o", maxLocations: "-3" }))).toMatchObject({ error: expect.stringContaining("al menos 1") });
    expect(await actions.markClientPaidAction(null, f({ id: "o", nextPaymentDueAt: "ayer" }))).toEqual({ error: "Fecha inválida" });
    expect(await actions.saveTrialDaysAction(null, f({ days: "400" }))).toMatchObject({ error: expect.stringContaining("1 a 90") });
    expect(await actions.savePlanAction(null, f({ name: "", price: "10" }))).toMatchObject({ error: "Ponle nombre al plan" });
    expect(await actions.savePlanAction(null, f({ name: "P", price: "10", billingCycle: "dias" }))).toMatchObject({ error: expect.stringContaining("cuántos días") });
    expect(await actions.deleteClientAction(null, f({ id: "o" }))).toMatchObject({ error: expect.stringContaining("nombre del negocio") });
  });
});

describe("cada página del panel se protege sola", () => {
  // El layout no se vuelve a ejecutar al navegar y una petición RSC puede pedir solo la página: la guarda va en CADA page.tsx.
  const pages = ["accounting", "ai-usage", "clients", "clients/[id]", "payment-format", "signups", "support"];
  it.each(pages)("%s llama a requirePanelPage antes de leer datos", (p) => {
    const src = readFileSync(`src/app/(app)/admin/(panel)/${p}/page.tsx`, "utf8");
    const call = src.indexOf("await requirePanelPage()");
    expect(call).toBeGreaterThan(-1);
    expect(src.slice(0, call)).toMatch(/export default async function/);
  });
});
