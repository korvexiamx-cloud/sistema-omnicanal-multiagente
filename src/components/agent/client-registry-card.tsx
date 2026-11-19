"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CLIENT_NOTES_MAX } from "@/lib/client-registry";

export type RegisteredClientDto = {
  id: string;
  name: string;
  telegramId: string | null;
  messengerId: string | null;
  instagramId: string | null;
  phone: string | null;
  notes: string | null;
};

type ChannelKey = "telegramId" | "messengerId" | "instagramId" | "phone";

const SHOWN = 50;

const EMPTY = { name: "", telegramId: "", messengerId: "", instagramId: "", phone: "", notes: "" };

const FIELDS: { key: ChannelKey; label: string; placeholder: string }[] = [
  { key: "telegramId", label: "Telegram ID", placeholder: "ID numérico o @usuario" },
  { key: "messengerId", label: "Messenger ID", placeholder: "ID de Messenger (PSID)" },
  { key: "instagramId", label: "Instagram ID", placeholder: "ID de Instagram (IGSID)" },
  { key: "phone", label: "Teléfono", placeholder: "p. ej. +00 000 000 0000" },
];

async function errorOf(res: Response | null): Promise<string> {
  if (!res) return "Sin conexión. Intenta de nuevo.";
  const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return j?.error?.message ?? "No se pudo guardar.";
}

/**
 * Clientes registrados: se da de alta a cada cliente UNA vez con su ID en cada canal (igual que las personas del equipo
 * en Modo staff) y el agente lo reconoce solo cuando escribe desde ahí. Los datos de su cuenta (`notes`) los ve el agente.
 */
