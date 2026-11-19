import { z } from "zod";
import { parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { getAutoRecordSales, setAutoRecordSales } from "@/server/catalog/sales-settings";

export const dynamic = "force-dynamic";

const schemaIn = z.object({ autoRecordSales: z.boolean() });

/** Ajustes del catálogo por negocio (hoy: registrar la venta y descontar inventario al confirmarse un pago). */
export const GET = withCapability("agent_catalog", async (session) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  return Response.json({ autoRecordSales: await getAutoRecordSales(session.organizationId) });
});

export const PUT = withCapability("agent_catalog", async (session, req: Request) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const body = await parseBody(req, schemaIn);
  if (!body.ok) return body.response;
  return Response.json({ autoRecordSales: await setAutoRecordSales(session.organizationId, body.data.autoRecordSales) });
});
