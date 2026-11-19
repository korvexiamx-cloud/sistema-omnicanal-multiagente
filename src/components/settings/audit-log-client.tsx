"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import {
  AUDIT_CATEGORY_LABEL,
  actionCategory,
  actionLabel,
  detailParts,
  entityTypeLabel,
  type AuditCategory,
} from "@/lib/audit-format";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type AuditEntry = {
  id: string;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

/**
 * Bitácora de acciones sensibles (quién hizo qué, a quién y cuándo): roles, contactos bloqueados o unidos, conexión de
 * canales, pagos manuales, artículos eliminados, la IA encendida o apagada en un chat y el servicio pausado. Se puede
 * filtrar por tipo y fechas y exportar a CSV (con los mismos filtros). No es un log de todo lo que pasa en el CRM.
 */
export function AuditLogClient() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<AuditCategory | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (category) p.set("category", category);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    return p.toString();
  }, [category, from, to]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/settings/audit-log${query ? `?${query}` : ""}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return res.json() as Promise<{ entries: AuditEntry[] }>;
      })
      .then((data) => {
        if (!cancelled) setEntries(data.entries);
      })
      .catch(() => {
        if (!cancelled) setError("No se pudo cargar la bitácora.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((e) =>
      [e.actorName, e.actorEmail, actionLabel(e.action), e.entityLabel, ...detailParts(e.metadata).map((d) => d.value)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [entries, q]);

  return (
    <CollapsibleCard
      title="Bitácora de seguridad"
      description="Quién hizo qué, a quién y cuándo: roles, contactos, canales, pagos manuales, catálogo, la IA en los chats y el servicio pausado o reanudado por el proveedor."
    >
      <>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs text-text-3">
            Tipo
            <Select value={category} onChange={(e) => setCategory(e.target.value as AuditCategory | "")} aria-label="Tipo de acción">
              <option value="">Todas</option>
              {(Object.keys(AUDIT_CATEGORY_LABEL) as AuditCategory[]).map((c) => (
                <option key={c} value={c}>
                  {AUDIT_CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1 text-xs text-text-3">
            Desde
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" />
          </label>
          <label className="space-y-1 text-xs text-text-3">
            Hasta
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" />
          </label>
          <label className="min-w-[180px] flex-1 space-y-1 text-xs text-text-3">
            Buscar
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Persona, cliente, motivo…" aria-label="Buscar en la bitácora" />
          </label>
          <a
            href={`/api/settings/audit-log/export${query ? `?${query}` : ""}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors hover:bg-secondary"
          >
            <Download className="h-4 w-4" strokeWidth={1.7} />
            Exportar CSV
          </a>
        </div>
        {loading && <p className="text-sm text-text-2">Cargando…</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!loading && !error && shown.length === 0 && (
          <p className="text-sm text-text-2">{entries.length === 0 ? "Sin actividad registrada todavía." : "Sin resultados con esa búsqueda."}</p>
        )}
        {!loading && !error && shown.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-text-2">
                  <th className="py-2 pr-4 font-medium">Cuándo</th>
                  <th className="py-2 pr-4 font-medium">Quién</th>
                  <th className="py-2 pr-4 font-medium">Acción</th>
                  <th className="py-2 pr-4 font-medium">Sobre</th>
                  <th className="py-2 font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => {
                  const cat = actionCategory(e.action);
                  const parts = detailParts(e.metadata);
                  return (
                    <tr key={e.id} className="border-b align-top last:border-0">
                      <td className="whitespace-nowrap py-2 pr-4 text-text-2">{new Date(e.createdAt).toLocaleString("es-MX")}</td>
                      <td className="py-2 pr-4">
                        {e.actorName || e.actorEmail ? (
                          <>
                            <span className="block">{e.actorName ?? e.actorEmail}</span>
                            {e.actorName && e.actorEmail && <span className="block text-xs text-text-3">{e.actorEmail}</span>}
                          </>
                        ) : (
                          "Sistema"
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        <span className="block">{actionLabel(e.action)}</span>
                        {cat && <span className="block text-xs text-text-3">{AUDIT_CATEGORY_LABEL[cat]}</span>}
                      </td>
                      <td className="py-2 pr-4">
                        {e.entityLabel ? (
                          <>
                            <span className="block">{e.entityLabel}</span>
                            <span className="block text-xs text-text-3">{entityTypeLabel(e.entityType)}</span>
                          </>
                        ) : (
                          <span className="text-text-3">{entityTypeLabel(e.entityType)}</span>
                        )}
                      </td>
                      <td className="py-2 text-text-2">
                        {parts.length === 0
                          ? "—"
                          : parts.map((p) => (
                              <span key={p.label} className="block">
                                <span className="text-text-3">{p.label}:</span> {p.value}
                              </span>
                            ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>
    </CollapsibleCard>
  );
}
