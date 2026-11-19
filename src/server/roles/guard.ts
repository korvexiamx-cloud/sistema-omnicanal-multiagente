import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { PAGES, type Access, type PageId } from "@/lib/permissions";
import { getAccess } from "@/server/roles/service";

/**
 * Primera página a la que sí tiene acceso (para redirigir cuando abre por URL
 * una que su rol no ve). Orden: el del catálogo (Bandeja antes que Ajustes…).
 */
function firstAllowedHref(access: Access): string {
  const order: PageId[] = ["inbox", "dashboard", "atiendelo", "contacts", "pipeline", "tasks", "bookings", "team-chat", "profile"];
  for (const id of order) {
    if (access.pages.has(id)) return PAGES.find((p) => p.id === id)!.hrefs[0]!;
  }
  const any = PAGES.find((p) => access.pages.has(p.id));
  return any ? any.hrefs[0]! : "/profile";
}

/**
 * Guardia de PÁGINA (servidor): lo oculto no aparece en el menú y tampoco se
 * abre por URL. Se llama al inicio de cada page.tsx — los layouts no se
 * vuelven a ejecutar en una navegación del cliente, las páginas sí.
 */
export async function requirePage(page: PageId): Promise<Access | null> {
  const session = await getSessionOrNull();
  if (!session) return null; // el layout de (app) ya redirige al login
  const access = await getAccess(session);
  if (!access.pages.has(page)) {
    const target = firstAllowedHref(access);
    redirect(target);
  }
  return access;
}
