import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { TAG_COLORS } from "@/lib/tags";
import { createTag, listTags } from "@/server/tags/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  return Response.json({ tags: await listTags(session.organizationId) });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.enum(TAG_COLORS).default("blue"),
});

export const POST = withCapability("contacts_edit", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const tag = await createTag(session.organizationId, {
    name: body.data.name,
    color: body.data.color ?? "blue",
  });
  if (tag === "duplicate") {
    return apiError(409, "duplicate", "Ya existe una etiqueta con ese nombre");
  }
  return Response.json({ tag }, { status: 201 });
});
