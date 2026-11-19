import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import { EmailError, verifyMailbox } from "@/server/email/client";
import {
  deleteEmailCredentials,
  getEmailCredentialsByOrg,
  saveEmailCredentials,
} from "@/server/email/credentials";
import { isValidAddress, normalizeAddress } from "@/server/email/parse";

export const dynamic = "force-dynamic";

/** Lo que se le muestra a la persona de la casilla: nunca la contraseña. */
function publicConnection(c: NonNullable<Awaited<ReturnType<typeof getEmailCredentialsByOrg>>>) {
  return {
    status: c.status,
    address: c.address,
    displayName: c.displayName,
    imapHost: c.imapHost,
    imapPort: c.imapPort,
    imapSecure: c.imapSecure,
    smtpHost: c.smtpHost,
    smtpPort: c.smtpPort,
    smtpSecure: c.smtpSecure,
    username: c.username,
    lastError: c.lastError,
    lastPolledAt: c.lastPolledAt?.toISOString() ?? null,
  };
}

export const GET = withPage("settings-channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "email"))) return channelDisabledResponse();
  const creds = await getEmailCredentialsByOrg(session.organizationId);
  return Response.json({ connection: creds ? publicConnection(creds) : null });
});

const host = z.string().trim().min(1).max(253).regex(/^[a-z0-9.-]+$/i, "Servidor no válido");
const port = z.number().int().min(1).max(65535);

const putSchema = z.object({
  address: z.string().trim().max(254).refine(isValidAddress, "Correo no válido"),
  displayName: z.string().trim().max(100).optional(),
  imapHost: host,
  imapPort: port,
  imapSecure: z.boolean(),
  smtpHost: host,
  smtpPort: port,
  smtpSecure: z.boolean(),
  username: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(500),
});

/**
 * Prueba IMAP y SMTP con lo escrito y, solo si ambos responden, guarda la casilla (la
 * contraseña se cifra y no vuelve a salir). El siguiente barrido empieza desde "ahora".
 */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "email"))) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const d = body.data;

  try {
    await verifyMailbox({
      imapHost: d.imapHost,
      imapPort: d.imapPort,
      imapSecure: d.imapSecure,
      smtpHost: d.smtpHost,
      smtpPort: d.smtpPort,
      smtpSecure: d.smtpSecure,
      username: d.username,
      password: d.password,
    });
  } catch (err) {
    const message = err instanceof EmailError ? err.message : "No se pudo conectar con el servidor de correo";
    return apiError(422, "email_invalid", message);
  }

  await saveEmailCredentials({
    organizationId: session.organizationId,
    address: normalizeAddress(d.address),
    displayName: d.displayName || null,
    imapHost: d.imapHost,
    imapPort: d.imapPort,
    imapSecure: d.imapSecure,
    smtpHost: d.smtpHost,
    smtpPort: d.smtpPort,
    smtpSecure: d.smtpSecure,
    username: d.username,
    password: d.password,
  });
  const saved = await getEmailCredentialsByOrg(session.organizationId);
  return Response.json({ connection: saved ? publicConnection(saved) : null });
});

/** Desconecta la casilla (las conversaciones ya recibidas se conservan). */
export const DELETE = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "email"))) return channelDisabledResponse();
  await deleteEmailCredentials(session.organizationId);
  return Response.json({ connection: null });
});
