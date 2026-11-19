"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Settings = {
  enabled: boolean;
  title: string;
  welcome: string;
  color: string;
  position: "right" | "left";
  askName: boolean;
  allowedOrigins: string[];
  siteKey: string;
  snippet: string;
};

type SaveState = "idle" | "saving" | "saved" | "error";

/** Chat web: código para pegar, aspecto y páginas permitidas. Todo se guarda solo al escribir. */
export function WebchatClient() {
  const [form, setForm] = useState<Settings | null>(null);
  const [origins, setOrigins] = useState("");
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // `true` solo cuando el usuario cambió algo: la carga inicial no dispara un guardado.
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/webchat").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { settings: Settings };
    setForm(data.settings);
    setOrigins(data.settings.allowedOrigins.join("\n"));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (f: Settings, originsText: string) => {
    if (!f.title.trim()) return; // un título vacío no se guarda: espera a que escriba algo
    setState("saving");
    setError(null);
    const res = await fetch("/api/settings/webchat", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        enabled: f.enabled,
        title: f.title,
        welcome: f.welcome,
        color: f.color,
        position: f.position,
        askName: f.askName,
        allowedOrigins: originsText,
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo guardar");
      setState("error");
      return;
    }
    setState("saved");
  }, []);

  // Autoguardado: medio segundo después del último cambio.
  useEffect(() => {
    if (!form || !dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(form, origins), 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [form, origins, save]);

  if (!form) return null;

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    dirty.current = true;
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(form!.snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* el navegador no dejó copiar: el código está a la vista para seleccionarlo */
    }
  }

  const status =
    state === "saving" ? "Guardando…" : state === "saved" ? "Guardado" : state === "error" ? "Sin guardar" : null;

  return (
    <div className="space-y-6">
      <CollapsibleCard title="Código para tu página web" summary={form.enabled ? "Encendido" : "Apagado"}>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pega este código en tu página justo antes de cerrar la etiqueta &lt;/body&gt;. En WordPress, Wix, Shopify o
            Webflow va en «código personalizado / pie de página». El botón del chat aparece solo y usa el logo de tu
            negocio (el de Negocio → Marca).
          </p>
          <pre className="overflow-x-auto rounded-md border bg-muted p-3 text-xs">{form.snippet}</pre>
          <Button variant="outline" onClick={copySnippet}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copiado" : "Copiar código"}
          </Button>
        </div>
      </CollapsibleCard>

      <CollapsibleCard title="Aspecto y mensajes" summary={status}>
        <div className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
            Chat encendido (apagado, el botón deja de aparecer en tu página)
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="wc-title">Título de la ventana</Label>
            <Input id="wc-title" maxLength={60} value={form.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wc-welcome">Mensaje de bienvenida</Label>
            <Textarea
              id="wc-welcome"
              maxLength={300}
              rows={2}
              value={form.welcome}
              onChange={(e) => set("welcome", e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-end gap-6">
            <div className="space-y-1.5">
              <Label htmlFor="wc-color">Color</Label>
              <input
                id="wc-color"
                type="color"
                value={form.color}
                onChange={(e) => set("color", e.target.value)}
                className="h-9 w-16 cursor-pointer rounded border bg-transparent"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wc-pos">Posición del botón</Label>
              <select
                id="wc-pos"
                value={form.position}
                onChange={(e) => set("position", e.target.value as "right" | "left")}
                className="h-9 rounded-md border bg-transparent px-2 text-sm"
              >
                <option value="right">Abajo a la derecha</option>
                <option value="left">Abajo a la izquierda</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.askName} onChange={(e) => set("askName", e.target.checked)} />
            Pedir el nombre al visitante (opcional para él)
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="Páginas donde puede aparecer"
        summary={form.allowedOrigins.length === 0 && !origins.trim() ? "Cualquier página" : undefined}
      >
        <div className="space-y-1.5">
          <Label htmlFor="wc-origins">Una dirección por línea</Label>
          <Textarea
            id="wc-origins"
            rows={3}
            value={origins}
            onChange={(e) => {
              dirty.current = true;
              setOrigins(e.target.value);
            }}
            placeholder={"https://tusitio.com\nhttps://www.tusitio.com"}
          />
          <p className="text-xs text-muted-foreground">
            Déjalo vacío para permitirlo en cualquier página. Con direcciones, el chat solo funciona en esas.
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </CollapsibleCard>
    </div>
  );
}
