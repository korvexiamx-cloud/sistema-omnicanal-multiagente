"use client";
import { useOperator } from "@/components/operator-provider";

import { useEffect, useRef, useState } from "react";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { useRouter } from "next/navigation";
import {
  ACCENT_PRESETS,
  DEFAULT_BRANDING,
  isValidHex,
  resolveAccentSet,
  type Branding,
} from "@/lib/branding";
import { CURRENCIES, DEFAULT_CURRENCY, type Currency } from "@/lib/money";
import { MAX_FAVICON_BYTES } from "@/lib/favicon";
import { shrinkImageToLimit } from "@/lib/client/resize-image";
import { cn } from "@/lib/utils";
import { useResolvedTheme } from "@/components/use-theme";
import { BrandLogo } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Tab = "general" | "colores" | "logo";

const TABS: { id: Tab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "colores", label: "Colores" },
  { id: "logo", label: "Logo" },
];

export function BrandingClient() {
  const { name: operatorName } = useOperator();
  const router = useRouter();
  const mode = useResolvedTheme();
  const [name, setName] = useState("");
  const [accent, setAccent] = useState<string>(DEFAULT_BRANDING.accent);
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarLogo, setSidebarLogo] = useState<Branding["sidebarLogo"]>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("general");

  useEffect(() => {
    fetch("/api/settings/branding")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { branding: Branding } | null) => {
        if (d) {
          setName(d.branding.name);
          setAccent(d.branding.accent);
          if (d.branding.currency) setCurrency(d.branding.currency);
          setSidebarLogo(d.branding.sidebarLogo ?? null);
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  async function uploadLogo(file: File) {
    setLogoBusy(true);
    setLogoError(null);
    // Se ve a 44px como mucho en el menú lateral: un logo grande (p. ej.
    // 2048×2048) se achica aquí antes de mandarlo, en vez de rechazarlo.
    const upload = await shrinkImageToLimit(file, MAX_FAVICON_BYTES).catch(() => file);
    const res = await fetch("/api/settings/branding/logo", {
      method: "PUT",
      headers: { "content-type": upload.type || file.type || "application/octet-stream" },
      body: upload,
    }).catch(() => null);
    setLogoBusy(false);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      setLogoError(b?.error?.message ?? "No se pudo subir el logo");
      return;
    }
    setSidebarLogo((await res.json()).sidebarLogo);
    router.refresh();
  }

  async function removeLogo() {
    setLogoBusy(true);
    await fetch("/api/settings/branding/logo", { method: "DELETE" }).catch(() => null);
    setLogoBusy(false);
    setSidebarLogo(null);
    router.refresh();
  }

  const isPreset = accent.toLowerCase() in ACCENT_PRESETS;
  // La vista previa muestra el acento tal como se verá en el tema activo: los
  // presets están pensados para fondo claro y en oscuro se aclaran.
  const previewSet = resolveAccentSet(accent, mode);

  // Autoguardado de nombre, color y moneda. Con el nombre vacío no se guarda (se queda el último válido).
  const lastValid = useRef<{ name: string; accent: string; currency: Currency } | null>(null);
  if (loaded && name.trim()) lastValid.current = { name: name.trim(), accent, currency };
  const { status, retry } = useAutosave({
    value: lastValid.current,
    ready: loaded && lastValid.current !== null,
    save: async (v) => {
      if (!v) return true;
      setError(null);
      const res = await fetch("/api/settings/branding", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(v),
      }).catch(() => null);
      if (!res?.ok) {
        const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(data?.error?.message ?? "No se pudo guardar");
        return false;
      }
      // Re-renderiza el árbol server (layout raíz inyecta el acento y el título)
      router.refresh();
      return true;
    },
    delay: 1000,
  });

  if (!loaded) return <p className="text-sm text-text-3">Cargando…</p>;

  return (
    <CollapsibleCard
      title="Marca del CRM"
    >
        <div className="-mt-2 flex gap-1 border-b" role="tablist" aria-label="Secciones de la marca">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
                tab === t.id
                  ? "border-brand text-brand-text"
                  : "border-transparent text-text-2 hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="space-y-5 pt-1">
          {tab === "general" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="brand-name">Nombre</Label>
                <Input
                  id="brand-name"
                  maxLength={30}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={operatorName}
                  className="max-w-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="brand-currency">Moneda del negocio</Label>
                <select
                  id="brand-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                  className="h-9 max-w-xs rounded-md border border-input bg-card px-2 text-sm"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {tab === "colores" && (
            <>
              <div className="space-y-2">
                <Label>Color de acento</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {Object.entries(ACCENT_PRESETS).map(([hex, preset]) => (
                    <button
                      key={hex}
                      onClick={() => setAccent(hex)}
                      title={preset.label}
                      aria-label={preset.label}
                      className={cn(
                        "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                        accent.toLowerCase() === hex
                          ? "border-text-2 bg-secondary"
                          : "border-border-strong hover:bg-accent"
                      )}
                    >
                      <span
                        className="h-4 w-4 rounded-full"
                        style={{ background: resolveAccentSet(hex, mode).accent }}
                      />
                      {preset.label}
                    </button>
                  ))}
                  <label
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      !isPreset ? "border-text-2 bg-secondary" : "border-border-strong hover:bg-accent"
                    )}
                  >
                    <input
                      type="color"
                      value={isValidHex(accent) ? accent : DEFAULT_BRANDING.accent}
                      onChange={(e) => setAccent(e.target.value)}
                      className="h-4 w-4 cursor-pointer appearance-none border-0 bg-transparent p-0"
                    />
                    Personalizado
                  </label>
                </div>
              </div>

              {/* Vista previa. Los tokens del acento se sobreescriben SOLO dentro
                  de esta caja, así la marca y el botón se pintan con el color que
                  se está eligiendo (aún sin guardar) y con los mismos componentes
                  que la barra lateral real. */}
              <div
                className="rounded-md border border-border-strong bg-brand-tint p-4"
                style={
                  {
                    "--accent": previewSet.accent,
                    "--accent-hover": previewSet.hover,
                    "--accent-soft": previewSet.soft,
                    "--accent-tint": previewSet.tint,
                    "--accent-text": previewSet.text,
                    "--accent-fg": previewSet.fg,
                  } as React.CSSProperties
                }
              >
                <div className="flex items-center gap-2.5">
                  <div className="min-w-0">
                    <BrandLogo branding={{ name: name.trim() || DEFAULT_BRANDING.name, sidebarLogo }} />
                    <span className="kicker mt-1.5 block">Sistema omnicanal</span>
                  </div>
                  <span className="flex-1" />
                  <span className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg shadow-sm">
                    Botón de ejemplo
                  </span>
                </div>
              </div>
            </>
          )}

          {tab === "logo" && (
            <div className="space-y-1.5">
              <Label htmlFor="brand-logo">Logo del menú lateral</Label>
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border bg-card">
                  <BrandLogo
                    branding={{ name: name.trim() || DEFAULT_BRANDING.name, sidebarLogo }}
                    className="h-10 w-10 rounded-[9px]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="brand-logo"
                    type="file"
                    accept="image/png,image/svg+xml,image/jpeg,image/webp,image/x-icon"
                    className="text-sm"
                    disabled={logoBusy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadLogo(f);
                      e.target.value = "";
                    }}
                  />
                  {sidebarLogo && (
                    <Button variant="outline" size="sm" disabled={logoBusy} onClick={() => void removeLogo()}>
                      Quitar logo
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">PNG, SVG, JPEG, WebP o ICO. Recomendado: cuadrada, 512×512 px.</p>
              {logoError && <p className="text-sm text-destructive">{logoError}</p>}
            </div>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
          {!name.trim() && <p className="text-xs text-warning-text">Escribe el nombre del negocio para guardar.</p>}
          <SaveIndicator status={status} onRetry={retry} />
        </div>
    </CollapsibleCard>
  );
}
