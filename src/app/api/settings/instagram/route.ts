import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import {
  deleteInstagramCredentials,
  getInstagramCredentialsByOrg,
  saveInstagramCredentials,
  tokenLast4,
} from "@/server/instagram/credentials";
import {
  channelDisabledResponse,
  isChannelEnabledForOrg,
} from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/** 014 — Estado de la conexión de Instagram (el token nunca sale entero). */
export const GET = withPage("settings-channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram"))) return channelDisabledResponse();
  const creds = await getInstagramCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      igUserId: creds.igUserId,
      username: creds.username,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
    },
  });
});

const putSchema = z.object({
  igUserId: z.string().trim().min(1),
  username: z.string().trim().nullish(),
  token: z.string().trim().min(1),
});

/**
 * Guarda la conexión validando ANTES contra la plataforma, igual que el
 * wizard de WhatsApp: un token que no sirve no llega a la base.
 */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram"))) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const data = body.data;

  const check = await verify(data);
  if (!check.ok) {
    return apiError(check.status, check.code, check.message);
  }

  await saveInstagramCredentials({
    organizationId: session.organizationId,
    igUserId: data.igUserId,
    username: check.username ?? data.username ?? null,
    token: data.token,
  });

  return Response.json({ ok: true, username: check.username ?? null });
});

/** Desconecta la cuenta para poder conectar otra distinta. */
export const DELETE = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram"))) return channelDisabledResponse();
  await deleteInstagramCredentials(session.organizationId);
  return Response.json({ ok: true });
});

type Check =
  | { ok: true; username: string | null }
  | { ok: false; status: number; code: string; message: string };

async function verify(data: z.infer<typeof putSchema>): Promise<Check> {
  // Meta expone DOS ids del mismo perfil: `id` (Instagram-Scoped ID, el que
  // devuelve /me?fields=id) y `user_id` (App-Scoped ID, el que llega en
  // `entry.id` de los webhooks). La ingesta busca las credenciales por el ID
  // del webhook, así que hay que validar y guardar el mismo que ella usa
  // (`user_id`): validar contra `id` hace que cualquier igUserId correcto
  // para la ingesta se rechace aquí como "id_mismatch", y viceversa.
  const url = `${process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com"}/${
    process.env.META_GRAPH_API_VERSION ?? "v25.0"
  }/me?fields=user_id,username`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${data.token}` },
    });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "platform_unavailable",
      message: "No se pudo contactar la plataforma; intenta de nuevo",
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: 422,
      code: "invalid_token",
      message: "El token de Instagram no es válido o no tiene permiso de mensajes",
    };
  }

  const json = (await res.json().catch(() => null)) as {
    user_id?: string;
    username?: string;
  } | null;
  if (json?.user_id && json.user_id !== data.igUserId) {
    return {
      ok: false,
      status: 422,
      code: "id_mismatch",
      message: `El IG_ID del token es ${json.user_id}, no ${data.igUserId}`,
    };
  }
  return { ok: true, username: json?.username ?? null };
}
