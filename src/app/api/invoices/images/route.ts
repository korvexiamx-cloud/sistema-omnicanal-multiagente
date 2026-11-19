import { apiError, withCapability } from "@/lib/api";
import { InvoiceImageError, saveInvoiceImage } from "@/server/invoices/images";

export const dynamic = "force-dynamic";

/**
 * Sube UNA foto para un documento (cuerpo crudo, sin multipart). Se reduce a JPEG y devuelve su id, que el formulario
 * manda después en `images` al emitir el documento. Una foto que no se llega a usar queda sin referencia (pesa poco).
 */
export const POST = withCapability("invoices", async (session, req: Request) => {
  const data = Buffer.from(await req.arrayBuffer());
  try {
    const image = await saveInvoiceImage(session.organizationId, data);
    return Response.json({ image: { assetId: image.assetId } }, { status: 201 });
  } catch (err) {
    if (err instanceof InvoiceImageError) return apiError(422, "invalid_image", err.message);
    throw err;
  }
});
