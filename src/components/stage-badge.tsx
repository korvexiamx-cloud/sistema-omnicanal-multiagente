import { cn } from "@/lib/utils";
import { stageColor } from "@/lib/stage-color";

/** Etiqueta de etapa con su color (punto + fondo y borde tenues del mismo tono). */
export function StageBadge({
  name,
  kind,
  className,
}: {
  name: string;
  kind?: string | null;
  className?: string;
}) {
  const color = stageColor(name, kind);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        className
      )}
      style={{
        background: `color-mix(in srgb, ${color} 14%, transparent)`,
        borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
        color: `color-mix(in srgb, ${color} 80%, currentColor)`,
      }}
    >
      <span className="h-[7px] w-[7px] rounded-full" style={{ background: color }} />
      {name}
    </span>
  );
}
