"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Gift, Link2, Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {  MAX_REWARDS,
  MAX_SLOTS,
  MIN_SLOTS,
  normalizeDesign,
  type LoyaltyDesign,
} from "@/lib/loyalty";
import { loyaltyThemeFor, type LoyaltyTheme } from "@/lib/loyalty-themes";
import { LoyaltyCardView } from "./loyalty-card-view";
import type { CardDto, ProgramDto } from "@/server/loyalty/service";

type ContactHit = { id: string; name: string; phone: string | null };

async function errorOf(res: Response | null): Promise<string> {
  if (!res) return "No se pudo conectar";
  const b = await res.json().catch(() => null);
  return b?.error?.message ?? "No se pudo completar";
}

const json = { "content-type": "application/json" };

/** Hoy y hace un año, como AAAA-MM-DD en la hora del dispositivo (para el selector de fecha). */
function isoOf(ms: number): string {
  return new Date(ms - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
const todayIso = () => isoOf(Date.now());
const yearAgoIso = () => isoOf(Date.now() - 365 * 86_400_000);

/** «14 oct 2026»: el día en que se puso un sello. */
function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }).replace(".", "");
}

function linkOf(token: string): string {
  return `${window.location.origin}/t/${token}`;
}

/* ------------------------------ editor ------------------------------ */

