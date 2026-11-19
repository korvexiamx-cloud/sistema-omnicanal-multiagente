"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { TAG_COLORS, tagStyle, type TagDto } from "@/lib/tags";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Input } from "@/components/ui/input";
import { TagChip } from "./tag-chip";
import { TagBoard } from "./tag-board";
import { confirmDialog } from "@/components/ui/confirm-dialog";

function ColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (c: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Color">
      {TAG_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn(
            "h-6 w-6 rounded-full border-2 transition-transform hover:scale-110",
            value === c ? "border-foreground" : "border-transparent"
          )}
          style={{ background: tagStyle(c).dot }}
        />
      ))}
    </div>
  );
}

export function TagsClient() {
  const [tags, setTags] = useState<TagDto[] | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("blue");
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("blue");
  const [view, setView] = useState<"tablero" | "lista">("tablero");

  const refetch = useCallback(async () => {
    const res = await fetch("/api/tags").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { tags: TagDto[] };
    setTags(data.tags);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function errorOf(res: Response | null) {
    if (!res) return "No se pudo conectar";
    const b = await res.json().catch(() => null);
    return b?.error?.message ?? "No se pudo guardar";
  }

  async function create() {
    if (!name.trim()) return;
    setError(null);
    const res = await fetch("/api/tags", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), color }),
    }).catch(() => null);
    if (!res?.ok) return setError(await errorOf(res));
    setName("");
    void refetch();
  }

  async function saveEdit(id: string) {
    setError(null);
    const res = await fetch(`/api/tags/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: editName.trim(), color: editColor }),
    }).catch(() => null);
    if (!res?.ok) return setError(await errorOf(res));
    setEditingId(null);
    void refetch();
  }

  async function remove(t: TagDto) {
    const extra = t.contactCount
      ? ` Se quitará de ${t.contactCount} contacto${t.contactCount === 1 ? "" : "s"}.`
      : "";
    if (!await confirmDialog(`¿Eliminar la etiqueta «${t.name}»?${extra}`)) return;
    await fetch(`/api/tags/${t.id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  return (
    <div className="w-full p-4 lg:p-8">
      <div className="mb-4 flex items-start gap-3">
      <CollapsibleSection
        className="min-w-0 flex-1"
        title="Nueva etiqueta"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Input
            value={name}
            maxLength={40}
            placeholder="Ej. VIP, Mayorista, Pendiente de pago…"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
          <ColorPicker value={color} onChange={setColor} />
          <Button onClick={() => void create()} disabled={!name.trim()}>
            Crear
          </Button>
        </div>
        {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
      </CollapsibleSection>
        <div className="mt-2.5 inline-flex shrink-0 rounded-md border p-0.5" role="tablist" aria-label="Vista">
          {(["tablero", "lista"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "rounded px-3 py-1 text-xs font-semibold capitalize",
                view === v ? "bg-brand text-brand-fg" : "text-text-3 hover:text-foreground"
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === "tablero" && <TagBoard />}

      <section className={cn("rounded-md border bg-background", view === "tablero" && "hidden")}>
        {tags === null ? (
          <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
        ) : tags.length === 0 ? (
          <p className="p-6 text-center text-sm text-text-3">
            Todavía no tienes etiquetas. Crea la primera arriba.
          </p>
        ) : (
          <ul className="divide-y">
            {tags.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                {editingId === t.id ? (
                  <>
                    <Input
                      className="max-w-[14rem]"
                      value={editName}
                      maxLength={40}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void saveEdit(t.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                    <ColorPicker value={editColor} onChange={setEditColor} />
                    <Button size="sm" onClick={() => void saveEdit(t.id)}>
                      Guardar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <>
                    <TagChip tag={t} className="text-xs" />
                    <span className="text-xs text-text-3">
                      {t.contactCount} contacto{t.contactCount === 1 ? "" : "s"}
                    </span>
                    <span className="flex-1" />
                    <button
                      aria-label={`Editar ${t.name}`}
                      className="rounded p-1.5 text-text-3 hover:bg-accent hover:text-foreground"
                      onClick={() => {
                        setEditingId(t.id);
                        setEditName(t.name);
                        setEditColor(t.color);
                        setError(null);
                      }}
                    >
                      <Pencil className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                    <button
                      aria-label={`Eliminar ${t.name}`}
                      className="rounded p-1.5 text-text-3 hover:bg-accent hover:text-destructive"
                      onClick={() => void remove(t)}
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
