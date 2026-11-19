import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import type { EmailCredentials } from "@/server/email/credentials";
import { assertPublicHost, ExtractError } from "@/server/kb/extract";

/**
 * Red del canal de Correo: IMAP para leer INBOX y SMTP para responder. Todo con
 * tiempos de espera cortos — un servidor de correo lento nunca debe colgar el barrido
 * ni una petición del usuario.
 */

export class EmailError extends Error {
  /** Usuario o contraseña rechazados: la casilla hay que reconectarla. */
  isAuthError: boolean;
  constructor(message: string, isAuthError = false) {
    super(message);
    this.name = "EmailError";
    this.isAuthError = isAuthError;
  }
}

/** Lo mínimo de una casilla para conectarse (sirve igual para probar antes de guardar). */
type MailboxConfig = Pick<
  EmailCredentials,
  "imapHost" | "imapPort" | "imapSecure" | "smtpHost" | "smtpPort" | "smtpSecure" | "username" | "password"
>;

const TIMEOUT_MS = 20_000;
/** Correos por barrido: el resto se toma en el siguiente (cada minuto). */
const MAX_PER_POLL = 30;
/** Correos más grandes que esto se saltan (no se descargan). */
const MAX_MESSAGE_BYTES = 10 * 1024 * 1024;

/**
 * Los servidores los escribe el negocio: tienen que ser PÚBLICOS. Sin esto el CRM serviría para sondear la red interna
 * (otros contenedores, la base, el panel) probando puertos desde el servidor. Se revisa al probar, al leer y al enviar
 * (el DNS puede cambiar después de guardar).
 */
export async function assertMailHostsPublic(cfg: Pick<MailboxConfig, "imapHost" | "smtpHost">): Promise<void> {
  for (const host of new Set([cfg.imapHost, cfg.smtpHost])) {
    try {
      await assertPublicHost(host.replace(/^\[|\]$/g, ""));
    } catch (err) {
      if (err instanceof ExtractError) throw new EmailError(`El servidor de correo «${host}» no es válido: ${err.message}`);
      throw err;
    }
  }
}

function imapClient(cfg: MailboxConfig): ImapFlow {
  return new ImapFlow({
    host: cfg.imapHost,
    port: cfg.imapPort,
    secure: cfg.imapSecure,
    auth: { user: cfg.username, pass: cfg.password },
    logger: false,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 60_000,
  });
}

function smtpTransport(cfg: MailboxConfig) {
  return nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    // Puerto 587: se negocia STARTTLS y se exige (nunca se manda la contraseña en claro).
    requireTLS: !cfg.smtpSecure,
    auth: { user: cfg.username, pass: cfg.password },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 60_000,
  });
}

function describe(err: unknown, where: "IMAP" | "SMTP"): EmailError {
  const e = err as { authenticationFailed?: boolean; responseCode?: string; code?: string; message?: string; response?: string };
  const auth =
    e.authenticationFailed === true ||
    e.code === "EAUTH" ||
    /auth|credentials|login failed|invalid/i.test(e.responseCode ?? "") ||
    /AUTHENTICATIONFAILED|Invalid credentials|Username and Password not accepted/i.test(`${e.response ?? ""} ${e.message ?? ""}`);
  if (auth) {
    return new EmailError(
      `${where} rechazó el usuario o la contraseña. En Gmail y Outlook hay que usar una contraseña de aplicación, no la normal.`,
      true
    );
  }
  if (e.code === "ENOTFOUND" || e.code === "EAI_AGAIN") return new EmailError(`No se encontró el servidor ${where}: revisa el nombre.`);
  if (e.code === "ECONNREFUSED") return new EmailError(`El servidor ${where} rechazó la conexión: revisa el puerto y el cifrado (SSL/TLS).`);
  if (e.code === "ETIMEDOUT" || e.code === "ESOCKET" || e.code === "ECONNRESET") {
    return new EmailError(`No hubo respuesta del servidor ${where}: revisa el puerto y el cifrado (SSL/TLS).`);
  }
  return new EmailError(`${where}: ${e.message ?? "error desconocido"}`);
}

/** Prueba IMAP y SMTP con lo que escribió la persona, ANTES de guardar. Lanza `EmailError` con un texto claro. */
export async function verifyMailbox(cfg: MailboxConfig): Promise<void> {
  await assertMailHostsPublic(cfg);
  const imap = imapClient(cfg);
  try {
    await imap.connect();
    await imap.logout();
  } catch (err) {
    imap.close();
    throw describe(err, "IMAP");
  }
  const smtp = smtpTransport(cfg);
  try {
    await smtp.verify();
  } catch (err) {
    throw describe(err, "SMTP");
  } finally {
    smtp.close();
  }
}

export type InboundMail = { uid: number; parsed: ParsedMail };

type PollResult = {
  mails: InboundMail[];
  /** Último UID visto (incluye los que se saltaron): el cursor para el siguiente barrido. */
  lastUid: number;
  uidValidity: string;
};

/**
 * Trae los correos nuevos de INBOX desde `lastUid`. Sin cursor (primera vez, o el servidor
 * cambió la versión del buzón) NO importa nada: fija el cursor en "ahora", para no inundar
 * la bandeja con años de historial.
 */
export async function pollInbox(creds: EmailCredentials): Promise<PollResult> {
  await assertMailHostsPublic(creds);
  const imap = imapClient(creds);
  try {
    await imap.connect();
    const lock = await imap.getMailboxLock("INBOX");
    try {
      const box = imap.mailbox;
      if (!box) throw new EmailError("IMAP: no se pudo abrir la bandeja de entrada");
      const uidValidity = String(box.uidValidity);
      const newest = box.uidNext - 1;
      if (creds.lastUid == null || creds.uidValidity !== uidValidity) {
        return { mails: [], lastUid: newest, uidValidity };
      }
      if (newest <= creds.lastUid) return { mails: [], lastUid: creds.lastUid, uidValidity };

      const wanted: number[] = [];
      let lastSeen = creds.lastUid;
      for await (const m of imap.fetch(`${creds.lastUid + 1}:*`, { uid: true, size: true }, { uid: true })) {
        if (m.uid <= creds.lastUid) continue; // `N:*` siempre devuelve al menos el último
        if (wanted.length >= MAX_PER_POLL) break;
        lastSeen = m.uid;
        if ((m.size ?? 0) <= MAX_MESSAGE_BYTES) wanted.push(m.uid);
      }

      const mails: InboundMail[] = [];
      for (const uid of wanted) {
        const full = await imap.fetchOne(String(uid), { source: true }, { uid: true });
        if (!full || !full.source) continue;
        mails.push({ uid, parsed: await simpleParser(full.source) });
      }
      return { mails, lastUid: lastSeen, uidValidity };
    } finally {
      lock.release();
    }
  } catch (err) {
    if (err instanceof EmailError) throw err;
    throw describe(err, "IMAP");
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}

type SendMailInput = {
  credentials: EmailCredentials;
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
};

/** Envía un correo por SMTP y devuelve su Message-ID. */
export async function sendMail(input: SendMailInput): Promise<string> {
  await assertMailHostsPublic(input.credentials);
  const smtp = smtpTransport(input.credentials);
  try {
    const info = await smtp.sendMail({
      from: input.credentials.displayName
        ? { name: input.credentials.displayName, address: input.credentials.address }
        : input.credentials.address,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
      ...(input.references?.length ? { references: input.references } : {}),
    });
    return info.messageId;
  } catch (err) {
    throw describe(err, "SMTP");
  } finally {
    smtp.close();
  }
}
