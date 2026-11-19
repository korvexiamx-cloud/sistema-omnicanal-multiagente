import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

export type EmailCredentials = {
  id: string;
  organizationId: string;
  address: string;
  displayName: string | null;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  password: string;
  lastUid: number | null;
  uidValidity: string | null;
  status: "connected" | "reconnect_required";
  lastError: string | null;
  lastPolledAt: Date | null;
};

type Row = typeof schema.emailCredentials.$inferSelect;

function toCredentials(row: Row): EmailCredentials {
  return {
    id: row.id,
    organizationId: row.organizationId,
    address: row.address,
    displayName: row.displayName,
    imapHost: row.imapHost,
    imapPort: row.imapPort,
    imapSecure: row.imapSecure,
    smtpHost: row.smtpHost,
    smtpPort: row.smtpPort,
    smtpSecure: row.smtpSecure,
    username: row.username,
    password: decryptSecret({ cipher: row.passwordCipher, iv: row.passwordIv, tag: row.passwordTag }),
    lastUid: row.lastUid,
    uidValidity: row.uidValidity,
    status: row.status,
    lastError: row.lastError,
    lastPolledAt: row.lastPolledAt,
  };
}

export async function getEmailCredentialsByOrg(organizationId: string): Promise<EmailCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.emailCredentials)
    .where(scoped(schema.emailCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

/** Todas las casillas conectadas (el barrido las lee una por una). */
export async function listConnectedEmailCredentials(): Promise<EmailCredentials[]> {
  const rows = await getDb()
    .select()
    .from(schema.emailCredentials)
    .where(eq(schema.emailCredentials.status, "connected"));
  return rows.map(toCredentials);
}

type SaveEmailInput = {
  organizationId: string;
  address: string;
  displayName: string | null;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  password: string;
};

/**
 * Guarda (o reemplaza) la casilla. Al cambiar de casilla o servidor el cursor del buzón
 * se reinicia: el siguiente barrido empieza desde "ahora" y no reimporta historial.
 */
export async function saveEmailCredentials(input: SaveEmailInput): Promise<void> {
  const enc = encryptSecret(input.password);
  const values = {
    address: input.address,
    displayName: input.displayName,
    imapHost: input.imapHost,
    imapPort: input.imapPort,
    imapSecure: input.imapSecure,
    smtpHost: input.smtpHost,
    smtpPort: input.smtpPort,
    smtpSecure: input.smtpSecure,
    username: input.username,
    passwordCipher: enc.cipher,
    passwordIv: enc.iv,
    passwordTag: enc.tag,
    lastUid: null,
    uidValidity: null,
    status: "connected" as const,
    lastError: null,
  };
  await getDb()
    .insert(schema.emailCredentials)
    .values({ id: newId("credentials"), organizationId: input.organizationId, ...values })
    .onConflictDoUpdate({
      target: [schema.emailCredentials.organizationId],
      set: { ...values, updatedAt: new Date() },
    });
}

export async function deleteEmailCredentials(organizationId: string): Promise<void> {
  await getDb()
    .delete(schema.emailCredentials)
    .where(scoped(schema.emailCredentials.organizationId, organizationId));
}

/** Avance del barrido: cursor del buzón y estado (se llama aunque no haya correos nuevos). */
export async function recordEmailPoll(
  organizationId: string,
  patch: { lastUid?: number | null; uidValidity?: string | null; error?: string | null; authFailed?: boolean }
): Promise<void> {
  await getDb()
    .update(schema.emailCredentials)
    .set({
      ...(patch.lastUid !== undefined ? { lastUid: patch.lastUid } : {}),
      ...(patch.uidValidity !== undefined ? { uidValidity: patch.uidValidity } : {}),
      lastError: patch.error ?? null,
      ...(patch.authFailed ? { status: "reconnect_required" as const } : {}),
      lastPolledAt: new Date(),
      updatedAt: new Date(),
    })
    .where(scoped(schema.emailCredentials.organizationId, organizationId));
}

export async function markEmailReconnectRequired(organizationId: string, error: string): Promise<void> {
  await recordEmailPoll(organizationId, { error, authFailed: true });
}
