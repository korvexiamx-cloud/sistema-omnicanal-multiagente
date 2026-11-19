import { beforeEach, describe, expect, it, vi } from "vitest";

/** «Ayúdame»: el negocio contesta lo que el agente no sabía, y el agente se lo lleva al cliente. */

const session = { organizationId: "org_1", userId: "u_1", role: "owner" as string };
const canSee = vi.fn(async () => true);
const open = { id: "ac_1", organizationId: "org_1", question: "¿Hacen envíos a Tecate?", context: "Quiere 3 piezas", createdAt: new Date("2026-11-03T10:00:00Z") };
const getOpenConsultation = vi.fn(async (_c: string): Promise<typeof open | null> => open);
const markAnswered = vi.fn(async (_o: string, _id: string, _u: string, _a: string): Promise<object | null> => ({ id: "ac_1" }));
const closeConsultation = vi.fn(async (_o: string, _id: string) => true);
const scheduleOwnerAnswerTurn = vi.fn();

vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  parseBody: async (req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: Response.json({ error: "invalid" }, { status: 400 }) };
  },
  withAuth: (handler: (s: unknown, ...a: unknown[]) => Promise<Response>) => (...a: unknown[]) => handler(session, ...a),
}));
vi.mock("@/server/inbox/access", () => ({ getViewer: async () => ({}) }));
vi.mock("@/server/inbox/queries", () => ({ getConversation: async () => ((await canSee()) ? { id: "cv_1" } : null) }));
vi.mock("@/server/consultations/service", () => ({
  getOpenConsultation: (c: string) => getOpenConsultation(c),
  markAnswered: (o: string, id: string, u: string, a: string) => markAnswered(o, id, u, a),
  closeConsultation: (o: string, id: string) => closeConsultation(o, id),
}));
vi.mock("@/server/ai/pipeline", () => ({ scheduleOwnerAnswerTurn: (c: string, a: unknown) => scheduleOwnerAnswerTurn(c, a) }));

import { DELETE, GET, POST } from "@/app/api/conversations/[id]/consultation/route";

const ctx = { params: Promise.resolve({ id: "cv_1" }) };
const post = (body: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx);

beforeEach(() => {
  vi.clearAllMocks();
  canSee.mockResolvedValue(true);
  getOpenConsultation.mockResolvedValue(open);
  markAnswered.mockResolvedValue({ id: "ac_1" });
});

describe("GET /api/conversations/[id]/consultation", () => {
  it("devuelve la consulta abierta sin datos internos de la organización", async () => {
    const res = await GET(new Request("http://x"), ctx);
    const { consultation } = (await res.json()) as { consultation: Record<string, unknown> };
    expect(consultation).toEqual({ id: "ac_1", question: open.question, context: open.context, createdAt: "2026-11-03T10:00:00.000Z" });
  });

  it("sin consulta abierta devuelve null", async () => {
    getOpenConsultation.mockResolvedValue(null);
    const { consultation } = (await (await GET(new Request("http://x"), ctx)).json()) as { consultation: unknown };
    expect(consultation).toBeNull();
  });

  it("una conversación que no puede ver da 404", async () => {
    canSee.mockResolvedValue(false);
    expect((await GET(new Request("http://x"), ctx)).status).toBe(404);
  });
});

describe("POST /api/conversations/[id]/consultation", () => {
  it("guarda la respuesta y agenda el turno que se la redacta al cliente", async () => {
    const res = await post({ answer: "  Sí, enviamos a Tecate  " });
    expect(res.status).toBe(200);
    expect(markAnswered).toHaveBeenCalledWith("org_1", "ac_1", "u_1", "Sí, enviamos a Tecate");
    expect(scheduleOwnerAnswerTurn).toHaveBeenCalledWith("cv_1", { question: open.question, answer: "Sí, enviamos a Tecate" });
  });

  it("una respuesta vacía se rechaza y no toca nada", async () => {
    expect((await post({ answer: "   " })).status).toBe(400);
    expect(markAnswered).not.toHaveBeenCalled();
    expect(scheduleOwnerAnswerTurn).not.toHaveBeenCalled();
  });

  it("si otra persona contestó primero (UPDATE condicional) da 409 y el cliente no recibe dos respuestas", async () => {
    markAnswered.mockResolvedValue(null);
    expect((await post({ answer: "Sí" })).status).toBe(409);
    expect(scheduleOwnerAnswerTurn).not.toHaveBeenCalled();
  });

  it("sin consulta abierta da 409", async () => {
    getOpenConsultation.mockResolvedValue(null);
    expect((await post({ answer: "Sí" })).status).toBe(409);
    expect(markAnswered).not.toHaveBeenCalled();
  });

  it("una consulta de otra organización no se contesta", async () => {
    getOpenConsultation.mockResolvedValue({ ...open, organizationId: "org_2" });
    expect((await post({ answer: "Sí" })).status).toBe(409);
    expect(markAnswered).not.toHaveBeenCalled();
  });

  it("una conversación que no puede ver da 404", async () => {
    canSee.mockResolvedValue(false);
    expect((await post({ answer: "Sí" })).status).toBe(404);
  });
});

describe("DELETE /api/conversations/[id]/consultation", () => {
  it("cierra sin responder y sin llamar al agente", async () => {
    const res = await DELETE(new Request("http://x", { method: "DELETE" }), ctx);
    expect(res.status).toBe(200);
    expect(closeConsultation).toHaveBeenCalledWith("org_1", "ac_1");
    expect(scheduleOwnerAnswerTurn).not.toHaveBeenCalled();
  });
});
