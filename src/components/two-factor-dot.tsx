"use client";

import { usePathname } from "next/navigation";
import { AlertDot } from "@/components/alert-dot";

/**
 * Aviso discreto de verificación en dos pasos: solo un punto rojo (el mismo de
 * los mensajes) junto a «Cuenta» en el menú, sin texto ni franja. Lo decide el
 * servidor (`twoFactorMissing`). En la pestaña de Seguridad se oculta: ahí ya
 * está el botón de activar.
 */
export function TwoFactorDot({ className }: { className?: string }) {
  const pathname = usePathname();
  if (pathname.startsWith("/profile/seguridad")) return null;
  return <AlertDot label="Activa la verificación en dos pasos" className={className} />;
}
