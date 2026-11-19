import { cn } from "@/lib/utils";

/**
 * Punto rojo que parpadea (un aro que se expande y se desvanece) para avisar
 * que algo pide atención: una conversación en atención humana, una mención en
 * el chat de equipo. Respeta `prefers-reduced-motion`: sin animación queda
 * un punto rojo fijo.
 */
export function AlertDot({ label, className }: { label: string; className?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn("relative inline-flex h-2.5 w-2.5 shrink-0", className)}
    >
      <span className="absolute inline-flex h-full w-full rounded-full bg-danger opacity-75 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-danger" />
    </span>
  );
}
