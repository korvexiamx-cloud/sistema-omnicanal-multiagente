import { createHmac, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { assertPublicHost, ExtractError } from "@/server/kb/extract";
import { emitModuleEvent } from "@/server/modules/runtime";

/**
 * Webhook de salida (CRM → n8n). Cada POST lleva:
 *  - `X-Webhook-Event`: nombre del evento
 *  - `X-Webhook-Timestamp`: epoch en segundos
 *  - `X-Webhook-Signature`: `sha256=` + HMAC-SHA256(secreto, `${timestamp}.${cuerpo}`)
 * Por compatibilidad con receptores ya montados, cada cabecera también viaja con su nombre anterior (`X-Vocero-*`).
 * Nunca bloquea ni tumba el flujo que lo dispara: es fire-and-forget.
 */

export const AUTOMATION_EVENTS = [
  "message.received",
  "message.sent",
  "contact.created",
  "conversation.handoff",
  "lead.stage_changed",
  "booking.created",
] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

const TIMEOUT_MS = 5_000;

/** Los eventos que pueden arrancar un flujo (`message.sent` no: un flujo que manda mensajes se dispararía solo). */
const FLOW_EVENTS: ReadonlySet<string> = new Set([
  "message.received",
  "contact.created",
  "lead.stage_changed",
  "booking.created",
  "conversation.handoff",
]);

type WebhookConfig = {
  url: string;
  secret: string;
  events: string[];
  enabled: boolean;
  lastDeliveryAt: Date | null;
  lastStatus: number | null;
  lastError: string | null;
};

export function generateSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}

function signPayload(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/**
 * El destino lo escribe un cliente: tiene que ser un servidor PÚBLICO. Sin esto el CRM serviría para mandar POST
 * firmados a la red interna (otros contenedores, el panel, la base). Misma guardia que las fuentes del
 * conocimiento y el Catálogo (`assertPublicHost`): resuelve el DNS y rechaza toda red privada.
 * Devuelve el motivo en español, o null si se puede usar.
 */
export async function webhookUrlProblem(raw: string): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "La URL del webhook no es válida";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "La URL debe empezar con http:// o https://";
  try {
    await assertPublicHost(u.hostname);
  } catch (err) {
    return err instanceof ExtractError ? err.message : "No se pudo comprobar la URL del webhook";
  }
  return null;
}

export async function getWebhook(organizationId: string): Promise<WebhookConfig | null> {
  const rows = await getDb()
    .select()
    .from(schema.automationWebhook)
    .where(eq(schema.automationWebhook.organizationId, organizationId))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    url: r.url,
    secret: decryptSecret({ cipher: r.secretCipher, iv: r.secretIv, tag: r.secretTag }),
    events: r.events,
    enabled: r.enabled,
    lastDeliveryAt: r.lastDeliveryAt,
    lastStatus: r.lastStatus,
    lastError: r.lastError,
  };
}

export async function saveWebhook(input: {
  organizationId: string;
  url: string;
  events: string[];
  enabled: boolean;
  /** Si se omite, se conserva el secreto actual (o se genera uno nuevo). */
  secret?: string;
}): Promise<string> {
  const existing = await getWebhook(input.organizationId);
  const secret = input.secret ?? existing?.secret ?? generateSecret();
  const enc = encryptSecret(secret);
  await getDb()
    .insert(schema.automationWebhook)
    .values({
      id: newId("automationWebhook"),
      organizationId: input.organizationId,
      url: input.url,
      secretCipher: enc.cipher,
      secretIv: enc.iv,
      secretTag: enc.tag,
      events: input.events,
      enabled: input.enabled,
    })
    .onConflictDoUpdate({
      target: [schema.automationWebhook.organizationId],
      set: {
        url: input.url,
        secretCipher: enc.cipher,
        secretIv: enc.iv,
        secretTag: enc.tag,
        events: input.events,
        enabled: input.enabled,
        updatedAt: new Date(),
      },
    });
  return secret;
}

export async function deleteWebhook(organizationId: string): Promise<void> {
  await getDb()
    .delete(schema.automationWebhook)
    .where(eq(schema.automationWebhook.organizationId, organizationId));
}

async function post(
  cfg: Pick<WebhookConfig, "url" | "secret">,
  event: string,
  data: unknown
): Promise<{ status: number | null; error: string | null }> {
  const body = JSON.stringify({ event, createdAt: new Date().toISOString(), data });
  const ts = String(Math.floor(Date.now() / 1000));
  const signature = signPayload(cfg.secret, ts, body);
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-webhook-event": event,
        "x-webhook-timestamp": ts,
        "x-webhook-signature": signature,
        "x-vocero-event": event,
        "x-vocero-timestamp": ts,
        "x-vocero-signature": signature,
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (err) {
    return { status: null, error: err instanceof Error ? err.message : "error de red" };
  }
}

async function recordResult(
  organizationId: string,
  r: { status: number | null; error: string | null }
) {
  await getDb()
    .update(schema.automationWebhook)
    .set({ lastDeliveryAt: new Date(), lastStatus: r.status, lastError: r.error })
    .where(eq(schema.automationWebhook.organizationId, organizationId));
}

/** Envío de prueba desde Ajustes; guarda el resultado como último estado. */
export async function sendTestEvent(organizationId: string) {
  const cfg = await getWebhook(organizationId);
  if (!cfg) return null;
  const result = await post(cfg, "test", { message: "Hola desde el CRM" });
  await recordResult(organizationId, result);
  return result;
}

/** Dispara un evento real; jamás lanza. */
export async function dispatchEvent(
  organizationId: string,
  event: AutomationEvent,
  data: unknown
): Promise<void> {
  // Módulos activos de la cuenta (src/modules): mismo evento, sin esperar y sin poder tumbar nada.
  void emitModuleEvent(organizationId, event, data);
  // Flujos propios del CRM (Automatizaciones → Flujos): mismo evento, sin esperar y sin poder tumbar nada.
  if (FLOW_EVENTS.has(event)) {
    void import("@/server/automations/engine")
      .then((m) => m.runFlowsForEvent(organizationId, event, data))
      .catch((err) => console.warn("[flujos] no se pudo evaluar", event, err));
  }
  try {
    const cfg = await getWebhook(organizationId);
    if (!cfg || !cfg.enabled || !cfg.events.includes(event)) return;
    await recordResult(organizationId, await post(cfg, event, data));
  } catch (err) {
    console.warn("[automations] no se pudo despachar", event, err);
  }
}
