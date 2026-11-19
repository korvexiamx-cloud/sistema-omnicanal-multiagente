import { cn } from "@/lib/utils";

const VARIABLE_SPLIT = /(\{\{\s*\d+\s*\}\})/g;

/**
 * Burbuja de WhatsApp con el cuerpo de una plantilla y sus variables ya sustituidas por sus valores de ejemplo (las que
 * no tienen valor se ven como `{{n}}`, resaltadas). La usan Plantillas (crear y revisar) y Envíos masivos, para que se
 * vea el mensaje tal como lo recibirá el cliente ANTES de mandarlo.
 */
export function TemplateBubble({
  body,
  examples = {},
  title = "Así se verá",
  caption,
  emptyText = "Escribe el cuerpo y aquí verás el mensaje tal como lo recibirá tu cliente.",
  note = "Las partes resaltadas son variables: se reemplazan por el dato real de cada cliente al enviar.",
}: {
  body: string;
  examples?: Record<number, string>;
  title?: string;
  /** Texto chico a la derecha del título (p. ej. el nombre de la plantilla). */
  caption?: string;
  emptyText?: string;
  /** Pie aclaratorio; `null` lo quita. */
  note?: string | null;
}) {
  const parts = body.split(VARIABLE_SPLIT);
  const hasVariables = parts.some((p) => /^\{\{\s*\d+\s*\}\}$/.test(p));
  return (
    <div className="rounded-xl border border-border-strong bg-subtle p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-text-3">{title}</span>
        {caption && <span className="truncate font-mono text-xs text-text-3">{caption}</span>}
      </div>
      <div className="rounded-lg bg-secondary p-3">
        <div className="relative max-w-[92%] rounded-lg rounded-tl-none border border-border-strong bg-card px-3 pb-1.5 pt-2 text-[13.5px] leading-[1.45] text-foreground shadow-sm">
          {body.trim() ? (
            <p className="whitespace-pre-wrap break-words">
              {parts.map((part, idx) => {
                const m = part.match(/^\{\{\s*(\d+)\s*\}\}$/);
                if (!m) return <span key={idx}>{part}</span>;
                const n = Number(m[1]);
                const value = examples[n]?.trim();
                return (
                  <span
                    key={idx}
                    className={cn(
                      "rounded px-0.5",
                      value ? "bg-brand-tint font-medium text-brand-text" : "bg-warning-tint text-warning-text"
                    )}
                  >
                    {value || `{{${n}}}`}
                  </span>
                );
              })}
            </p>
          ) : (
            <p className="text-text-3">{emptyText}</p>
          )}
          <p className="mt-1 text-right text-xs text-text-3">12:00 p. m.</p>
        </div>
      </div>
      {note && hasVariables && <p className="mt-2 text-xs text-text-3">{note}</p>}
    </div>
  );
}
