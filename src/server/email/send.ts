import { EmailError, sendMail } from "@/server/email/client";
import type { EmailCredentials } from "@/server/email/credentials";
import { decodeThreadRef, nextReferences, replySubject } from "@/server/email/parse";

/**
 * Responde por correo dentro del hilo: "Re: asunto", `In-Reply-To` al último correo del
 * cliente y `References` con la cadena. Devuelve el Message-ID para deduplicar el eco.
 */
export async function sendEmailText(input: {
  credentials: EmailCredentials;
  to: string;
  text: string;
  threadRef: string | null;
}): Promise<{ platformMessageId: string }> {
  const thread = decodeThreadRef(input.threadRef);
  try {
    const id = await sendMail({
      credentials: input.credentials,
      to: input.to,
      subject: replySubject(thread?.subject ?? ""),
      text: input.text,
      inReplyTo: thread?.messageId ?? null,
      references: nextReferences(thread),
    });
    return { platformMessageId: id };
  } catch (err) {
    if (err instanceof EmailError) throw err;
    throw new EmailError("No se pudo enviar el correo");
  }
}
