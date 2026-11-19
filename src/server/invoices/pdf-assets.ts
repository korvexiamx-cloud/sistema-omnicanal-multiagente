import type { InvoiceDto } from "@/lib/invoice";
import type { InvoicePdfAssets } from "@/lib/invoice-pdf";
import type { PdfJpeg } from "@/lib/pdf-lite";
import { readInvoiceImage, toDocumentJpeg } from "@/server/invoices/images";
import { catalogPrimaryImage } from "@/server/invoices/product-image";
import { getProfile } from "@/server/invoices/service";
import { readMediaFile } from "@/server/whatsapp/media";

/**
 * Las imágenes del PDF de un documento: logotipo de la marca, foto de cada concepto que viene del Catálogo y las fotos
 * del documento. Todas pasan a JPEG chico para que el PDF pese poco. Una imagen que no se puede leer simplemente no
 * sale: el PDF nunca falla por una foto.
 */
export async function loadInvoicePdfAssets(organizationId: string, inv: InvoiceDto): Promise<InvoicePdfAssets> {
  const jpeg = async (read: () => Promise<Buffer | null>, side: number): Promise<PdfJpeg | null> => {
    try {
      const raw = await read();
      if (!raw) return null;
      const out = await toDocumentJpeg(raw, side);
      return { jpeg: out.data, width: out.width, height: out.height };
    } catch {
      return null;
    }
  };

  const logo = await jpeg(async () => {
    const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/i.exec((await getProfile(organizationId)).logoDataUrl ?? "");
    return m ? Buffer.from(m[1]!, "base64") : null;
  }, 360);

  const byProduct = new Map<string, Promise<PdfJpeg | null>>();
  const items = await Promise.all(
    inv.items.map((it) => {
      const id = it.catalogItemId;
      if (!id) return Promise.resolve(null);
      let p = byProduct.get(id);
      if (!p) {
        p = jpeg(async () => {
          const img = await catalogPrimaryImage(organizationId, id);
          return img ? readMediaFile(organizationId, img.assetId) : null;
        }, 240);
        byProduct.set(id, p);
      }
      return p;
    })
  );

  const images = (
    await Promise.all(inv.images.map((i) => jpeg(() => readInvoiceImage(organizationId, i.assetId), 1000)))
  ).filter((p): p is PdfJpeg => p !== null);

  return { logo, items, images };
}
