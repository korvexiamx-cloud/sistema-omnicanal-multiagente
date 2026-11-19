import { MAIL_PREFIX } from "@/server/inbox/identity";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import type { InboundMail } from "@/server/email/client";
import {
  bodyFromMail,
  cleanBody,
  dedupKey,
  encodeThreadRef,
  inboundText,
  isAutomated,
  normalizeAddress,
} from "@/server/email/parse";

/**
 * Adaptador de entrada del canal de Correo. Una persona = una conversación (por su
 * dirección); el asunto va como primera línea del mensaje y el hilo (Message-ID y
 * Referencias) se guarda en `channelThreadRef` para contestar dentro de él.
 *
 * Solo texto por ahora: los adjuntos no se importan (el correo se guarda sin ellos).
 */
export async function processInboundMail(
  organizationId: string,
  ownAddress: string,
  mail: InboundMail
): Promise<"ingested" | "skipped"> {
  const { parsed } = mail;
  const sender = parsed.from?.value?.[0];
  if (!sender?.address) return "skipped";
  const from = normalizeAddress(sender.address);
  if (from === normalizeAddress(ownAddress)) return "skipped"; // copia de lo que enviamos nosotros
  if (isAutomated({ from, headers: parsed.headers })) return "skipped";

  const subject = parsed.subject ?? "";
  // El texto plano cuando lo es; si viene vacío o con etiquetas, el HTML pasado a texto.
  const body = cleanBody(bodyFromMail({ text: parsed.text, html: parsed.html }));
  if (!body && !subject) return "skipped";

  const messageId = parsed.messageId ?? null;
  const references = Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [];

  await ingestInboundMessage({
    organizationId,
    identity: {
      identity: `${MAIL_PREFIX}${from}`,
      channel: "email",
      phone: null,
      waUserId: null,
      profileName: sender.name?.trim() || null,
    },
    waMessageId: dedupKey({ messageId, from, date: parsed.date ?? null, subject, uid: mail.uid }),
    type: "text",
    text: inboundText(subject, body || "(sin texto)"),
    timestamp: String(Math.floor((parsed.date ?? new Date()).getTime() / 1000)),
    threadRef: encodeThreadRef({
      subject,
      messageId,
      references,
    }),
  });
  return "ingested";
}
