import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import {
  AUTOMATION_EVENTS,
  deleteWebhook,
  generateSecret,
  getWebhook,
  webhookUrlProblem,
  saveWebhook,
} from "@/server/automations/webhook";

export const dynamic = "force-dynamic";

/** Ajustes → Automatizaciones. El secreto solo se muestra al crearlo o regenerarlo. */
export const GET = withPage("settings-automations", async (session) => {
  const cfg = await getWebhook(session.organizationId);
  return Response.json({
    events: AUTOMATION_EVENTS,
    webhook: cfg && {
      url: cfg.url,
      secretLast4: cfg.secret.slice(-4),
      events: cfg.events,
      enabled: cfg.enabled,
      lastDeliveryAt: cfg.lastDeliveryAt,
      lastStatus: cfg.lastStatus,
      lastError: cfg.lastError,
    },
  });
});

const putSchema = z.object({
  url: z.string().trim().url().max(2000),
  events: z.array(z.enum(AUTOMATION_EVENTS)),
  enabled: z.boolean(),
  regenerateSecret: z.boolean().optional(),
});

export const PUT = withCapability("channels", async (session, req: Request) => {
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const problem = await webhookUrlProblem(body.data.url);
  if (problem) return apiError(422, "url_invalid", problem);
  const existing = await getWebhook(session.organizationId);
  const rotate = body.data.regenerateSecret || !existing;
  const secret = await saveWebhook({
    organizationId: session.organizationId,
    url: body.data.url,
    events: body.data.events,
    enabled: body.data.enabled,
    secret: rotate ? generateSecret() : undefined,
  });
  return Response.json({ ok: true, secret: rotate ? secret : undefined });
});

export const DELETE = withCapability("channels", async (session) => {
  await deleteWebhook(session.organizationId);
  return Response.json({ ok: true });
});
