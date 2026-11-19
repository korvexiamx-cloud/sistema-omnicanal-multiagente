import nodemailer from "nodemailer";

/**
 * Correo del SISTEMA para el alta de cuentas (código de verificación y enlace de activación). Es un conector OPCIONAL
 * (Constitución II / ADR-001): sin `SIGNUP_SMTP_URL` no se manda nada y el alta sigue funcionando —el correo queda sin
 * verificar y el súper-admin pasa el enlace de activación a mano—. Un fallo de envío NUNCA rompe la solicitud.
 */

export function systemMailConfigured(): boolean {
  return Boolean(process.env.SIGNUP_SMTP_URL && process.env.SIGNUP_MAIL_FROM);
}

export async function sendSystemMail(input: { to: string; subject: string; text: string }): Promise<boolean> {
  const url = process.env.SIGNUP_SMTP_URL;
  const from = process.env.SIGNUP_MAIL_FROM;
  if (!url || !from) return false;
  try {
    const transport = nodemailer.createTransport({
      url,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    await transport.sendMail({ from, to: input.to, subject: input.subject, text: input.text });
    transport.close();
    return true;
  } catch (err) {
    console.error("[signup] no se pudo enviar el correo del sistema:", err instanceof Error ? err.message : err);
    return false;
  }
}
