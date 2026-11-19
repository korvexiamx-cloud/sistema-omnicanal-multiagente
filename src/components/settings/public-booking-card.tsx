"use client";

import { useEffect, useState } from "react";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Label } from "@/components/ui/label";

type Dto = { exists: boolean; enabled: boolean; title: string; intro: string; url: string | null };

/**
 * Reserva en línea: el enlace público para que un cliente agende solo. Apagado de fábrica; al encenderlo se genera
 * un enlace secreto que se comparte (WhatsApp, Instagram, página web). «Cambiar enlace» invalida el anterior.
 */
export function PublicBookingCard() {
  const [dto, setDto] = useState<Dto | null>(null);
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  function apply(d: Dto) {
    setDto(d);
    setTitle(d.title);
    setIntro(d.intro);
  }

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/calendar/public-booking").catch(() => null);
      if (res?.ok) apply((await res.json()) as Dto);
    })();
  }, []);

  async function save(patch: { enabled?: boolean; title?: string; intro?: string; rotate?: boolean }, ok: string) {
    setMsg(null);
    const res = await fetch("/api/calendar/public-booking", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (res?.ok) {
      apply((await res.json()) as Dto);
      setMsg(ok);
    } else {
      setMsg("No se pudo guardar. Intenta de nuevo.");
    }
  }

  async function copy() {
    if (!dto?.url) return;
    try {
      await navigator.clipboard.writeText(dto.url);
      setMsg("Enlace copiado");
    } catch {
      setMsg("No se pudo copiar: selecciónalo y cópialo a mano.");
    }
  }

  return (
    <CollapsibleCard title="Reserva en línea" summary={dto?.enabled ? "Encendida" : "Apagada"}>
      <div className="space-y-4 rounded-lg border p-4">
        <p className="text-xs text-muted-foreground">
          Un enlace para que tus clientes elijan su horario libre y agenden solos, sin escribirte. Usa tu agenda real:
          no se duplican citas y respeta tus horarios, descansos y bloqueos.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-border-strong"
            checked={dto?.enabled ?? false}
            disabled={!dto}
            onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? "Reserva en línea encendida" : "Reserva en línea apagada")}
          />
          Permitir que los clientes reserven desde el enlace
        </label>
        {dto?.enabled && dto.url && (
          <div className="grid gap-1.5">
            <Label htmlFor="pb-url">Tu enlace</Label>
            <div className="flex flex-wrap gap-2">
              <input id="pb-url" readOnly value={dto.url} className="h-9 min-w-0 flex-1 rounded-md border border-border-strong bg-background px-2 text-sm" />
              <button type="button" className="h-9 rounded-md border border-border-strong px-3 text-sm" onClick={() => void copy()}>
                Copiar
              </button>
              <button
                type="button"
                className="h-9 rounded-md border border-border-strong px-3 text-sm"
                onClick={() => {
                  if (window.confirm("El enlace anterior dejará de funcionar. ¿Generar uno nuevo?")) void save({ rotate: true }, "Enlace nuevo generado");
                }}
              >
                Cambiar enlace
              </button>
            </div>
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="pb-title">Título de la página</Label>
          <input
            id="pb-title"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title !== dto?.title && void save({ title }, "Guardado")}
            className="h-9 w-full rounded-md border border-border-strong bg-background px-2 text-sm sm:max-w-md"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pb-intro">Mensaje de bienvenida (opcional)</Label>
          <textarea
            id="pb-intro"
            maxLength={300}
            rows={2}
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            onBlur={() => intro !== dto?.intro && void save({ intro }, "Guardado")}
            className="w-full rounded-md border border-border-strong bg-background px-2 py-1.5 text-sm sm:max-w-md"
          />
        </div>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </div>
    </CollapsibleCard>
  );
}