export function ClientRegistryCard() {
  const [clients, setClients] = useState<RegisteredClientDto[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [bulk, setBulk] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/agent/clients").catch(() => null);
    if (r?.ok) setClients(((await r.json()) as { clients: RegisteredClientDto[] }).clients);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/agent/clients", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMsg(await errorOf(res));
    setForm(EMPTY);
    await load();
  }

  async function addBulk() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/agent/clients", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bulk }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMsg(await errorOf(res));
    const j = (await res.json()) as { added: number; skippedLines: number[] };
    setBulk("");
    setMsg(
      j.skippedLines.length > 0
        ? `Se agregaron ${j.added}. Líneas omitidas por no traer nombre o ningún canal: ${j.skippedLines.slice(0, 10).join(", ")}.`
        : `Se agregaron ${j.added} clientes.`
    );
    await load();
  }

  async function save(id: string, patch: Partial<RegisteredClientDto>) {
    const res = await fetch(`/api/agent/clients/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    setMsg(res?.ok ? null : await errorOf(res));
  }

  async function remove(c: RegisteredClientDto) {
    if (!(await confirmDialog(`¿Quitar a «${c.name}» de tus clientes? El agente dejará de reconocerlo.`, { danger: true }))) return;
    const res = await fetch(`/api/agent/clients/${c.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setMsg(await errorOf(res));
    await load();
  }

  const list = clients ?? [];
  const needle = q.trim().toLowerCase();
  const filtered = needle
    ? list.filter((c) => [c.name, c.phone, c.telegramId, c.messengerId, c.instagramId].some((v) => v?.toLowerCase().includes(needle)))
    : list;

  return (
    <CollapsibleSection
      title="Quiénes son tus clientes"
      summary={clients === null ? "Cargando…" : `${list.length} ${list.length === 1 ? "cliente registrado" : "clientes registrados"}`}
    >
      <p className="text-sm text-muted-foreground">
        Da de alta a cada cliente una sola vez con su ID en cada canal. Cuando escriba desde Telegram, Messenger, Instagram
        o su teléfono, el agente lo reconoce solo (no tiene que decir nada), deja de vender y atiende con el prompt de
        soporte. Basta uno de los cuatro datos.
      </p>

      <div className="space-y-3 rounded-lg border p-4">
        <p className="text-sm font-semibold">Agregar un cliente</p>
        <div className="space-y-1">
          <Label htmlFor="cl-name">Nombre</Label>
          <Input id="cl-name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={`cl-new-${f.key}`}>{f.label}</Label>
              <Input
                id={`cl-new-${f.key}`}
                maxLength={80}
                placeholder={f.placeholder}
                value={form[f.key]}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="space-y-1">
          <Label htmlFor="cl-new-notes">Datos de su cuenta (los ve el agente)</Label>
          <Textarea
            id="cl-new-notes"
            rows={3}
            maxLength={CLIENT_NOTES_MAX}
            placeholder="Plan, contrato, folio, fecha de vencimiento… lo que el agente deba saber de este cliente."
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>
        <Button size="sm" disabled={busy || !form.name.trim()} onClick={() => void add()}>
          Agregar cliente
        </Button>
      </div>

      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer text-sm font-semibold">Pegar varios clientes de una vez</summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Una línea por cliente, columnas separadas por coma, punto y coma o tabulador (puedes pegar desde Excel): nombre,
          teléfono, Telegram ID, Messenger ID, Instagram ID, datos de su cuenta. Deja vacío lo que no tenga.
        </p>
        <Textarea
          className="mt-2"
          rows={5}
          value={bulk}
          placeholder="Ana Pérez, +00 000 000 0000, , , , Plan Pro hasta dic 2026"
          onChange={(e) => setBulk(e.target.value)}
        />
        <Button size="sm" className="mt-2" disabled={busy || !bulk.trim()} onClick={() => void addBulk()}>
          Agregar los clientes
        </Button>
      </details>

      {msg && (
        <p className="text-sm text-destructive" role="status">
          {msg}
        </p>
      )}

      {list.length > 0 && (
        <div className="space-y-2">
          {list.length > 8 && <Input placeholder="Buscar por nombre, teléfono o ID…" value={q} onChange={(e) => setQ(e.target.value)} />}
          {filtered.slice(0, SHOWN).map((c) => (
            <ClientRow key={c.id} client={c} onSave={save} onRemove={remove} />
          ))}
          {filtered.length > SHOWN && (
            <p className="text-xs text-muted-foreground">
              Mostrando {SHOWN} de {filtered.length}. Usa el buscador para encontrar a alguien.
            </p>
          )}
        </div>
      )}
    </CollapsibleSection>
  );
}

function ClientRow({
  client,
  onSave,
  onRemove,
}: {
  client: RegisteredClientDto;
  onSave: (id: string, patch: Partial<RegisteredClientDto>) => Promise<void>;
  onRemove: (c: RegisteredClientDto) => Promise<void>;
}) {
  const [draft, setDraft] = useState(client);
  const blur = (key: keyof RegisteredClientDto) => {
    const next = (draft[key] ?? "") as string;
    if (next === (client[key] ?? "")) return;
    if (key === "name" && !next.trim()) return setDraft((d) => ({ ...d, name: client.name }));
    void onSave(client.id, { [key]: next.trim() || null });
  };
  return (
    <CollapsibleSection
      title={draft.name}
      summary={[draft.phone, draft.telegramId && "Telegram", draft.messengerId && "Messenger", draft.instagramId && "Instagram"]
        .filter(Boolean)
        .join(" · ")}
    >
      <div className="space-y-1">
        <Label htmlFor={`cl-${client.id}-name`}>Nombre</Label>
        <Input
          id={`cl-${client.id}-name`}
          maxLength={120}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          onBlur={() => blur("name")}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="space-y-1">
            <Label htmlFor={`cl-${client.id}-${f.key}`}>{f.label}</Label>
            <Input
              id={`cl-${client.id}-${f.key}`}
              maxLength={80}
              placeholder={f.placeholder}
              value={draft[f.key] ?? ""}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              onBlur={() => blur(f.key)}
            />
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`cl-${client.id}-notes`}>Datos de su cuenta (los ve el agente)</Label>
        <Textarea
          id={`cl-${client.id}-notes`}
          rows={3}
          maxLength={CLIENT_NOTES_MAX}
          value={draft.notes ?? ""}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          onBlur={() => blur("notes")}
        />
      </div>
      <Button size="sm" variant="outline" onClick={() => void onRemove(client)}>
        <Trash2 className="mr-1.5 h-4 w-4" /> Quitar cliente
      </Button>
    </CollapsibleSection>
  );
}
