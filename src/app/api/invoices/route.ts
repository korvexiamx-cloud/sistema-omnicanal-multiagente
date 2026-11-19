import { parseBody, withCapability, withPage } from "@/lib/api";
import { invoiceInputSchema } from "@/server/invoices/input-schema";
import { createInvoice, listInvoices } from "@/server/invoices/service";

export const dynamic = "force-dynamic";

export const GET = withPage("invoicing", async (session) => {
  return Response.json({ invoices: await listInvoices(session.organizationId) });
});


export const POST = withCapability("invoices", async (session, req: Request) => {
  const body = await parseBody(req, invoiceInputSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const invoice = await createInvoice(session.organizationId, {
    ...d,
    status: d.status ?? "pendiente",
    clientTaxId: d.clientTaxId ?? "",
    clientEmail: d.clientEmail ?? "",
    clientPhone: d.clientPhone ?? "",
    clientAddress: d.clientAddress ?? "",
    discountCents: d.discountCents ?? 0,
    paymentMethod: d.paymentMethod ?? "",
    notes: d.notes ?? "",
    issueDate: new Date(d.issueDate),
    dueDate: d.dueDate ? new Date(d.dueDate) : null,
    createdByUserId: session.userId,
    responsibleUserId: d.responsibleUserId === undefined ? session.userId : d.responsibleUserId,
    paymentInfo: d.paymentInfo ?? null,
  });
  return Response.json({ invoice }, { status: 201 });
});
