import { z } from "zod";
import { parseBody, withCapability, withPage } from "@/lib/api";
import { ENTRY_STATUSES } from "@/lib/report-forms";
import { createEntry, listEntries } from "@/server/reports/forms";
import { formErrorResponse, userDisplayName } from "@/server/reports/http";

export const dynamic = "force-dynamic";

export const GET = withPage("informes", async (session, req: Request) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const entries = await listEntries(session.organizationId, {
    contactId: url.searchParams.get("contactId") || undefined,
    templateId: url.searchParams.get("templateId") || undefined,
    status: status && (ENTRY_STATUSES as readonly string[]).includes(status) ? (status as (typeof ENTRY_STATUSES)[number]) : undefined,
    q: url.searchParams.get("q")?.trim() || undefined,
  });
  return Response.json({ entries });
});

const postSchema = z.object({
  templateId: z.string().min(1),
  title: z.string().trim().max(160).nullable().optional(),
  contactId: z.string().min(1).nullable().optional(),
  values: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(ENTRY_STATUSES).default("borrador"),
});

export const POST = withCapability("reports_fill", async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  try {
    const entry = await createEntry(
      session.organizationId,
      { userId: session.userId, name: await userDisplayName(session.userId) },
      { ...body.data, values: body.data.values ?? {}, status: body.data.status ?? "borrador" }
    );
    return Response.json({ entry }, { status: 201 });
  } catch (err) {
    const r = formErrorResponse(err);
    if (r) return r;
    throw err;
  }
});
