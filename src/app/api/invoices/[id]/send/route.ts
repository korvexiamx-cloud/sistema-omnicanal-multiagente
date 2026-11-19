import { apiError, withCapability } from "@/lib/api";
import { listInvoices } from "@/server/invoices/service";
import { sendInvoiceToChat } from "@/server/invoices/send";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Manda el documento al chat del cliente (el canal de su conversación más reciente). */
export const POST = withCapability("invoices", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  // Cuerpo opcional: {"format":"pdf"} manda el documento como archivo; sin cuerpo, como mensaje de texto.
  const raw = (await req.json().catch(() => null)) as { format?: unknown } | null;
  const format = raw?.format === "pdf" ? "pdf" : "text";
  const invoice = (await listInvoices(session.organizationId)).find((i) => i.id === id) ?? null;
  const res = await sendInvoiceToChat({
    organizationId: session.organizationId,
    invoice,
    userId: session.userId,
    format,
  });
  if (res.ok) return Response.json({ sent: true, channel: res.channel });
  switch (res.error) {
    case "not_found":
      return apiError(404, "not_found", "Documento no encontrado");
    case "cancelled":
      return apiError(409, "cancelled", "Un documento cancelado no se manda al cliente");
    case "no_contact":
      return apiError(
        409,
        "no_contact",
        "No encontré al contacto de este documento. Emítelo eligiendo al cliente de tu lista de contactos."
      );
    case "no_conversation":
      return apiError(409, "no_conversation", "Este cliente aún no tiene una conversación para mandarle el documento.");
    case "send_failed":
      return apiError(
        res.sendCode === "window_closed" || res.sendCode === "sandbox_violation" || res.sendCode === "contact_blocked" ? 409 : 502,
        res.sendCode ?? "send_failed",
        res.detail ?? "No se pudo mandar el documento."
      );
  }
});
