"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { ContactAvatar } from "@/components/avatar";
import { SendPreviewBubble } from "@/components/inbox/send-preview";
import { MemberPhotoButton } from "@/components/settings/member-photo-button";
import { Button } from "@/components/ui/button";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";
import {
  GALLERY_MAX,
  LINKS_MAX,
  previewCard,
  resolveLabels,
  type MemberProfileDto,
  type ProProfileConfig,
  type ProfileLink,
} from "@/lib/pro-profile";

type Catalog = { id: string; name: string }[];

const TEXTAREA =
  "w-full rounded-md border border-border-strong bg-background px-3 py-2 text-sm disabled:opacity-60";

/**
 * Editor del perfil profesional de un miembro. Cada miembro edita el suyo;
 * propietario/admin el de todos (el servidor lo valida). Todo es opcional:
 * lo vacío simplemente no se muestra. Un solo interruptor decide si el perfil
 * se comparte con los clientes.
 */
export function ProfileEditor({
  profile,
  config,
  catalog,
  canEdit,
  canRemovePhoto = true,
  onSaved,
}: {
  profile: MemberProfileDto;
  config: ProProfileConfig;
  catalog: Catalog;
  canEdit: boolean;
  /** La foto se cambia aquí (y solo aquí). El propietario solo puede cambiarla, no quitarla. */
  canRemovePhoto?: boolean;
  onSaved: () => void;
}) {
  const L = resolveLabels(config);
  const [p, setP] = useState(profile);
  // Cambiar la foto no remonta el editor (la clave solo distingue «con foto / sin foto»,
  // para no perder lo que se esté escribiendo): la foto nueva se copia aquí.
  useEffect(() => setP((s) => ({ ...s, photoUrl: profile.photoUrl })), [profile.photoUrl]);
  const [years, setYears] = useState(profile.yearsExperience == null ? "" : String(profile.yearsExperience));
  const [languages, setLanguages] = useState(profile.languages.join(", "));
  const [msg, setMsg] = useState<string | null>(null);
  const [previewChannel, setPreviewChannel] = useState<Channel>("whatsapp");
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof MemberProfileDto>(k: K, v: MemberProfileDto[K]) => setP((s) => ({ ...s, [k]: v }));

  // Autoguardado del perfil. Con «años» fuera de rango no se guarda (se queda el último válido) y se avisa.
  const yearsN = years.trim() === "" ? null : Number(years);
  const yearsOk = yearsN === null || (Number.isInteger(yearsN) && yearsN >= 0 && yearsN <= 80);
  const lastValid = useRef<{ p: MemberProfileDto; years: string; languages: string } | null>(null);
  if (yearsOk) lastValid.current = { p, years, languages };
  const { status, retry } = useAutosave({
    value: lastValid.current,
    ready: canEdit,
    // La foto y la galería tienen sus propios botones: no cuentan como cambio del perfil.
    serialize: (v) => (v ? JSON.stringify({ ...v, p: { ...v.p, photoUrl: null, gallery: null } }) : ""),
    save: async (v) => {
      if (!v) return true;
      const n = v.years.trim() === "" ? null : Number(v.years);
      const res = await fetch(`/api/team/profiles/${v.p.userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publicName: v.p.publicName,
          title: v.p.title,
          specialty: v.p.specialty,
          yearsExperience: n,
          credentials: v.p.credentials,
          bio: v.p.bio?.trim() || v.p.bioLong,
          bioLong: null,
          languages: v.languages
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          links: v.p.links.filter((l) => l.label.trim() && l.url.trim()),
          hiddenFields: [],
          showToClients: v.p.showToClients,
        }),
      }).catch(() => null);
      if (!res?.ok) {
        const b = await res?.json().catch(() => null);
        setMsg(b?.error?.message ?? "No se pudo guardar");
        return false;
      }
      setMsg(null);
      onSaved();
      return true;
    },
    delay: 1000,
  });

  async function uploadGallery(file?: File) {
    if (!file) return;
    setMsg(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setMsg("Sube una imagen JPG, PNG o WebP");
    if (file.size > 3 * 1024 * 1024) return setMsg("La imagen pesa más de 3 MB");
    const res = await fetch(`/api/team/profiles/${p.userId}/gallery`, { method: "POST", body: file }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo subir la imagen");
    set("gallery", [...p.gallery, { id: b.image.id }]);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function removeGallery(id: string) {
    const res = await fetch(`/api/team/profiles/${p.userId}/gallery/${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) set("gallery", p.gallery.filter((g) => g.id !== id));
  }

  const links = p.links;
  const setLink = (i: number, patch: Partial<ProfileLink>) =>
    set(
      "links",
      links.map((l, j) => (j === i ? { ...l, ...patch } : l))
    );
  const dis = !canEdit;

  // La tarjeta tal como saldría hoy, con lo que está escrito aunque aún no se haya guardado (mismo armado que el envío).
  const caps = capabilitiesFor(previewChannel);
  const card = previewCard(
    {
      ...p,
      bio: p.bio?.trim() || p.bioLong,
      bioLong: null,
      yearsExperience: yearsOk ? yearsN : p.yearsExperience,
      languages: languages
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
      links: links.filter((l) => l.label.trim() && l.url.trim()),
      hiddenFields: [],
    },
    config,
    p.serviceItemIds.map((id) => catalog.find((c) => c.id === id)?.name).filter((n): n is string => Boolean(n)),
    caps
  );
  const cardNotes = [
    ...(p.showToClients
      ? []
      : ["Ahora tu perfil NO se muestra a los clientes. Activa «Mostrar mi perfil a los clientes» para que salga así."]),
    ...(card.photoDropped ? [`${caps.label} no manda fotos: sale solo el texto.`] : []),
    ...(card.trimmed ? [`Se acorta para que quepa en ${caps.label}.`] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <ContactAvatar name={p.name} seed={p.userId} photoUrl={p.photoUrl} size="lg" />
          {canEdit && (
            <MemberPhotoButton
              userId={p.userId}
              hasPhoto={Boolean(p.photoUrl)}
              subject={p.name}
              canRemove={canRemovePhoto}
              onChanged={() => onSaved()}
            />
          )}
        </div>

        {/* Debajo de la foto y con el ancho justo de su texto: antes la etiqueta se estiraba por toda la fila y un clic en
            el espacio vacío de al lado marcaba la casilla sin querer. */}
        <label className="flex w-fit max-w-full items-start gap-2 rounded-md bg-muted/40 p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0"
            disabled={dis}
            checked={p.showToClients}
            onChange={(e) => set("showToClients", e.target.checked)}
          />
          <span>
            <strong>Mostrar mi perfil a los clientes</strong>
            <span className="block text-xs text-muted-foreground">
              Si lo activas, el agente puede compartir tu foto, cargo y presentación. Solo se muestra lo que esté lleno.
            </span>
          </span>
        </label>
      </div>

      <h3 className="text-sm font-semibold">Datos profesionales</h3>
      <div className="grid gap-x-4 gap-y-3 [grid-template-columns:repeat(auto-fill,minmax(max(15rem,31%),1fr))]">
        <div className="space-y-1">
          <Label htmlFor={`pn-${p.id}`}>{L.publicName}</Label>
          <Input id={`pn-${p.id}`} disabled={dis} maxLength={80} value={p.publicName ?? ""} onChange={(e) => set("publicName", e.target.value)} placeholder={p.name} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`ti-${p.id}`}>{L.title}</Label>
          <Input id={`ti-${p.id}`} disabled={dis} maxLength={80} value={p.title ?? ""} onChange={(e) => set("title", e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`sp2-${p.id}`}>{L.specialty}</Label>
          <Input id={`sp2-${p.id}`} disabled={dis} maxLength={120} value={p.specialty ?? ""} onChange={(e) => set("specialty", e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`ye-${p.id}`}>{L.yearsExperience}</Label>
          <Input id={`ye-${p.id}`} disabled={dis} inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value.replace(/[^\d]/g, ""))} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`cr-${p.id}`}>{L.credentials}</Label>
          <Input id={`cr-${p.id}`} disabled={dis} maxLength={300} value={p.credentials ?? ""} onChange={(e) => set("credentials", e.target.value)} placeholder="Texto libre, tal como quieres que aparezca" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`la-${p.id}`}>{L.languages}</Label>
          <Input id={`la-${p.id}`} disabled={dis} value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="Español, Inglés" />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`bi-${p.id}`} className="text-sm font-semibold">Presentación</Label>
        <textarea
          id={`bi-${p.id}`}
          rows={5}
          maxLength={1500}
          disabled={dis}
          className={TEXTAREA}
          value={p.bio ?? p.bioLong ?? ""}
          onChange={(e) => set("bio", e.target.value)}
          placeholder="Cómo quieres presentarte con tus clientes"
        />
      </div>

      <h3 className="text-sm font-semibold">Enlaces y galería</h3>
      <p className="text-xs text-muted-foreground">
        Los servicios que atiendes se asignan en el{" "}
        <a href="/negocio/catalogo" className="text-brand-text hover:underline">
          Catálogo
        </a>{" "}
        (campo «Lo atienden» de cada servicio).
      </p>

      <div className="grid gap-x-8 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
      <div className="space-y-2">
        <p className="text-sm font-medium">{L.links}</p>
        {links.map((l, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <Input aria-label={`Nombre del enlace ${i + 1}`} className="w-40" disabled={dis} maxLength={40} value={l.label} onChange={(e) => setLink(i, { label: e.target.value })} placeholder="Web, Instagram…" />
            <Input aria-label={`Dirección del enlace ${i + 1}`} className="min-w-0 flex-1" disabled={dis} maxLength={300} value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} placeholder="https://" />
            {canEdit && (
              <Button type="button" variant="ghost" size="sm" aria-label={`Quitar enlace ${i + 1}`} onClick={() => set("links", links.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
        {canEdit && links.length < LINKS_MAX && (
          <Button type="button" variant="outline" size="sm" onClick={() => set("links", [...links, { label: "", url: "" }])}>
            Agregar enlace
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">
          {L.gallery} <span className="font-normal text-muted-foreground">({p.gallery.length}/{GALLERY_MAX}, de 3 a 5 recomendadas)</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {p.gallery.map((g) => (
            <div key={g.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/team/profiles/${p.userId}/gallery/${g.id}`} alt="" className="h-20 w-20 rounded-md border object-cover" />
              {canEdit && (
                <button
                  type="button"
                  aria-label="Quitar imagen"
                  className="absolute -right-1.5 -top-1.5 rounded-full bg-background p-1 shadow ring-1 ring-border"
                  onClick={() => void removeGallery(g.id)}
                >
                  <Trash2 className="h-3 w-3 text-destructive" />
                </button>
              )}
            </div>
          ))}
        </div>
        {canEdit && p.gallery.length < GALLERY_MAX && (
          <>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Agregar imagen a la galería" className="hidden" onChange={(e) => void uploadGallery(e.target.files?.[0])} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" />
              Agregar imagen
            </Button>
          </>
        )}
      </div>
      </div>

      <div className="space-y-2 rounded-md border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Vista previa</h3>
          <label htmlFor={`pv-ch-${p.id}`} className="ml-auto text-xs text-muted-foreground">
            Canal:
          </label>
          <select
            id={`pv-ch-${p.id}`}
            className="h-7 rounded-md border bg-background px-1.5 text-xs"
            value={previewChannel}
            onChange={(e) => setPreviewChannel(e.target.value as Channel)}
          >
            {CHANNEL_ORDER.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted-foreground">
          Así le llega al cliente cuando el agente o alguien del equipo comparte tu perfil. Se actualiza mientras escribes.
        </p>
        {card.empty ? (
          <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
            Aún no hay nada que mostrar: llena tu nombre público, cargo o presentación.
          </p>
        ) : (
          <SendPreviewBubble
            preview={{
              text: card.text,
              files: card.photoUrl ? [{ kind: "image", url: card.photoUrl }] : [],
              notes: cardNotes,
            }}
          />
        )}
      </div>

      {canEdit && (
        <div className="flex min-h-4 items-center gap-3">
          <SaveIndicator status={status} onRetry={retry} />
          {!yearsOk && <span className="text-xs text-warning-text">Los años deben ser un número entre 0 y 80.</span>}
          {msg && (
            <span role="status" className="text-xs text-muted-foreground">
              {msg}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
