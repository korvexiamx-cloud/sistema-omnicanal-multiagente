import { isWhatsappEnabled } from "@/server/org-features";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { graphRequest } from "@/lib/meta/client";
import {
  discoverWhatsappAccount,
  exchangeWhatsappCode,
  MetaOAuthError,
  whatsappEmbeddedAvailable,
} from "@/lib/meta/oauth";
import { getMetaConfig } from "@/server/platform/meta-config";
import { saveCredentials } from "@/server/whatsapp/credentials";
import { subscribeAppToWaba, testConnection } from "@/server/whatsapp/connect";

export const dynamic = "force-dynamic";

/** Datos públicos que necesita el SDK de JS en el navegador (nunca el secret). */
export const GET = withPage("settings-channels", async (session) => {
  if (!(await isWhatsappEnabled(session.organizationId))) return new Response(null, { status: 404 });
  if (!(await whatsappEmbeddedAvailable())) return Response.json({ available: false });
  const { whatsapp } = await getMetaConfig();
  return Response.json({
    available: true,
    appId: whatsapp.appId,
    configId: whatsapp.configId,
    apiVersion: getEnv().META_GRAPH_API_VERSION,
  });
});

const postSchema = z.object({
  code: z.string().trim().min(1),
  // Ausentes cuando el postMessage FINISH de Meta no llegó (número ya
  // vinculado a esta app desde un intento anterior de coexistencia): se
  // auto-descubren con el token a cambio del code.
  // Ids numéricos de Meta. Van directo a la ruta de la Graph API (`${id}/register`): un valor con «/» o «?» la reescribiría.
  wabaId: z.string().trim().regex(/^\d{5,32}$/, "Id de WhatsApp Business no válido").optional(),
  phoneNumberId: z.string().trim().regex(/^\d{5,32}$/, "Id de número no válido").optional(),
});

/**
 * Remate del Embedded Signup: canjea el code, valida token↔número, guarda
 * cifrado y suscribe la app al WABA. Reusa el mismo almacenamiento que el
 * pegado manual, así que ingesta y envío no cambian.
 */
export const POST = withCapability("channels", async (session, req: Request) => {
  if (!(await isWhatsappEnabled(session.organizationId))) return new Response(null, { status: 404 });
  if (!(await whatsappEmbeddedAvailable())) {
    return apiError(404, "not_available", "El registro con Meta no está habilitado");
  }
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const { code } = body.data;
  let { wabaId, phoneNumberId } = body.data;

  let token: string;
  try {
    token = await exchangeWhatsappCode(code);
  } catch (err) {
    const message =
      err instanceof MetaOAuthError ? err.message : "No se pudo completar el registro con Meta";
    return apiError(422, "code_exchange_failed", message);
  }

  if (!wabaId || !phoneNumberId) {
    const discovered = await discoverWhatsappAccount(token);
    if (!discovered) {
      return apiError(
        422,
        "waba_not_found",
        "Meta autorizó el acceso pero no se encontró ninguna cuenta de WhatsApp Business vinculada. Vuelve a intentar la conexión desde cero."
      );
    }
    wabaId = discovered.wabaId;
    phoneNumberId = discovered.phoneNumberId;
  }

  const check = await testConnection(phoneNumberId, token);
  if (!check.ok) {
    return apiError(check.code === "meta_unavailable" ? 503 : 422, check.code, check.message);
  }

  await saveCredentials({
    organizationId: session.organizationId,
    wabaId,
    phoneNumberId,
    token,
    displayPhoneNumber: check.displayPhoneNumber,
    verifiedName: check.verifiedName,
  });

  await subscribeAppToWaba(wabaId, token);

  // Números nuevos requieren registro en Cloud API; los que ya están
  // (coexistence / registrados) responden error, que aquí se ignora.
  try {
    await graphRequest(`${phoneNumberId}/register`, {
      method: "POST",
      token,
      body: {
        messaging_product: "whatsapp",
        pin: String(randomInt(100000, 1000000)),
      },
    });
  } catch (err) {
    console.warn("[embedded] register omitido:", err instanceof Error ? err.message : err);
  }

  return Response.json({ ok: true, displayPhoneNumber: check.displayPhoneNumber });
});
