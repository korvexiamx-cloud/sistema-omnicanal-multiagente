"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Label } from "@/components/ui/label";
import { StaffAnswersCard } from "@/components/agent/staff-answers-card";
import { NotifyCard } from "@/components/agent/notify-card";
import { cn } from "@/lib/utils";

type Person = {
  id: string;
  name: string;
  email: string;
  telegramId: string | null;
  messengerId: string | null;
  instagramId: string | null;
  phone: string | null;
};

const hasChannel = (p: Person) => Boolean(p.telegramId || p.messengerId || p.instagramId || p.phone);

async function patchStaff(id: string, body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch(`/api/agent/staff/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return null;
  const b = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
  return b?.error?.message ?? "No se pudo guardar";
}

/**
 * Modo staff: qué puede consultar el equipo (casillas, ver `StaffAnswersCard`) y desde qué ID de canal o teléfono
 * se reconoce a cada persona. Sin prompt: las consultas las contesta el sistema con datos reales.
 */
export function StaffTab() {
  const [people, setPeople] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/agent/staff").catch(() => null);
    if (res?.ok) setPeople((await res.json()).staff ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  if (!loaded) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  return (
    <div className="w-full space-y-5">
      <StaffAnswersCard />

      <NotifyCard />

      <CollapsibleSection
        title="Quién del equipo puede consultar"
        summary={
          people.length === 0
            ? "Aún no hay cuentas en el equipo"
            : `${people.filter(hasChannel).length} de ${people.length} personas con ID de canal o teléfono`
        }
      >
        <p className="text-sm text-muted-foreground">
          Cuando una persona del equipo le escribe al agente desde su Telegram ID, Messenger, Instagram o teléfono, el
          agente la reconoce, deja de vender y responde con las consultas de arriba.
        </p>
        {people.length === 0 && (
          <p className="text-sm text-muted-foreground">Aún no hay cuentas en el equipo. Se agregan en Ajustes → Equipo.</p>
        )}
        <div className="space-y-3">
          {people.map((p) => (
            <StaffCard key={p.id} person={p} onSaved={() => void refetch()} />
          ))}
        </div>
      </CollapsibleSection>
    </div>
  );
}

function StaffCard({ person: pro, onSaved }: { person: Person; onSaved: () => void }) {
  // Contraídas por defecto: con varias cuentas la lista se lee de un vistazo.
  const [open, setOpen] = useState(false);
  const [telegramId, setTelegramId] = useState(pro.telegramId ?? "");
  const [messengerId, setMessengerId] = useState(pro.messengerId ?? "");
  const [instagramId, setInstagramId] = useState(pro.instagramId ?? "");
  const [phone, setPhone] = useState(pro.phone ?? "");
  const [msg, setMsg] = useState<string | null>(null);

  // Autoguardado: los cuatro IDs se guardan solos al dejar de escribir.
  const { status, retry } = useAutosave({
    value: { telegramId, messengerId, instagramId, phone },
    ready: true,
    save: async (v) => {
      const err = await patchStaff(pro.id, {
        telegramId: v.telegramId.trim() || null,
        messengerId: v.messengerId.trim() || null,
        instagramId: v.instagramId.trim() || null,
        phone: v.phone.trim() || null,
      });
      setMsg(err);
      if (!err) onSaved();
      return !err;
    },
  });

  const field = "w-full rounded-md border border-border-strong bg-background px-3 py-2 text-sm";
  return (
    <div className="rounded-xl border bg-card">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{pro.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {pro.email}
            {!hasChannel(pro) && " · sin ID de canal ni teléfono"}
          </span>
        </span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-4 border-t p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`st-tg-${pro.id}`}>Telegram ID</Label>
              <input
                id={`st-tg-${pro.id}`}
                className={field}
                maxLength={80}
                placeholder="p. ej. 123456789 o @usuario"
                value={telegramId}
                onChange={(e) => setTelegramId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`st-fb-${pro.id}`}>Messenger ID</Label>
              <input
                id={`st-fb-${pro.id}`}
                className={field}
                maxLength={80}
                placeholder="ID de Messenger (PSID)"
                value={messengerId}
                onChange={(e) => setMessengerId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`st-ig-${pro.id}`}>Instagram ID</Label>
              <input
                id={`st-ig-${pro.id}`}
                className={field}
                maxLength={80}
                placeholder="ID de Instagram (IGSID)"
                value={instagramId}
                onChange={(e) => setInstagramId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`st-ph-${pro.id}`}>Teléfono</Label>
              <input
                id={`st-ph-${pro.id}`}
                className={field}
                maxLength={30}
                value={phone}
                placeholder="p. ej. +00 000 000 0000"
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>
          <div className="flex h-4 items-center gap-3">
            <SaveIndicator status={status} onRetry={retry} />
            {msg && status === "error" && <span className="text-xs text-destructive">{msg}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
