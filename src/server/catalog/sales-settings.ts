import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/** ¿Este negocio registra la venta y descuenta inventario cuando se confirma el pago de un artículo del catálogo? */
export async function getAutoRecordSales(organizationId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ v: schema.organization.autoRecordSales })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return row?.v ?? false;
}

export async function setAutoRecordSales(organizationId: string, value: boolean): Promise<boolean> {
  await getDb()
    .update(schema.organization)
    .set({ autoRecordSales: value })
    .where(eq(schema.organization.id, organizationId));
  return value;
}
