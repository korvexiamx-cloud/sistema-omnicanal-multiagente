import { tagStyle, type TagLite } from "@/lib/tags";
import { cn } from "@/lib/utils";

/** Píldora de etiqueta con el color elegido por el negocio. */
export function TagChip({
  tag,
  className,
  children,
}: {
  tag: Pick<TagLite, "name" | "color">;
  className?: string;
  children?: React.ReactNode;
}) {
  const s = tagStyle(tag.color);
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
        className
      )}
      style={{ background: s.bg, color: s.text }}
    >
      <span className="h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: s.dot }} />
      <span className="truncate">{tag.name}</span>
      {children}
    </span>
  );
}
