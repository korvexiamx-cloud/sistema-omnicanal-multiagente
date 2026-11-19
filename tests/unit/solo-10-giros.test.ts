import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_TYPES, FEATURED_BUSINESS_TYPES, isBusinessTypeId, isSelectableBusinessType } from "@/lib/business-types";

/**
 * Solo los 10 giros principales se ofrecen y se asignan. Los demás siguen definidos únicamente para los negocios que ya
 * tienen uno guardado (borrarlos les quitaría sus Utilidades): se leen y se conservan, pero no se asignan a nadie nuevo.
 */

const currentGiro = vi.fn(async (_id: string): Promise<string | null> => null);
const setBusinessType = vi.fn(async (_id: string, _t: string | null) => {});
const seed = vi.fn(async (_id: string, _t: string | null) => false);
const createOrg = vi.fn(async (_i: unknown) => ({ ok: true as const, organizationId: "org_nuevo" }));

vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  parseBody: async (req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: Response.json({ error: "invalid" }, { status: 400 }) };
  },
  withSuperAdmin: (handler: (...a: unknown[]) => Promise<Response>) => (...args: unknown[]) => handler({ userId: "admin_1" }, ...args),
}));
vi.mock("@/server/business-type", () => ({
  enabledVerticals: () => null,
  getBusinessType: (id: string) => currentGiro(id),
  setBusinessType: (id: string, t: string | null) => setBusinessType(id, t),
  seedPrimaryAgentFromGiro: (id: string, t: string | null) => seed(id, t),
}));
vi.mock("@/server/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/server/admin/clients", () => ({
  createClientOrganization: (i: unknown) => createOrg(i),
  listClientOrganizations: async () => [],
}));

beforeEach(() => {
  currentGiro.mockReset().mockResolvedValue(null);
  setBusinessType.mockClear();
  seed.mockClear();
  createOrg.mockClear();
});

const otros = BUSINESS_TYPES.filter((b) => !isSelectableBusinessType(b.id)).map((b) => b.id);

describe("isSelectableBusinessType", () => {
  it("solo los 10 principales se pueden asignar", () => {
    for (const f of FEATURED_BUSINESS_TYPES) expect(isSelectableBusinessType(f.id), f.id).toBe(true);
    expect(FEATURED_BUSINESS_TYPES).toHaveLength(10);
  });
  it("los demás giros, los desconocidos y lo que no es texto, no", () => {
    expect(otros.length).toBeGreaterThan(25);
    for (const id of ["fitness", "restaurante", "veterinaria", "hotel", "nada", "", null, undefined, 5]) expect(isSelectableBusinessType(id), String(id)).toBe(false);
  });
  it("los demás giros siguen existiendo (los negocios que ya los tienen no pierden sus Utilidades)", () => {
    for (const id of otros) expect(isBusinessTypeId(id), id).toBe(true);
  });
});

describe("GET /api/admin/business-types", () => {
  it("ofrece solo los 10 principales, en orden y con su nombre general; los demás van aparte como `legacy`", async () => {
    const { GET } = await import("@/app/api/admin/business-types/route");
    const res = await (GET as unknown as () => Promise<Response>)();
    const body = (await res.json()) as {
      types: { id: string; featured: boolean; featuredLabel: string }[];
      legacy: { id: string; label: string }[];
    };
    expect(body.types.map((t) => t.id)).toEqual(FEATURED_BUSINESS_TYPES.map((f) => f.id));
    expect(body.types.every((t) => t.featured)).toBe(true);
    expect(body.types.map((t) => t.featuredLabel)).toEqual(FEATURED_BUSINESS_TYPES.map((f) => f.label));
    expect(body.legacy.map((l) => l.id).sort()).toEqual([...otros].sort());
    expect(body.legacy.every((l) => l.label.length > 0)).toBe(true);
    // Nada se ofrece dos veces.
    const todos = [...body.types, ...body.legacy].map((x) => x.id);
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos).toHaveLength(BUSINESS_TYPES.length);
  });
});

describe("PATCH /api/admin/clients/[id]/business-type", () => {
  const patch = async (businessType: string | null) => {
    const { PATCH } = await import("@/app/api/admin/clients/[id]/business-type/route");
    const req = new Request("http://x/api", { method: "PATCH", body: JSON.stringify({ businessType }) });
    return (PATCH as unknown as (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>)(req, { params: Promise.resolve({ id: "org_1" }) });
  };

  it("asigna uno de los 10 principales", async () => {
    const res = await patch("dentista");
    expect(res.status).toBe(200);
    expect(setBusinessType).toHaveBeenCalledWith("org_1", "dentista");
  });

  it("no asigna un giro anterior a un negocio que no lo tiene", async () => {
    const res = await patch("restaurante");
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("business_type_unavailable");
    expect(setBusinessType).not.toHaveBeenCalled();
  });

  it("un negocio con giro anterior lo puede conservar al guardar", async () => {
    currentGiro.mockResolvedValue("restaurante");
    const res = await patch("restaurante");
    expect(res.status).toBe(200);
    expect(setBusinessType).toHaveBeenCalledWith("org_1", "restaurante");
  });

  it("…pero no cambiar a otro giro anterior", async () => {
    currentGiro.mockResolvedValue("restaurante");
    expect((await patch("hotel")).status).toBe(422);
    expect(setBusinessType).not.toHaveBeenCalled();
  });

  it("puede pasar de un giro anterior a uno de los 10, o quitarlo (genérico)", async () => {
    currentGiro.mockResolvedValue("restaurante");
    expect((await patch("comercio")).status).toBe(200);
    expect((await patch(null)).status).toBe(200);
    expect(setBusinessType).toHaveBeenCalledTimes(2);
  });

  it("un giro que no existe sigue siendo un error distinto", async () => {
    const res = await patch("inventado");
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_business_type");
  });
});

describe("POST /api/admin/clients (alta)", () => {
  const post = async (businessType?: string) => {
    const { POST } = await import("@/app/api/admin/clients/route");
    const body = { businessName: "Negocio", ownerName: "Dueña", ownerEmail: "d@ejemplo.mx", ownerPassword: "contraseña-larga", ...(businessType ? { businessType } : {}) };
    return (POST as unknown as (r: Request) => Promise<Response>)(new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }));
  };

  it("un cliente nuevo nace con uno de los 10 principales", async () => {
    const res = await post("automotriz");
    expect(res.status).toBe(201);
    expect(setBusinessType).toHaveBeenCalledWith("org_nuevo", "automotriz");
    expect(seed).toHaveBeenCalledWith("org_nuevo", "automotriz");
  });

  it("sin giro nace genérico", async () => {
    expect((await post()).status).toBe(201);
    expect(setBusinessType).not.toHaveBeenCalled();
  });

  it("con un giro anterior no se crea el cliente", async () => {
    const res = await post("fitness");
    expect(res.status).toBe(422);
    expect(createOrg).not.toHaveBeenCalled();
  });
});
