"use client";

import { createContext, useContext } from "react";

/**
 * Lo que el rol de la persona puede hacer y ver, para deshabilitar botones,
 * ocultar pestañas y avisar con claridad. NO es seguridad: cada acción y cada
 * página se vuelven a comprobar en el servidor (`withCapability`, `withPage`,
 * `requirePage`); esto solo evita ofrecer lo que será rechazado.
 */
type Value = { capabilities: ReadonlySet<string>; pages: ReadonlySet<string> };
const Ctx = createContext<Value | null>(null);

export function PermissionsProvider({
  capabilities,
  pages = [],
  children,
}: {
  capabilities: string[];
  pages?: string[];
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={{ capabilities: new Set(capabilities), pages: new Set(pages) }}>{children}</Ctx.Provider>;
}

/** Sin proveedor (p. ej. pruebas) se asume permitido: el servidor decide. */
export function useCan(capability: string): boolean {
  const v = useContext(Ctx);
  return v ? v.capabilities.has(capability) : true;
}

/** ¿Su rol ve esta página? (para pestañas y enlaces) */
export function useCanSee(page: string): boolean {
  const v = useContext(Ctx);
  return v ? v.pages.has(page) : true;
}
