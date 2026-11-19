"use client";

import { useEffect, useRef, useState } from "react";
import { Smile } from "lucide-react";
import { EMOJI_GROUPS } from "@/lib/chat-emoji";
import { cn } from "@/lib/utils";

/** Emojis para el compositor de la Bandeja: se insertan en el texto donde está el cursor. Solo texto, sin stickers. */
export function EmojiButton({ onEmoji }: { onEmoji: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(EMOJI_GROUPS[0]!.id);
  const box = useRef<HTMLDivElement>(null);
  const current = EMOJI_GROUPS.find((g) => g.id === group) ?? EMOJI_GROUPS[0]!;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Emojis"
        title="Insertar un emoji"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "rounded p-1.5 text-text-3 transition-colors hover:bg-secondary hover:text-foreground",
          open && "bg-secondary text-brand"
        )}
      >
        <Smile className="h-[18px] w-[18px]" strokeWidth={1.7} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Emojis"
          className="absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border bg-background p-2 shadow-pop"
        >
          <div className="mb-1.5 flex gap-1">
            {EMOJI_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                title={g.label}
                aria-label={g.label}
                aria-pressed={g.id === group}
                onClick={() => setGroup(g.id)}
                className={cn("rounded px-2 py-1 text-base hover:bg-accent", g.id === group && "bg-accent")}
              >
                {g.icon}
              </button>
            ))}
          </div>
          <div className="grid max-h-48 grid-cols-8 gap-0.5 overflow-y-auto">
            {current.emojis.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => onEmoji(e)}
                className="rounded p-1 text-xl leading-none hover:bg-accent"
                aria-label={e}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
