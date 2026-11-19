import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import {
  connectedProviders,
  getPreferredProvider,
  PAYMENT_PROVIDERS,
  PROVIDER_LABEL,
  setPreferredProvider,
} from "@/server/payments/providers";

export const dynamic = "force-dynamic";

/** Qué proveedores de cobro tiene conectados el negocio y con cuál cobra por defecto. */
export const GET = withPage("settings-payments", async (session) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const [connected, preferred] = await Promise.all([
    connectedProviders(session.organizationId),
    getPreferredProvider(session.organizationId),
  ]);
  return Response.json({
    providers: PAYMENT_PROVIDERS.map((id) => ({ id, label: PROVIDER_LABEL[id], connected: connected.includes(id) })),
    preferred,
  });
});

const putSchema = z.object({ provider: z.enum(PAYMENT_PROVIDERS).nullable() });

export const PUT = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  if (body.data.provider) {
    const connected = await connectedProviders(session.organizationId);
    if (!connected.includes(body.data.provider)) {
      return apiError(409, "not_connected", `Conecta primero ${PROVIDER_LABEL[body.data.provider]}`);
    }
  }
  await setPreferredProvider(session.organizationId, body.data.provider);
  return Response.json({ ok: true });
});