function ProgramEditor({
  program,
  orgName,
  theme,
  onSaved,
  onDeleted,
}: {
  program: ProgramDto;
  orgName: string;
  theme: LoyaltyTheme;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(program.name);
  const [active, setActive] = useState(program.active);
  const [d, setD] = useState<LoyaltyDesign>(program.design);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setName(program.name);
    setActive(program.active);
    setD(program.design);
    setMsg(null);
  }, [program]);

  const set = <K extends keyof LoyaltyDesign>(k: K, v: LoyaltyDesign[K]) => setD((x) => ({ ...x, [k]: v }));
  const preview = useMemo(() => normalizeDesign(d), [d]);
  const sample = { stamps: Math.min(preview.slots, Math.ceil(preview.slots / 2)), redeemed: [], cycles: 0 };

  async function save() {
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/loyalty/programs/${program.id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ name: name.trim(), active, design: preview }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) return setMsg(await errorOf(res));
    setMsg("Guardado");
    onSaved();
  }

  async function remove() {
    const res = await fetch(`/api/loyalty/programs/${program.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setMsg(await errorOf(res));
    onDeleted();
  }

  const field = "text-xs font-semibold text-text-2";
  // Un toque y el diseño toma símbolo, colores, regla y premios del giro (o el genérico); el título y el nombre se respetan.
  const applyTheme = () => setD((x) => ({ ...theme.design, title: x.title }));
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-subtle p-3">
          <p className="text-sm text-text-2">
            {theme.businessType
              ? `Diseño pensado para tu giro (${theme.name}): símbolo, colores y premios de arranque.`
              : "Tu negocio no tiene giro elegido: puedes volver al diseño genérico cuando quieras."}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={applyTheme}>
            {theme.businessType ? `Aplicar diseño de ${theme.name}` : "Aplicar diseño genérico"}
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className={field}>Nombre del programa</span>
            <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className={field}>Título de la tarjeta</span>
            <Input value={d.title} maxLength={60} onChange={(e) => set("title", e.target.value)} />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className={field}>Cómo se gana un sello</span>
            <Input
              value={d.rule}
              maxLength={120}
              placeholder="Un sello por compra de $200 o más"
              onChange={(e) => set("rule", e.target.value)}
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className={field}>Mensaje de agradecimiento</span>
            <Input value={d.subtitle} maxLength={120} onChange={(e) => set("subtitle", e.target.value)} />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className={field}>Condiciones (letra chica, opcional)</span>
            <Input
              value={d.terms}
              maxLength={300}
              placeholder="Vigencia, no acumulable con otras promociones…"
              onChange={(e) => set("terms", e.target.value)}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className={field}>Casillas ({MIN_SLOTS}–{MAX_SLOTS})</span>
            <Input
              type="number"
              min={MIN_SLOTS}
              max={MAX_SLOTS}
              value={d.slots}
              onChange={(e) =>
                set("slots", Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, Math.round(Number(e.target.value) || MIN_SLOTS))))
              }
            />
          </label>
          <label className="space-y-1">
            <span className={field}>Símbolo del sello</span>
            <Input value={d.stampIcon} maxLength={4} onChange={(e) => set("stampIcon", e.target.value || "★")} />
            <span className="flex flex-wrap gap-1 pt-1">
              {theme.icons.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => set("stampIcon", ic)}
                  aria-label={`Usar ${ic} como sello`}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-base hover:bg-accent",
                    d.stampIcon === ic && "border-brand bg-brand-tint"
                  )}
                >
                  {ic}
                </button>
              ))}
            </span>
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Programa activo
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {(
            [
              ["bg", "Fondo"],
              ["fg", "Texto"],
              ["accent", "Acento"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="space-y-1">
              <span className={field}>{label}</span>
              <input
                type="color"
                value={d[k]}
                onChange={(e) => set(k, e.target.value)}
                className="h-9 w-full cursor-pointer rounded-md border bg-background p-1"
              />
            </label>
          ))}
        </div>

        <div className="space-y-2">
          <p className={field}>Premios (en qué casilla se ganan; la última siempre lleva premio)</p>
          {d.rewards.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                type="number"
                className="w-20"
                min={1}
                max={d.slots}
                value={r.slot}
                aria-label="Casilla"
                onChange={(e) =>
                  set(
                    "rewards",
                    d.rewards.map((x, j) => (j === i ? { ...x, slot: Math.max(1, Math.round(Number(e.target.value) || 1)) } : x))
                  )
                }
              />
              <Input
                value={r.label}
                maxLength={40}
                placeholder="10% de descuento"
                onChange={(e) => set("rewards", d.rewards.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Quitar premio"
                onClick={() => set("rewards", d.rewards.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {d.rewards.length < MAX_REWARDS && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => set("rewards", [...d.rewards, { slot: Math.min(d.slots, d.rewards.length + 1), label: "Premio" }])}
            >
              <Plus className="h-4 w-4" /> Agregar premio
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={saving || !name.trim()}>
            {saving ? "Guardando…" : "Guardar programa"}
          </Button>
          {confirmDelete ? (
            <span className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive px-3 py-1.5 text-sm">
              {program.cards > 0
                ? `Se borrarán también las ${program.cards} tarjetas de clientes. ¿Eliminar?`
                : "¿Eliminar este programa?"}
              <Button type="button" size="sm" variant="destructive" onClick={remove}>
                Sí, eliminar
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </Button>
            </span>
          ) : (
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(true)}>
              Eliminar programa
            </Button>
          )}
          {msg && <span className="text-sm text-text-2">{msg}</span>}
        </div>
      </div>

      <div className="space-y-2">
        <p className={field}>Así la verá el cliente</p>
        <LoyaltyCardView design={preview} card={sample} orgName={orgName} holder="Nombre del cliente" />
      </div>
    </div>
  );
}

/* ------------------------------ tarjetas ------------------------------ */

function CardRow({ card, canEdit, onChange }: { card: CardDto; canEdit: boolean; onChange: (c: CardDto) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [shownLink, setShownLink] = useState<string | null>(null);
  // Poner un sello: se elige el día (hoy por omisión) y, si quiere, una nota.
  const [stamping, setStamping] = useState(false);
  const [stampDate, setStampDate] = useState(todayIso);
  const [stampNote, setStampNote] = useState("");

  async function call(path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setNote(null);
    const res = await fetch(`/api/loyalty/cards/${card.id}/${path}`, {
      method: "POST",
      headers: json,
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setNote(await errorOf(res));
      return false;
    }
    onChange(((await res.json()) as { card: CardDto }).card);
    return true;
  }

  async function putStamp() {
    const ok = await call("stamp", { count: 1, date: stampDate, ...(stampNote.trim() ? { note: stampNote.trim() } : {}) });
    if (ok) {
      setStamping(false);
      setStampNote("");
      setStampDate(todayIso());
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(linkOf(card.token));
      setNote("Link copiado");
      setShownLink(null);
    } catch {
      // Sin permiso del portapapeles: se muestra el link en la propia tarjeta para copiarlo a mano.
      setShownLink(linkOf(card.token));
    }
  }

  const digits = (card.contactPhone ?? "").replace(/\D/g, "");
  const wa = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(`Hola ${card.contactName.split(" ")[0]}, esta es tu tarjeta de cliente frecuente: ${linkOf(card.token)}`)}`
    : null;

  return (
    <li className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{card.contactName}</p>
          <p className="text-xs text-text-3">
            {card.programName} · {card.stamps}/{card.slots} sellos
            {card.cycles > 0 ? ` · ${card.cycles} completada${card.cycles === 1 ? "" : "s"}` : ""}
            {card.next ? ` · faltan ${card.next.missing} para ${card.next.label}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {canEdit && (
            <>
              <Button
                size="sm"
                disabled={busy}
                aria-expanded={stamping}
                onClick={() => {
                  setStampDate(todayIso());
                  setStamping((v) => !v);
                }}
              >
                <Plus className="h-4 w-4" /> Sello
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || card.stamps === 0}
                aria-label="Quitar un sello"
                onClick={() => call("stamp", { count: -1 })}
              >
                <Minus className="h-4 w-4" />
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={copy}>
            <Link2 className="h-4 w-4" /> Link
          </Button>
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-full border border-border-strong px-3 text-xs font-semibold hover:border-foreground"
            >
              WhatsApp
            </a>
          )}
        </div>
      </div>

      {canEdit && stamping && (
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-subtle p-2">
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-text-2">Fecha del sello</span>
            <input
              type="date"
              value={stampDate}
              max={todayIso()}
              min={yearAgoIso()}
              onChange={(e) => setStampDate(e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            />
          </label>
          <label className="min-w-[10rem] flex-1 space-y-1">
            <span className="block text-xs font-semibold text-text-2">Nota (opcional)</span>
            <Input
              value={stampNote}
              maxLength={200}
              placeholder="Ej.: limpieza, compra de $350…"
              onChange={(e) => setStampNote(e.target.value)}
            />
          </label>
          <Button size="sm" disabled={busy || !stampDate} onClick={() => void putStamp()}>
            Poner sello
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setStamping(false)}>
            Cancelar
          </Button>
        </div>
      )}

      {card.stampDates.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {card.stampDates.map((d, i) => (
            <span key={i} className="rounded-full border bg-background px-2 py-0.5 text-xs text-text-2">
              {i + 1}. {d ? dayLabel(d) : "sin fecha"}
            </span>
          ))}
        </div>
      )}

      {canEdit && card.pending.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-subtle p-2">
          <Gift className="h-4 w-4 text-brand-text" />
          <span className="text-xs font-semibold uppercase">Por entregar:</span>
          {card.pending.map((p) => (
            <Button key={p.slot} size="sm" variant="secondary" disabled={busy} onClick={() => call("redeem", { slot: p.slot })}>
              Canjear: {p.label}
            </Button>
          ))}
        </div>
      )}
      {shownLink && <Input readOnly className="mt-2" value={shownLink} onFocus={(e) => e.currentTarget.select()} />}
      {note && <p className="mt-1 text-xs text-text-2">{note}</p>}
    </li>
  );
}

function NewCard({ programs, programId, onIssued }: { programs: ProgramDto[]; programId: string; onIssued: (c: CardDto) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ContactHit[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/contacts?q=${encodeURIComponent(term)}`).catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { contacts: ContactHit[] };
      setHits(data.contacts.slice(0, 8));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function issue(contactId: string) {
    setError(null);
    const res = await fetch("/api/loyalty/cards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ programId, contactId }),
    }).catch(() => null);
    if (!res?.ok) return setError(await errorOf(res));
    onIssued(((await res.json()) as { card: CardDto }).card);
    setQ("");
    setHits([]);
  }

  const name = programs.find((p) => p.id === programId)?.name ?? "";
  return (
    <div className="space-y-2">
      <p className="text-xs text-text-3">
        Busca al cliente por nombre o teléfono para darle su tarjeta de «{name}». Si ya tiene una, se abre la misma.
      </p>
      <Input value={q} placeholder="Nombre o teléfono…" onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {hits.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                {h.name} {h.phone && <span className="text-text-3">· {h.phone}</span>}
              </span>
              <Button size="sm" onClick={() => issue(h.id)}>
                Dar tarjeta
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/* ------------------------------ pantalla ------------------------------ */

export function LoyaltyClient({
  orgName = "Mi negocio",
  canManage = true,
  canStamp = true,
  businessType = null,
}: {
  orgName?: string;
  canManage?: boolean;
  canStamp?: boolean;
  /** Giro del negocio (id) o null = genérico: decide el diseño de arranque de la tarjeta. */
  businessType?: string | null;
}) {
  const theme = useMemo(() => loyaltyThemeFor(businessType), [businessType]);
  const [programs, setPrograms] = useState<ProgramDto[] | null>(null);
  const [cards, setCards] = useState<CardDto[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const loadPrograms = useCallback(async () => {
    const res = await fetch("/api/loyalty/programs").catch(() => null);
    if (!res?.ok) return setError(await errorOf(res));
    const data = (await res.json()) as { programs: ProgramDto[] };
    setPrograms(data.programs);
    setSelected((cur) => (cur && data.programs.some((p) => p.id === cur) ? cur : (data.programs[0]?.id ?? null)));
  }, []);

  const loadCards = useCallback(async () => {
    if (!selected) return setCards([]);
    const params = new URLSearchParams({ programId: selected });
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/loyalty/cards?${params}`).catch(() => null);
    if (!res?.ok) return;
    setCards(((await res.json()) as { cards: CardDto[] }).cards);
  }, [selected, q]);

  useEffect(() => {
    void loadPrograms();
  }, [loadPrograms]);

  useEffect(() => {
    const t = setTimeout(() => void loadCards(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadCards, q]);

  async function createProgram() {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    const res = await fetch("/api/loyalty/programs", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name, design: { ...theme.design, title: name } }),
    }).catch(() => null);
    if (!res?.ok) return setError(await errorOf(res));
    const created = ((await res.json()) as { program: ProgramDto }).program;
    setCreating(false);
    setNewName("");
    await loadPrograms();
    setSelected(created.id);
  }

  const program = programs?.find((p) => p.id === selected) ?? null;

  function replaceCard(c: CardDto) {
    setCards((list) => (list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [c, ...list]));
  }

  if (!programs) return <div className="p-4 text-sm text-text-3 lg:p-8">{error ?? "Cargando…"}</div>;

  return (
    <div className="w-full space-y-4 p-4 lg:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-2">
          {programs.length === 0 ? "Aún no tienes ningún programa." : ""}
        </p>
        {canManage && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Nuevo programa
          </Button>
        )}
      </header>

      {canManage && creating && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void createProgram();
          }}
        >
          <label className="min-w-[14rem] flex-1 space-y-1">
            <span className="text-xs font-semibold text-text-2 uppercase">Nombre del programa</span>
            <Input
              autoFocus
              value={newName}
              maxLength={60}
              placeholder="Cliente frecuente, Café, Belleza…"
              onChange={(e) => setNewName(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={!newName.trim()}>
            Crear
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCreating(false);
              setNewName("");
            }}
          >
            Cancelar
          </Button>
        </form>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {programs.length === 0 ? null : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Programas">
            {programs.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === selected}
                onClick={() => setSelected(p.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm font-semibold",
                  p.id === selected ? "border-foreground bg-foreground text-background" : "text-text-2 hover:border-foreground"
                )}
              >
                {p.name}
                {!p.active && <span className="ml-1 text-xs font-medium opacity-70">(pausado)</span>}
              </button>
            ))}
          </div>

          {program && canManage && (
            <CollapsibleSection title="Diseño y reglas" summary={`${program.design.slots} casillas · ${program.design.rewards.length} premios`}>
              <ProgramEditor program={program} orgName={orgName} theme={theme} onSaved={() => void loadPrograms()} onDeleted={() => void loadPrograms()} />
            </CollapsibleSection>
          )}

          {program && (
            <section className="space-y-3">
              {canStamp && (
                <CollapsibleSection title="Dar una tarjeta a un cliente" defaultOpen={cards.length === 0}>
                  <NewCard programs={programs} programId={program.id} onIssued={replaceCard} />
                </CollapsibleSection>
              )}

              <div className="flex items-center gap-2">
                <Input value={q} placeholder="Buscar tarjeta por nombre o teléfono…" onChange={(e) => setQ(e.target.value)} />
              </div>
              {cards.length === 0 ? (
                <p className="text-sm text-text-3">Todavía no hay tarjetas en este programa.</p>
              ) : (
                <ul className="space-y-2">
                  {cards.map((c) => (
                    <CardRow key={c.id} card={c} canEdit={canStamp} onChange={replaceCard} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
