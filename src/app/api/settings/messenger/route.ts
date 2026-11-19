import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import {
  deleteMessengerCredentials,
  getMessengerCredentialsByOrg,
  saveMessengerCredentials,
  tokenLast4,
} from "@/server/messenger/credentials";
import {
  channelDisabledResponse,
  isChannelEnabledForOrg,
} from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/** 017 — Estado de la conexión de Messenger (el token nunca sale entero). */
export const GET = withPage("settings-channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) return channelDisabledResponse();
  const creds = await getMessengerCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      source: creds.source,
      pageId: creds.pageId,
      pageName: creds.pageName,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
    },
  });
});

const putSchema = z.object({
  pageId: z.string().trim().min(1),
  token: z.string().trim().min(1),
});

/**
 * Guarda la conexión validando ANTES contra la plataforma, igual que el wizard
 * de WhatsApp: un token que no sirve no llega a la base. Solo el propietario
 * de la organización puede hacerlo.
 */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const data = body.data;

  const check = await verify(data);
  if (!check.ok) return apiError(check.status, check.code, check.message);

  await saveMessengerCredentials({
    organizationId: session.organizationId,
    pageId: data.pageId,
    pageName: check.pageName,
    token: data.token,
  });

  return Response.json({ ok: true, pageName: check.pageName });
});

/** Desconecta la página para poder conectar otra distinta. */
export const DELETE = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) return channelDisabledResponse();
  await deleteMessengerCredentials(session.organizationId);
  return Response.json({ ok: true });
});

type Check =
  | { ok: true; pageName: string | null }
  | { ok: false; status: number; code: string; message: string };

async function verify(data: z.infer<typeof putSchema>): Promise<Check> {
  // Meta: el token debe ser de ESA página. Un token de otra guardaría
  // credenciales que reciben webhooks de una y contestan por otra.
  try {
    const res = await graphRequest<{ id?: string; name?: string }>(
      `${data.pageId}?fields=id,name`,
      { token: data.token }
    );
    if (res.id && res.id !== data.pageId) {
      return {
        ok: false,
        status: 422,
        code: "id_mismatch",
        message: `El token pertenece a la página ${res.id}, no a ${data.pageId}`,
      };
    }
    return { ok: true, pageName: res.name?.trim() || null };
  } catch (err) {
    return translate(
      err,
      "El token de la página no es válido o no tiene permiso de mensajes (pages_messaging)"
    );
  }
}

function translate(err: unknown, invalidMessage: string): Check {
  if (err instanceof MetaApiError) {
    if (err.status === 0 || err.status >= 500) {
      return {
        ok: false,
        status: 503,
        code: "platform_unavailable",
        message: "No se pudo contactar la plataforma; intenta de nuevo",
      };
    }
    return { ok: false, status: 422, code: "invalid_token", message: invalidMessage };
  }
  throw err;
}
