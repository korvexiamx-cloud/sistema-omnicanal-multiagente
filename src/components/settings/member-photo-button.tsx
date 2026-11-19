"use client";

import { useRef, useState } from "react";
import { announceMemberPhoto } from "@/lib/member-photo-events";
import { confirmDialog } from "@/components/ui/confirm-dialog";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Cambiar o quitar la foto de un miembro (la propia, o la de cualquiera si
 * quien la usa administra). Sube la imagen tal cual; el servidor valida el tipo
 * y la recorta a 256 px. Al terminar avisa a la tarjeta del menú para que se
 * actualice sin recargar. Funciona aunque la instancia no tenga agenda.
 */
export function MemberPhotoButton({
  userId,
  hasPhoto,
  onChanged,
  url: customUrl,
  subject,
  canRemove = true,
}: {
  userId: string;
  hasPhoto: boolean;
  onChanged: () => void;
  /** A quién (o qué equipo) es la foto: sale en la pregunta antes de quitarla. */
  subject?: string;
  /** Sin permiso para quitarla (p. ej. el propietario): el botón ni aparece, solo se puede cambiar. */
  canRemove?: boolean;
  /** Otra ruta de foto (p. ej. la de un equipo); sin ella es la del miembro y se avisa a la tarjeta del menú. */
  url?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = customUrl ?? `/api/team/members/${userId}/photo`;

  async function upload(file: File) {
    setError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("Sube una imagen JPG, PNG o WebP.");
    if (file.size > MAX_BYTES) return setError("La imagen pesa más de 2 MB.");
    setBusy(true);
    const res = await fetch(url, { method: "POST", headers: { "content-type": file.type }, body: file }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setError(d?.error?.message ?? "No se pudo subir la foto.");
    }
    const { photoUrl } = (await res.json()) as { photoUrl: string };
    if (!customUrl) announceMemberPhoto({ userId, photoUrl });
    onChanged();
  }

  async function remove() {
    // Se pregunta DOS veces: quitar es difícil de deshacer y el texto se confundía con «quitar al miembro».
    const de = subject ? ` de ${subject}` : "";
    if (!await confirmDialog(`¿Quitar la foto${de}? Solo se borra la foto; la persona sigue en el equipo.`)) return;
    if (!await confirmDialog(`Confirma de nuevo: se borrará la foto${de}. ¿Quitarla?`)) return;
    setBusy(true);
    setError(null);
    const res = await fetch(url, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError("No se pudo quitar la foto.");
    if (!customUrl) announceMemberPhoto({ userId, photoUrl: null });
    onChanged();
  }

  return (
    <span className="flex flex-wrap items-center gap-x-2 text-xs">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label={customUrl ? "Elegir foto del equipo" : "Elegir foto del miembro"}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void upload(f);
        }}
      />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="font-medium text-brand-text hover:underline disabled:opacity-50">
        {busy ? "Subiendo…" : hasPhoto ? "Cambiar foto" : "Subir foto"}
      </button>
      {hasPhoto && !busy && canRemove && (
        <button type="button" onClick={() => void remove()} className="text-text-3 hover:text-foreground hover:underline">
          Quitar foto
        </button>
      )}
      {error && (
        <span role="alert" className="w-full text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
