"use client";

import { useMemo, useState } from "react";
import { Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toolDefaults, UTILITY_TOOLS, type ToolId, type ToolValues } from "@/lib/utility-tools";

/**
 * Pantalla genérica de una calculadora de Utilidades: dibuja sus entradas, calcula en el navegador cada vez que
 * cambian y muestra el resultado. No guarda nada (son cuentas rápidas para cotizar o resolver una duda).
 */
export function UtilityToolView({
  toolId,
  title,
  description,
}: {
  toolId: ToolId;
  title: string;
  description: string;
}) {
  const tool = UTILITY_TOOLS[toolId];
  // Se guardan como texto para poder borrar y reescribir un número sin que el campo salte.
  const [raw, setRaw] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(toolDefaults(tool)).map(([k, v]) => [k, String(v)]))
  );
  const [copied, setCopied] = useState(false);

  const values: ToolValues = useMemo(() => {
    const out: ToolValues = {};
    for (const input of tool.inputs) {
      const r = raw[input.id] ?? "";
      out[input.id] = input.kind === "select" ? r : Number(r.replace(",", ".")) || 0;
    }
    return out;
  }, [raw, tool]);

  const results = useMemo(() => tool.compute(values), [tool, values]);

  function copy() {
    const text = [title, ...results.map((r) => `${r.label}: ${r.value}`)].join("\n");
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-text-3">{description}</p>
      </div>

      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3 2xl:grid-cols-4">
        {tool.inputs.map((input) => (
          <label key={input.id} className="block space-y-1.5 text-sm font-medium">
            <span>
              {input.label}
              {input.kind === "number" && input.unit ? <span className="font-normal text-text-3"> ({input.unit})</span> : null}
            </span>
            {input.kind === "select" ? (
              <Select value={raw[input.id] ?? ""} onChange={(e) => setRaw((r) => ({ ...r, [input.id]: e.target.value }))}>
                {input.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                inputMode="decimal"
                value={raw[input.id] ?? ""}
                onChange={(e) => setRaw((r) => ({ ...r, [input.id]: e.target.value.replace(/[^\d.,]/g, "") }))}
              />
            )}
            {input.help && <span className="block text-xs font-normal text-text-3">{input.help}</span>}
          </label>
        ))}
      </div>

      <div className="rounded-xl border bg-subtle p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-brand-text">Resultado</h2>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setRaw(Object.fromEntries(Object.entries(toolDefaults(tool)).map(([k, v]) => [k, String(v)])))
              }
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restablecer
            </Button>
            <Button variant="outline" size="sm" onClick={copy}>
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Copiado ✓" : "Copiar"}
            </Button>
          </div>
        </div>
        <dl className="divide-y">
          {results.map((r) => (
            <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
              <dt className="text-sm text-text-2">{r.label}</dt>
              <dd className={r.strong ? "text-base font-extrabold" : "text-sm font-semibold"}>
                {r.value}
                {r.hint && <span className="ml-2 text-xs font-normal text-text-3">{r.hint}</span>}
              </dd>
            </div>
          ))}
        </dl>
        {tool.note && <p className="mt-3 text-xs text-text-3">{tool.note}</p>}
      </div>
    </div>
  );
}
