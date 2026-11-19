import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { SIDEBAR_LOGO_ASSET } from "@/lib/favicon";
import { getBranding } from "@/server/branding";
import { getMemberPhoto } from "@/server/team/photos";
import { readMediaFile } from "@/server/whatsapp/media";

/**
 * Imagen del negocio y foto de perfil de quien escribe, para que el operador sepa con quién habla. Solo se sirven al administrador
 * (súper-admin) y solo imágenes de verdad (PNG/JPG/WebP): nada que el navegador interprete.
 */

type Img = { mime: string; data: Buffer };
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

function fromDataUrl(url: string | null | undefined): Img | null {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(url ?? "");
  if (!m || !IMAGE_MIMES.has(m[1]!)) return null;
  return { mime: m[1]!, data: Buffer.from(m[2]!, "base64") };
}

/** Logo del negocio: el del menú (Marca) → el del Facturador → el que quedó en la organización. */
export async function getOrganizationImage(organizationId: string): Promise<Img | null> {
  const branding = await getBranding(organizationId).catch(() => null);
  if (branding?.sidebarLogo && IMAGE_MIMES.has(branding.sidebarLogo.mime)) {
    try {
      return { mime: branding.sidebarLogo.mime, data: await readMediaFile(organizationId, SIDEBAR_LOGO_ASSET) };
    } catch {
      // archivo perdido: se prueba con la siguiente fuente
    }
  }
  const db = getDb();
  const [inv] = await db
    .select({ logo: schema.invoiceProfile.logoDataUrl })
    .from(schema.invoiceProfile)
    .where(scoped(schema.invoiceProfile.organizationId, organizationId))
    .limit(1);
  const fromInvoice = fromDataUrl(inv?.logo);
  if (fromInvoice) return fromInvoice;
  const [org] = await db.select({ logo: schema.organization.logo }).from(schema.organization).where(eq(schema.organization.id, organizationId)).limit(1);
  return fromDataUrl(org?.logo);
}

/** Foto de perfil de alguien DEL negocio: la de su perfil de equipo → la de su cuenta. */
export async function getUserImage(organizationId: string, userId: string): Promise<Img | null> {
  const photo = fromDataUrl(await getMemberPhoto(organizationId, userId));
  if (photo) return photo;
  // La cuenta solo cuenta si pertenece a este negocio (nunca la foto de alguien de otra organización).
  const [row] = await getDb()
    .select({ image: schema.user.image })
    .from(schema.user)
    .innerJoin(schema.member, eq(schema.member.userId, schema.user.id))
    .where(scoped(schema.member.organizationId, organizationId, eq(schema.user.id, userId)))
    .limit(1);
  return fromDataUrl(row?.image);
}

export function imageResponse(img: Img | null): Response {
  if (!img) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      "content-type": img.mime,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      "cache-control": "private, max-age=300",
    },
  });
}
