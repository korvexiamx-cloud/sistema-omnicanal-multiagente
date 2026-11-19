"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ContactDto } from "@/lib/types";
import { formatPhone } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Fusión MANUAL. El contacto que se abre aquí es el DUPLICADO (el que se va);
 * la persona busca y elige a cuál conservar, y confirma viendo los dos.
 * Solo se ofrecen contactos del mismo canal.
 */
export function MergeDialog({
  duplicate,
  onClose,
  onMerged,
}: {
  duplicate: ContactDto;
  onClose: () => void;
  onMerged: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ContactDto[]>([]);
  const [primary, setPrimary] = useState<ContactDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      void (async () => {
        const params = new URLSearchParams({ channel: duplicate.channel ?? "whatsapp" });
        if (query.trim()) params.set("q", query.trim());
        const res = await fetch(`/api/contacts?${params}`).catch(() => null);
        if (!res?.ok) return;
        const data = (await res.json()) as { contacts: ContactDto[] };
        setResults(data.contacts.filter((c) => c.id !== duplicate.id).slice(0, 30));
      })();
    }, 250);
    return () => clearTimeout(t);
  }, [query, duplicate.id, duplicate.channel]);

  async function confirmMerge() {
    if (!primary) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/contacts/${primary.id}/merge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ duplicateId: duplicate.id }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo fusionar. Inténtalo de nuevo.");
      return;
    }
    onMerged();
  }

  const label = (c: ContactDto) => c.name ?? "Sin nombre";
  const detail = (c: ContactDto) => (c.phone ? formatPhone(c.phone) : (c.externalId ?? ""));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold">Fusionar contacto</h3>
            <p className="mt-1 text-xs text-text-3">
              «{label(duplicate)}» se absorberá en el contacto que elijas y se eliminará.
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="text-text-3 hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!primary ? (
          <>
            <Input
              autoFocus
              className="mt-4"
              placeholder="Busca el contacto que se conserva…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <ul className="mt-2 max-h-64 divide-y overflow-y-auto rounded-md border">
              {results.length === 0 && (
                <li className="px-3 py-3 text-xs text-text-3">Sin resultados del mismo canal.</li>
              )}
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => setPrimary(c)}
                    className="flex w-full flex-col px-3 py-2 text-left hover:bg-accent"
                  >
                    <span className="text-[13.5px] font-medium">{label(c)}</span>
                    <span className="text-xs text-text-3">
                      {detail(c)}
                      {c.stageName ? ` · ${c.stageName}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="mt-4 space-y-3 text-[13px]">
            <div className="rounded-md border bg-subtle px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-text-3">Se conserva</p>
              <p className="font-medium">{label(primary)}</p>
              <p className="text-xs text-text-3">{detail(primary)}</p>
            </div>
            <div className="rounded-md border border-danger-soft bg-danger-tint px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-danger-text">Se elimina</p>
              <p className="font-medium">{label(duplicate)}</p>
              <p className="text-xs text-text-3">{detail(duplicate)}</p>
            </div>
            <p className="text-xs text-text-3">
              Sus mensajes, etiquetas, tareas y citas pasan al contacto que se conserva. Si ambos
              tienen lead, se queda el del contacto conservado. No se puede deshacer.
            </p>
            {error && <p className="text-xs text-danger-text">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setPrimary(null)} disabled={busy}>
                Elegir otro
              </Button>
              <Button size="sm" onClick={() => void confirmMerge()} disabled={busy}>
                {busy ? "Fusionando…" : "Fusionar"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
