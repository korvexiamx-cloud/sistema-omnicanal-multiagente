import { eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { clientFileUrl, listSupportMessages, markReadByClient, postClientMessage } from "@/server/support/service";
import { parseSupportRequest } from "@/server/support/request";

export const dynamic = "force-dynamic";

/** El hilo de «Soporte» de este negocio (lo ve toda su gente). Abrirlo marca lo del operador como visto. */
export const GET = withAuth(async (session) => {
  await markReadByClient(session.organizationId);
  return Response.json({ messages: await listSupportMessages(session.organizationId, clientFileUrl) });
}, { allowLocked: true, platform: "support" });

/** Escribe al operador (JSON o multipart con archivos). El nombre sale de su cuenta, no del cuerpo de la petición. */
export const POST = withAuth(async (session, req: Request) => {
  const parsed = await parseSupportRequest(req);
  if (!parsed.ok) return parsed.response;
  const [u] = await getDb()
    .select({ name: schema.user.name })
    .from(schema.user)
    .where(eq(schema.user.id, session.userId))
    .limit(1);
  const message = await postClientMessage(session.organizationId, session.userId, u?.name ?? "", {
    text: parsed.text,
    sticker: parsed.sticker,
    files: parsed.files,
  });
  return Response.json({ message }, { status: 201 });
}, { allowLocked: true });
