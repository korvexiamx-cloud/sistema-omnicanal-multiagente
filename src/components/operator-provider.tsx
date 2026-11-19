"use client";

import { createContext, useContext, type ReactNode } from "react";
import { OPERATOR_DEFAULTS, toPublicOperator, type OperatorPublic } from "@/lib/operator";

const OperatorContext = createContext<OperatorPublic>(toPublicOperator(OPERATOR_DEFAULTS));

/** Pone el operador de la instancia (resuelto en el servidor) al alcance de todo componente de cliente. */
export function OperatorProvider({ operator, children }: { operator: OperatorPublic; children: ReactNode }) {
  return <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>;
}

/** `const { name } = useOperator()` → «el operador» (o el operador que traiga la instancia). */
export function useOperator(): OperatorPublic {
  return useContext(OperatorContext);
}

/**
 * Un texto de la interfaz que nombra al operador, pintado como UN solo nodo de texto (así el traductor del DOM lo
 * reconoce entero). `{operador}` = nombre completo; `{operadorCorto}` = forma corta.
 */
export function OperatorText({ text }: { text: string }) {
  const { name, shortName } = useOperator();
  return <>{text.replaceAll("{operadorCorto}", shortName).replaceAll("{operador}", name)}</>;
}
