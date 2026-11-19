import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { pollInbox, EmailError } from "@/server/email/client";
import {
  listConnectedEmailCredentials,
  markEmailReconnectRequired,
  recordEmailPoll,
  type EmailCredentials,
} from "@/server/email/credentials";
import { processInboundMail } from "@/server/email/ingest";

/**
 * Barrido del correo, in-process (sin cola externa — Constitución II): cada minuto lee
 * INBOX de cada casilla conectada. Un fallo de una casilla (servidor caído, contraseña
 * cambiada) se anota en ella y nunca frena a las demás.
 */

const SWEEP_INTERVAL_MS = 60_000;

let sweeping = false;
let started = false;

export function startEmailPoller(): void {
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runEmailSweep()
      .catch((err) => console.error("[email] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runEmailSweep(): Promise<void> {
  for (const creds of await listConnectedEmailCredentials()) {
    if (!(await isChannelEnabledForOrg(creds.organizationId, "email"))) continue;
    await pollOne(creds);
  }
}

async function pollOne(creds: EmailCredentials): Promise<number> {
  try {
    const { mails, lastUid, uidValidity } = await pollInbox(creds);
    let ingested = 0;
    for (const mail of mails) {
      try {
        if ((await processInboundMail(creds.organizationId, creds.address, mail)) === "ingested") ingested++;
      } catch (err) {
        // Un correo raro no debe bloquear el resto: se registra y se sigue (el cursor avanza igual).
        console.error(`[email] correo UID ${mail.uid} no se pudo ingerir:`, err);
      }
    }
    await recordEmailPoll(creds.organizationId, { lastUid, uidValidity, error: null });
    return ingested;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error desconocido";
    if (err instanceof EmailError && err.isAuthError) await markEmailReconnectRequired(creds.organizationId, message);
    else await recordEmailPoll(creds.organizationId, { error: message });
    console.warn(`[email] ${creds.address}: ${message}`);
    return 0;
  }
}
