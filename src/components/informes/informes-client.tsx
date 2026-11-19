"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useCan } from "@/components/permissions-provider";
import { ENTRY_STATUS_LABEL } from "@/lib/report-forms";
import { api } from "@/components/informes/api";
import { EntryForm } from "@/components/informes/entry-form";
import { TemplatesView } from "@/components/informes/templates-view";
import type { EntryDto, TemplateDto } from "@/server/reports/forms";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type View =
  | { kind: "list" }
  | { kind: "new"; template: TemplateDto }
  | { kind: "edit"; id: string }
  | { kind: "templates" };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });

/**
 * Informes (expedientes): formatos que el negocio diseña, informes que su gente llena y PDF para entregar.
 *
 * Con `utility` es una UTILIDAD del giro (un formato fijo de Informes): la misma pantalla pero fija en UN
 * formato — sin pestaña de formatos ni filtro por formato, y «Nuevo» abre directo ese formato.
 */
export function InformesClient({ utility }: { utility?: { templateId: string; label: string; description: string } } = {}) {
  const canFill = useCan("reports_fill");
  const [view, setView] = useState<View>({ kind: "list" });
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [canDesign, setCanDesign] = useState(false);
  const [entries, setEntries] = useState<EntryDto[] | null>(null);
  const [q, setQ] = useState("");
  const [templateFilter, setTemplateFilter] = useState(utility?.templateId ?? "");
  const [statusFilter, setStatusFilter] = useState("");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    const r = await api<{ templates: TemplateDto[]; canDesign: boolean }>("/api/informes/templates");
    if (r.ok) {
      setTemplates(r.data.templates);
      setCanDesign(r.data.canDesign);
    }
  }, []);

  const loadEntries = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (templateFilter) params.set("templateId", templateFilter);
    if (statusFilter) params.set("status", statusFilter);
    const r = await api<{ entries: EntryDto[] }>(`/api/informes/entries?${params.toString()}`);
    if (r.ok) setEntries(r.data.entries);
    else setError(r.message);
  }, [q, templateFilter, statusFilter]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    const t = setTimeout(() => void loadEntries(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadEntries, q]);

  async function remove(e: EntryDto) {
    if (!await confirmDialog(`¿Borrar el informe ${e.folio}? No se puede deshacer.`)) return;
    const r = await api<{ deleted: boolean }>(`/api/informes/entries/${e.id}`, { method: "DELETE" });
    if (!r.ok) return setError(r.message);
    void loadEntries();
  }

  const tab = view.kind === "templates" ? "templates" : "list";
  const activeTemplates = templates.filter((t) => t.active);
  const utilityTemplate = utility ? templates.find((t) => t.id === utility.templateId) ?? null : null;
  const newLabel = utility ? "Nuevo registro" : "Nuevo informe";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold tracking-tight">{utility?.label ?? "Informes"}</h1>
        {utility && <p className="basis-full text-sm text-text-3">{utility.description}</p>}
        {canDesign && !utility && (
          <div className="flex gap-1 rounded-full border p-1">
            {(
              [
                ["list", "Informes"],
                ["templates", "Formatos"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setView({ kind: k === "list" ? "list" : "templates" })}
                className={cn(
                  "rounded-full px-3.5 py-1 text-sm font-semibold",
                  tab === k ? "bg-brand text-brand-fg" : "text-text-2 hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {view.kind === "list" && (
          <>
            <Input className="w-56" placeholder="Buscar por título, formato o autor…" value={q} onChange={(e) => setQ(e.target.value)} />
            {!utility && (
              <Select className="w-52" value={templateFilter} onChange={(e) => setTemplateFilter(e.target.value)}>
                <option value="">Todos los formatos</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
            <Select className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Todos los estados</option>
              <option value="borrador">Borrador</option>
              <option value="final">Final</option>
            </Select>
          </>
        )}
        {view.kind === "list" && canFill && (
          <div className="relative ml-auto">
            <Button
              onClick={() => (utilityTemplate ? setView({ kind: "new", template: utilityTemplate }) : setPicking((p) => !p))}
              disabled={utility ? !utilityTemplate : activeTemplates.length === 0}
            >
              <Plus className="h-4 w-4" /> {newLabel}
            </Button>
            {picking && !utility && (
              <ul className="absolute right-0 z-20 mt-1 w-64 rounded-md border bg-card py-1 shadow-lg">
                {activeTemplates.map((t) => (
                  <li key={t.id}>
                    <button
                      className="block w-full px-3 py-2 text-left text-sm hover:bg-accent"
                      onClick={() => {
                        setPicking(false);
                        setView({ kind: "new", template: t });
                      }}
                    >
                      {t.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {view.kind === "new" && (
        <EntryForm
          mode="new"
          template={view.template}
          onBack={() => setView({ kind: "list" })}
          onSaved={() => void loadEntries()}
        />
      )}
      {view.kind === "edit" && (
        <EntryForm mode="edit" entryId={view.id} onBack={() => setView({ kind: "list" })} onSaved={() => void loadEntries()} />
      )}
      {view.kind === "templates" && <TemplatesView templates={templates} onChanged={() => void loadTemplates()} />}

      {view.kind === "list" && (
        <>
          {error && <p className="text-sm text-destructive">{error}</p>}

          {entries === null ? (
            <p className="text-sm text-text-3">Cargando…</p>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-text-3">
              {utility
                ? canFill
                  ? `Aún no hay registros. Usa «${newLabel}» para llenar el primero.`
                  : "Aún no hay registros."
                : templates.length === 0
                ? canDesign
                  ? "Primero crea un formato en la pestaña «Formatos» y luego llena tu primer informe."
                  : "Aún no hay formatos. Pide a quien administra el negocio que cree uno."
                : "Aún no hay informes. Usa «Nuevo informe» para llenar el primero."}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-text-3">
                    <th className="px-3 py-2.5">Folio</th>
                    <th className="px-3 py-2.5">Formato / título</th>
                    <th className="px-3 py-2.5">Contacto</th>
                    <th className="px-3 py-2.5">Elaboró</th>
                    <th className="px-3 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} className="border-b last:border-0 hover:bg-subtle">
                      <td className="px-3 py-2.5 font-mono text-xs">{e.folio}</td>
                      <td className="px-3 py-2.5">
                        <button className="text-left font-semibold hover:underline" onClick={() => setView({ kind: "edit", id: e.id })}>
                          {e.templateName}
                        </button>
                        {e.title && <p className="text-xs text-text-3">{e.title}</p>}
                      </td>
                      <td className="px-3 py-2.5">{e.contact?.name ?? <span className="text-text-3">—</span>}</td>
                      <td className="px-3 py-2.5">{e.authorName}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{fmt(e.createdAt)}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-semibold",
                            e.status === "final" ? "bg-success-tint text-success-text" : "bg-secondary text-text-2"
                          )}
                        >
                          {ENTRY_STATUS_LABEL[e.status]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <a
                            href={`/api/informes/entries/${e.id}/pdf`}
                            title="Descargar PDF"
                            aria-label={`Descargar PDF de ${e.folio}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-accent"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                          <Button variant="ghost" size="icon" aria-label={`Borrar ${e.folio}`} onClick={() => void remove(e)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
