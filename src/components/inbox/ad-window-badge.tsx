import { Megaphone } from "lucide-react";
import { cn } from "@/lib/utils";

/** «quedan 36 h» / «quedan 45 min» hasta `until`; null si la ventana ya cerró. */
export function adWindowLeft(until: string | null | undefined, now: Date = new Date()): string | null {
  if (!until) return null;
  const ms = Date.parse(until) - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const min = Math.ceil(ms / 60_000);
  return min >= 60 ? `${Math.floor(min / 60)} h` : `${min} min`;
}

/**
 * La conversación nació de un anuncio Click-to-WhatsApp: por 72 h Meta no cobra lo que le mandemos
 * (plantillas incluidas). Solo se pinta mientras la ventana siga abierta.
 */
export function AdWindowBadge({
  until,
  compact = false,
  className,
}: {
  until: string | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  const left = adWindowLeft(until);
  if (!left) return null;
  return (
    <span
      title={`Vino de un anuncio: Meta no cobra los mensajes que le mandes durante 72 h (quedan ${left}).`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full bg-success-tint px-1.5 py-0.5 text-xs font-semibold text-success-text",
        className
      )}
    >
      <Megaphone className="h-3 w-3" aria-hidden="true" />
      {compact ? left : `Anuncio · gratis ${left}`}
    </span>
  );
}
