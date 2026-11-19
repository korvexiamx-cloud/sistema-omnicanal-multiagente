import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { labGloballyEnabled } from "@/server/lab/flag";

/**
 * ¿Tiene esta organización el Laboratorio? Primero la bandera de despliegue `LAB` (apagada por defecto: no existe
 * para nadie) y, si está encendida, lo que decide el súper-admin por cliente.
 */
export async function isLabEnabled(organizationId: string): Promise<boolean> {
  if (!labGloballyEnabled()) return false;
  const db = getDb();
  const rows = await db
    .select({ labEnabled: schema.organization.labEnabled })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  // Sin fila no hay nada que ocultar; el gate de sesión ya maneja ese caso.
  return rows[0]?.labEnabled ?? true;
}

/** 404 y no 403: si el Laboratorio está apagado para este negocio, no existe. */
export function labDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}

async function readFlag(
  organizationId: string,
  column: "whatsappEnabled" | "aiSettingsEnabled"
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ v: schema.organization[column] })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return rows[0]?.v ?? true;
}

/** ¿Ve este negocio la conexión de WhatsApp? (lo decide el súper-admin) */
export const isWhatsappEnabled = (organizationId: string) => readFlag(organizationId, "whatsappEnabled");

/** ¿Ve este negocio la pestaña Proveedor de IA con su propia API key? (lo decide el súper-admin) */
export const isAiSettingsEnabled = (organizationId: string) => readFlag(organizationId, "aiSettingsEnabled");
