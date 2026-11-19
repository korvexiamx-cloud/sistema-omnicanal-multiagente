"use client";

import { useEffect, useState } from "react";
import { avatarColor, cn, initials } from "@/lib/utils";

/**
 * Avatar de contacto: la foto si hay y carga; si no, las iniciales sobre color
 * estable (FR-006). Es el ÚNICO avatar de contactos de la app: Bandeja,
 * Contactos, Pipeline, Atiéndelo y Ayúdame lo usan, así que una foto nueva (o
 * una que falla) se comporta igual en todas. Un error de carga cae a las
 * iniciales en silencio.
 */
export function ContactAvatar({
  name,
  seed,
  photoUrl,
  size = "md",
}: {
  name: string;
  /** Semilla del color (id o teléfono): estable para el mismo contacto. */
  seed: string;
  /** Foto del contacto (`/api/contacts/<id>/photo?v=…`); null/ausente = iniciales. */
  photoUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const [failed, setFailed] = useState(false);
  // Una foto nueva (otra URL) merece otro intento aunque la anterior fallara.
  useEffect(() => setFailed(false), [photoUrl]);

  const sizes = {
    xs: "h-5 w-5 text-[8px]",
    sm: "h-7 w-7 text-xs",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  } as const;
  const showPhoto = Boolean(photoUrl) && !failed;
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white",
        sizes[size],
        !showPhoto && avatarColor(seed)
      )}
      aria-hidden
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- ya viene a ~128 px de nuestro propio volumen
        <img
          src={photoUrl!}
          alt=""
          width={128}
          height={128}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        initials(name)
      )}
    </div>
  );
}
