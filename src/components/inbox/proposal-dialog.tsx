"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { parseMoneyToCents } from "@/lib/money";
import { DEFAULT_PROPOSAL, type ProposalTemplate } from "@/lib/proposal";

type Loaded = {
  template: ProposalTemplate;
  leadAmountCents: number | null;
  leadCurrency: string | null;
  canSaveTemplate: boolean;
};

/**
 * Propuesta formal: se abre con la plantilla guardada del negocio (un clic
 * para mandarla) y deja ajustar precio y condiciones por cliente antes de
 * descargar o enviar el PDF por la conversación.
 */
export function ProposalDialog({
  conversationId,
  onClose,
  onSent,
}: {
  conversationId: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [t, setT] = useState<ProposalTemplate>(DEFAULT_PROPOSAL);
  const [includesText, setIncludesText] = useState("");
  const [amountText, setAmountText] = useState("");
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [busy, setBusy] = useState<"download" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch(`/api/conversations/${conversationId}/proposal`).catch(() => null);
      if (!res?.ok) {
        setError("No se pudo cargar la plantilla.");
        return;
      }
      const data = (await res.json()) as Loaded;
      setLoaded(data);
      // El monto capturado en el lead gana sobre el de la plantilla: es el de ESTE cliente.
      const amount = data.leadAmountCents ?? data.template.amountCents;
      setT({ ...data.template, amountCents: amount });
      setIncludesText(data.template.includes.join("\n"));
      setAmountText(amount !== null ? String(amount / 100) : "");
    })();
  }, [conversationId]);

  function current(): ProposalTemplate {
    const cents = amountText.trim() ? parseMoneyToCents(amountText) : null;
    return {
      ...t,
      amountCents: cents,
      includes: includesText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    };
  }

  async function run(mode: "download" | "send") {
    setBusy(mode);
    setError(null);
    const res = await fetch(`/api/conversations/${conversationId}/proposal`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        template: current(),
        mode,
        saveAsTemplate: saveAsTemplate && loaded?.canSaveTemplate ? true : undefined,
      }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo completar. Revisa los datos e inténtalo de nuevo.");
      return;
    }
    if (mode === "download") {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "propuesta.pdf";
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    onSent();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border bg-background p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold">Propuesta formal</h3>
            <p className="mt-1 text-xs text-text-3">
              Se genera en PDF y se manda por esta conversación.
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="text-text-3 hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!loaded ? (
          <p className="mt-6 text-[13px] text-text-3">{error ?? "Cargando…"}</p>
        ) : (
          <div className="mt-4 space-y-3 text-[13px]">
            <label className="block">
              <span className="text-xs text-text-3">Título</span>
              <Input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-xs text-text-3">Introducción</span>
              <Textarea rows={2} value={t.intro} onChange={(e) => setT({ ...t, intro: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-xs text-text-3">Qué incluye (una línea por punto)</span>
              <Textarea rows={5} value={includesText} onChange={(e) => setIncludesText(e.target.value)} />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-1 block">
                <span className="text-xs text-text-3">Precio</span>
                <Input
                  inputMode="decimal"
                  placeholder="a convenir"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                />
              </label>
              <label className="block">
                <span className="text-xs text-text-3">Periodo</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-[13px]"
                  value={t.cycle}
                  onChange={(e) => setT({ ...t, cycle: e.target.value as ProposalTemplate["cycle"] })}
                >
                  <option value="mensual">Mensual</option>
                  <option value="anual">Anual</option>
                  <option value="unico">Pago único</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-text-3">IVA</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-[13px]"
                  value={t.vat}
                  onChange={(e) => setT({ ...t, vat: e.target.value as ProposalTemplate["vat"] })}
                >
                  <option value="ninguno">No indicar</option>
                  <option value="mas_iva">+ IVA</option>
                  <option value="incluido">IVA incluido</option>
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-xs text-text-3">
                Condiciones (cancelación, límites, forma de pago… opcional)
              </span>
              <Textarea
                rows={3}
                value={t.conditions}
                onChange={(e) => setT({ ...t, conditions: e.target.value })}
              />
            </label>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={t.includeExport}
                  onChange={(e) => setT({ ...t, includeExport: e.target.checked })}
                />
                Exportación de datos
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={t.includePrivacy}
                  onChange={(e) => setT({ ...t, includePrivacy: e.target.checked })}
                />
                Privacidad y seguridad
              </label>
              {loaded.canSaveTemplate && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={saveAsTemplate}
                    onChange={(e) => setSaveAsTemplate(e.target.checked)}
                  />
                  Guardar como plantilla
                </label>
              )}
            </div>
            {error && <p className="text-xs text-danger-text">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void run("download")}>
                {busy === "download" ? "Generando…" : "Descargar PDF"}
              </Button>
              <Button size="sm" disabled={busy !== null} onClick={() => void run("send")}>
                {busy === "send" ? "Enviando…" : "Enviar al cliente"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
