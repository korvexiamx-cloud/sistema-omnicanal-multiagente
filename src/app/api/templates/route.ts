import { desc } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getBusinessVerificationStatus } from "@/server/whatsapp/connect";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import {
  createTemplate,
  serializeTemplate,
  TemplateError,
  templateErrorStatus,
} from "@/server/whatsapp/templates";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const db = getDb();
  const [templates, creds] = await Promise.all([
    db
      .select()
      .from(schema.template)
      .where(scoped(schema.template.organizationId, session.organizationId))
      .orderBy(desc(schema.template.createdAt)),
    getCredentialsByOrg(session.organizationId),
  ]);
  const businessVerificationStatus =
    creds && creds.status === "connected"
      ? await getBusinessVerificationStatus(creds.wabaId, creds.token)
      : "unknown";
  return Response.json({
    templates: templates.map(serializeTemplate),
    businessVerificationStatus,
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  language: z.string().trim().min(2).max(10),
  category: z.enum(["UTILITY", "MARKETING"]),
  body: z.string().trim().min(1).max(1024),
  /** Valor de ejemplo por variable, en orden: Meta los exige al aprobar. */
  examples: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
});

export const POST = withCapability("company_config", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  try {
    const template = await createTemplate(session.organizationId, body.data);
    return Response.json(
      { template: serializeTemplate(template) },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof TemplateError) {
      return apiError(templateErrorStatus(err), err.code, err.message);
    }
    throw err;
  }
});
