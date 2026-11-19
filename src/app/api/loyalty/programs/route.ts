import { z } from "zod";
import { parseBody, withCapability, withPage } from "@/lib/api";
import { DEFAULT_DESIGN, designSchema, normalizeDesign } from "@/lib/loyalty";
import { createProgram, listPrograms } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

export const GET = withPage("loyalty", async (session) => {
  return Response.json({ programs: await listPrograms(session.organizationId) });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  design: designSchema.optional(),
});

export const POST = withCapability("company_config", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const program = await createProgram(session.organizationId, {
    name: body.data.name,
    design: normalizeDesign(body.data.design ?? DEFAULT_DESIGN),
  });
  return Response.json({ program }, { status: 201 });
});
