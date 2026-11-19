import { LEGAL_DOCS } from "@/lib/legal-docs";
import { getOperator } from "@/lib/operator";

/**
 * Avisos legales al pie de las pantallas de entrada (login y registro): se pueden leer antes de tener cuenta.
 * Se abren en una pestaña nueva en la web del operador de la instancia.
 */
export function LegalLinks() {
  const LEGAL_BASE = getOperator().siteUrl;
  return (
    <nav aria-label="Legal" className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-text-3">
      {LEGAL_DOCS.map((d) => (
        <a
          key={d.id}
          href={`${LEGAL_BASE}${d.path}`}
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-2 hover:text-foreground hover:underline"
        >
          {d.label}
        </a>
      ))}
    </nav>
  );
}
