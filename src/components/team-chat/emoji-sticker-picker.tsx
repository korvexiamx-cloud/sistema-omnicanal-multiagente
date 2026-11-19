"use client";

import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EMOJI_GROUPS, STICKERS } from "@/lib/chat-emoji";
import { cn } from "@/lib/utils";

/**
 * Selector de emojis y stickers del chat de equipo. Un emoji se inserta en el texto; un sticker se manda al instante
 * como su propio mensaje. Todo local: nada de esto pasa por el agente de IA ni sale del chat interno.
 */
export function EmojiStickerPicker({
  onEmoji,
  onSticker,
  disabled,
}: {
  onEmoji: (emoji: string) => void;
  onSticker: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"emoji" | "sticker">("emoji");
  const [group, setGroup] = useState(EMOJI_GROUPS[0]!.id);
  const current = EMOJI_GROUPS.find((g) => g.id === group) ?? EMOJI_GROUPS[0]!;

  return (
    <div className="relative">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Emojis y stickers"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <Smile className="h-4 w-4" />
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Emojis y stickers"
          className="absolute bottom-full left-0 z-20 mb-1 w-80 max-w-[calc(100vw-2rem)] rounded-lg border bg-background p-2 shadow-pop"
        >
          <div className="mb-2 flex gap-1 rounded-md bg-subtle p-0.5" role="tablist">
            {(
              [
                ["emoji", "Emojis"],
                ["sticker", "Stickers"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "flex-1 rounded px-2 py-1 text-xs font-semibold",
                  tab === id ? "bg-background shadow-sm" : "text-text-3 hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "emoji" ? (
            <>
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
            </>
          ) : (
            <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto">
              {STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Sticker: ${s.text}`}
                  onClick={() => {
                    setOpen(false);
                    onSticker(s.id);
                  }}
                  className={cn("flex flex-col items-center gap-0.5 rounded-lg px-1 py-2 hover:ring-2 hover:ring-brand", s.bg)}
                >
                  <span className="text-3xl leading-none">{s.emoji}</span>
                  <span className="text-xs font-semibold leading-tight">{s.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
