import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { addDays, dueAfterPayment, todayIso } from "@/lib/license-status";

/**
 * Licencias de instancias ya entregadas (`GET /api/license/<clave>`). Se conservan para esas instalaciones; no tienen
 * pantalla. La clave completa solo se ve al crearla o regenerarla: en la base queda su hash SHA-256 y los últimos 4.
 */

export type LicenseRow = typeof schema.resellerLicense.$inferSelect;

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");
const newLicenseKey = (): string => `lic_${randomBytes(16).toString("hex")}`;
const licenseHint = (key: string): string => `lic_…${key.slice(-4)}`;

export async function listLicenses(): Promise<LicenseRow[]> {
  return getDb().select().from(schema.resellerLicense).orderBy(desc(schema.resellerLicense.createdAt));
}

export async function getLicenseByKey(key: string): Promise<LicenseRow | null> {
  const [row] = await getDb().select().from(schema.resellerLicense).where(eq(schema.resellerLicense.licenseHash, sha256(key))).limit(1);
  return row ?? null;
}

export async function createLicense(input: {
  name: string;
  ownerName: string;
  email: string;
  domain?: string;
  plan?: string;
  brandColor?: string;
  trialDays: number;
}): Promise<{ id: string; licenseKey: string }> {
  const id = `rs_${randomBytes(6).toString("hex")}`;
  const licenseKey = newLicenseKey();
  await getDb()
    .insert(schema.resellerLicense)
    .values({
      id,
      name: input.name,
      ownerName: input.ownerName,
      email: input.email,
      domain: input.domain ?? "",
      plan: input.plan ?? "",
      licenseHash: sha256(licenseKey),
      licenseHint: licenseHint(licenseKey),
      dueDate: addDays(todayIso(), input.trialDays),
      brandColor: input.brandColor ?? "#0d5bff",
    });
  return { id, licenseKey };
}

export async function regenerateLicense(id: string): Promise<string | null> {
  const key = newLicenseKey();
  const rows = await getDb()
    .update(schema.resellerLicense)
    .set({ licenseHash: sha256(key), licenseHint: licenseHint(key) })
    .where(eq(schema.resellerLicense.id, id))
    .returning({ id: schema.resellerLicense.id });
  return rows.length ? key : null;
}

/** Registra un pago y extiende 30 días el vencimiento; quita la pausa. */
export async function registerLicensePayment(id: string, amountCents: number, method: string, note: string): Promise<boolean> {
  const db = getDb();
  const [r] = await db.select().from(schema.resellerLicense).where(eq(schema.resellerLicense.id, id)).limit(1);
  if (!r) return false;
  await db.transaction(async (tx) => {
    await tx.insert(schema.resellerLicensePayment).values({ id: `pay_${randomBytes(6).toString("hex")}`, licenseId: id, amountCents, method, note });
    await tx.update(schema.resellerLicense).set({ dueDate: dueAfterPayment(r.dueDate), paused: false }).where(eq(schema.resellerLicense.id, id));
  });
  return true;
}

export async function touchLicenseSeen(id: string, version: string | null): Promise<void> {
  const set: Partial<typeof schema.resellerLicense.$inferInsert> = { lastSeenAt: new Date() };
  if (version) set.lastVersion = version;
  await getDb().update(schema.resellerLicense).set(set).where(eq(schema.resellerLicense.id, id));
}
