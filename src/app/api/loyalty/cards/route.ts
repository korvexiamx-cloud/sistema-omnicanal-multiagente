import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { issueCard, listCards } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

export const GET = withPage("loyalty", async (session, req: Request) => {
  const url = new URL(req.url);
  const cards = await listCards(session.organizationId, {
    programId: url.searchParams.get("programId") || undefined,
    q: url.searchParams.get("q") || undefined,
  });
  return Response.json({ cards });
});

const issueSchema = z.object({ programId: z.string().min(1), contactId: z.string().min(1) });

export const POST = withCapability("contacts_edit", async (session, req: Request) => {
  const body = await parseBody(req, issueSchema);
  if (!body.ok) return body.response;
  const card = await issueCard(session.organizationId, body.data);
  if (card === "program_not_found") return apiError(404, "not_found", "No existe ese programa");
  if (card === "contact_not_found") return apiError(404, "not_found", "No existe ese contacto");
  return Response.json({ card }, { status: 201 });
});
