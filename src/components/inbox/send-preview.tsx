"use client";

/**
 * Vista previa de lo que se va a mandar al cliente desde la Bandeja (catálogo, perfil, lugar). Pieza compartida por
 * `catalog-picker` y `share-picker`: la respuesta es la de `/api/.../preview` (el servidor la arma con las mismas
 * funciones del envío, así que lo que se ve es lo que sale).
 */
export type SendPreviewData = {
  text: string;
  files: { kind: "image" | "video"; url: string }[];
  notes: string[];
};

export function SendPreviewBubble({ preview, loading }: { preview: SendPreviewData | null; loading?: boolean }) {
  if (!preview) {
    return (
      <div className="rounded-md border border-dashed p-3 text-center text-sm text-text-3">
        {loading ? "Armando la vista previa…" : "No hay vista previa."}
      </div>
    );
  }
  const [first, ...rest] = preview.files;
  // Se pinta como el mensaje en el chat: burbuja angosta con la foto completa arriba, el texto y la hora.
  return (
    <div className={`space-y-1 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
      <p className="text-xs font-semibold uppercase tracking-wide text-text-3">Así lo verá el cliente</p>
      <div className="rounded-lg bg-secondary/60 p-2">
        <div className="w-full max-w-[290px] rounded-lg rounded-tl-none border bg-card p-1 text-[13px] leading-snug shadow-sm">
          {first && <PreviewFile file={first} className="block max-h-44 w-full" />}
          {rest.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {rest.map((f, i) => (
                <PreviewFile key={`${f.url}-${i}`} file={f} className="h-10 w-10" />
              ))}
            </div>
          )}
          <p className="whitespace-pre-wrap break-words px-1.5 pb-0.5 pt-1">{preview.text}</p>
          <p className="px-1.5 pb-0.5 text-right text-xs text-text-3">12:00 p. m.</p>
        </div>
      </div>
      {preview.notes.length > 0 && (
        <ul className="space-y-0.5 text-xs leading-tight text-amber-600 dark:text-amber-400">
          {preview.notes.map((n) => (
            <li key={n}>⚠ {n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PreviewFile({ file, className }: { file: SendPreviewData["files"][number]; className: string }) {
  if (file.kind === "video") {
    return <video src={file.url} controls preload="metadata" className={`${className} rounded-md bg-black object-contain`} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={file.url} alt="Vista previa del archivo" className={`${className} rounded-md bg-black/5 object-contain`} />;
}
