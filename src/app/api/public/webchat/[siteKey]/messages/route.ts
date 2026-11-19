import { checkRateLimit } from "@/lib/rate-limit";
import { cleanVisitorName, cleanVisitorText, isValidVisitorId } from "@/lib/webchat";
import { listVisitorMessages, receiveVisitorMessage } from "@/server/webchat/service";
import { clientIp, jsonCors, openWebchatGate, preflight } from "@/server/webchat/public-api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ siteKey: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

/** Lo que ha pasado en el chat del visitante (`?v=<visitorId>&after=<ISO>`). El widget lo consulta cada pocos segundos. */
export async function GET(req: Request, { params }: Params) {
  const { siteKey } = await params;
  const gate = await openWebchatGate(req, siteKey);
  if (!gate.ok) return gate.response;

  const url = new URL(req.url);
  const visitorId = url.searchParams.get("v");
  if (!isValidVisitorId(visitorId)) return jsonCors({ error: "visitor_invalid" }, gate.cors, 400);

  if (!checkRateLimit(`wc:poll:${visitorId}`, { windowMs: 60_000, max: 60 }).allowed) {
    return jsonCors({ error: "rate_limited" }, gate.cors, 429);
  }

  const afterRaw = url.searchParams.get("after");
  const after = afterRaw && !Number.isNaN(Date.parse(afterRaw)) ? new Date(afterRaw) : null;
  const messages = await listVisitorMessages({
    organizationId: gate.site.organizationId,
    visitorId,
    siteKey,
    after,
  });
  return jsonCors({ messages }, gate.cors);
}

/** Un mensaje del visitante. */
export async function POST(req: Request, { params }: Params) {
  const { siteKey } = await params;
  const gate = await openWebchatGate(req, siteKey);
  if (!gate.ok) return gate.response;

  const body = (await req.json().catch(() => null)) as {
    v?: unknown;
    cid?: unknown;
    text?: unknown;
    name?: unknown;
  } | null;
  if (!body || !isValidVisitorId(body.v)) return jsonCors({ error: "visitor_invalid" }, gate.cors, 400);
  const text = cleanVisitorText(body.text);
  if (!text) return jsonCors({ error: "empty" }, gate.cors, 400);
  const cid =
    typeof body.cid === "string" && /^[a-zA-Z0-9]{6,40}$/.test(body.cid) ? body.cid : null;
  if (!cid) return jsonCors({ error: "cid_invalid" }, gate.cors, 400);

  // Contra quien llene la bandeja de mensajes: por visitante y por IP.
  const ip = clientIp(req);
  if (
    !checkRateLimit(`wc:send:${body.v}`, { windowMs: 60_000, max: 15 }).allowed ||
    !checkRateLimit(`wc:send-ip:${ip}`, { windowMs: 60_000, max: 40 }).allowed ||
    // Tope por negocio: aunque se roten visitantes e IP, un solo sitio no puede inundar la bandeja ni gastar IA sin límite.
    !checkRateLimit(`wc:send-org:${gate.site.organizationId}`, { windowMs: 60_000, max: 300 }).allowed
  ) {
    return jsonCors({ error: "rate_limited" }, gate.cors, 429);
  }

  try {
    await receiveVisitorMessage({
      organizationId: gate.site.organizationId,
      visitorId: body.v,
      clientMessageId: cid,
      name: cleanVisitorName(body.name),
      text,
    });
  } catch (err) {
    console.error("[webchat] no se pudo recibir el mensaje:", err);
    return jsonCors({ error: "failed" }, gate.cors, 500);
  }
  return jsonCors({ ok: true }, gate.cors);
}
