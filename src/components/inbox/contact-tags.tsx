"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Plus, X } from "lucide-react";
import { TAG_COLORS, tagStyle, type TagDto, type TagLite } from "@/lib/tags";
import { TagChip } from "@/components/tags/tag-chip";

/**
 * Etiquetas de un contacto en los detalles de la conversación: las puestas
 * (con ×) y un selector para agregar de las existentes o crear una al vuelo.
 */
export function ContactTags({
  contactId,
  refreshKey = 0,
  onChanged,
}: {
  contactId: string;
  refreshKey?: number;
  onChanged?: () => void;
}) {
  const [all, setAll] = useState<TagDto[]>([]);
  const [mine, setMine] = useState<TagLite[]>([]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [a, m] = await Promise.all([
      fetch("/api/tags").then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/contacts/${contactId}/tags`).then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (a) setAll(a.tags);
    if (m) setMine(m.tags);
  }, [contactId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function save(ids: string[]) {
    const res = await fetch(`/api/contacts/${contactId}/tags`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tagIds: ids }),
    }).catch(() => null);
    if (!res?.ok) return;
    const b = (await res.json()) as { tags: TagLite[] };
    setMine(b.tags);
    onChanged?.();
  }

  function toggle(id: string) {
    const ids = mine.map((t) => t.id);
    void save(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  }

  async function createAndAdd() {
    const name = draft.trim();
    if (!name) return;
    setError(null);
    const color = TAG_COLORS[all.length % TAG_COLORS.length];
    const res = await fetch("/api/tags", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, color }),
    }).catch(() => null);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      setError(b?.error?.message ?? "No se pudo crear");
      return;
    }
    const b = (await res.json()) as { tag: TagDto };
    setAll((prev) => [...prev, b.tag]);
    setDraft("");
    await save([...mine.map((t) => t.id), b.tag.id]);
  }

  const q = draft.trim().toLowerCase();
  const options = all.filter((t) => !q || t.name.toLowerCase().includes(q));
  const exact = all.some((t) => t.name.toLowerCase() === q);

  return (
    <section className="border-b p-4" ref={boxRef}>
      <div className="mb-2 flex items-center justify-between">
        <p className="kicker">Etiquetas</p>
        <Link href="/comercial/etiquetas" className="text-xs text-text-3 hover:text-foreground hover:underline">
          Administrar
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {mine.map((t) => (
          <TagChip key={t.id} tag={t}>
            <button
              type="button"
              aria-label={`Quitar ${t.name}`}
              className="-mr-0.5 rounded-full p-0.5 hover:bg-black/10"
              onClick={() => toggle(t.id)}
            >
              <X className="h-3 w-3" strokeWidth={2.2} />
            </button>
          </TagChip>
        ))}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong px-2 py-0.5 text-xs font-semibold text-text-2 hover:border-brand hover:text-brand-text"
        >
          <Plus className="h-3 w-3" strokeWidth={2.2} /> Etiqueta
        </button>
      </div>

      {open && (
        <div className="mt-2 rounded-md border bg-background p-2 shadow-pop">
          <input
            autoFocus
            value={draft}
            maxLength={40}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const first = options[0];
                if (q && !exact && !first) void createAndAdd();
                else if (exact) {
                  const t = all.find((x) => x.name.toLowerCase() === q);
                  if (t && !mine.some((m) => m.id === t.id)) toggle(t.id);
                  setDraft("");
                } else if (first) {
                  toggle(first.id);
                  setDraft("");
                }
              }
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Buscar o crear etiqueta…"
            className="h-8 w-full rounded-md border border-border-strong bg-background px-2 text-sm"
          />
          <ul className="mt-1 max-h-44 overflow-y-auto">
            {options.map((t) => {
              const on = mine.some((m) => m.id === t.id);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => toggle(t.id)}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: tagStyle(t.color).dot }}
                    />
                    <span className="flex-1 truncate">{t.name}</span>
                    {on && <Check className="h-3.5 w-3.5 text-brand" strokeWidth={2.4} />}
                  </button>
                </li>
              );
            })}
            {q && !exact && (
              <li>
                <button
                  type="button"
                  onClick={() => void createAndAdd()}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] font-semibold text-brand-text hover:bg-accent"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.2} /> Crear «{draft.trim()}»
                </button>
              </li>
            )}
            {!q && all.length === 0 && (
              <li className="px-2 py-1.5 text-xs text-text-3">
                Escribe un nombre para crear tu primera etiqueta.
              </li>
            )}
          </ul>
          {error && <p className="px-2 pt-1 text-xs text-destructive">{error}</p>}
        </div>
      )}
    </section>
  );
}
