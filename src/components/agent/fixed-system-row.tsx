"use client";

import { useState } from "react";
import { ChevronDown, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AttachmentsEditor } from "@/components/agent/attachments-editor";
import { attachmentKindLabel, type Attachment } from "@/lib/message-attachments";
import { cn } from "@/lib/utils";

/**
 * Fila de un mensaje del SISTEMA (texto que manda el código, no el modelo): trae escrito el texto de siempre, se edita
 * directo y, si queda igual al original, se guarda vacío. La usan Agente → Mensajes fijos y Negocio → Agenda.
 */
export function FixedSystemRow({
  label,
  hint,
  original,
  value,
  error,
  onChange,
  attachments,
  onAttachmentsChange,
  onDelete,
}: {
  label: string;
  hint: string;
  /** El texto de siempre (el del sistema). */
  original: string;
  /** Lo que escribió el negocio; vacío = se usa el de siempre. */
  value: string;
  error: string | null;
  onChange: (v: string) => void;
  attachments: Attachment[];
  onAttachmentsChange: (list: Attachment[]) => void;
  /** Si viene, la fila se puede quitar de la lista (la papelera). */
  onDelete?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const changed = value.trim() !== "" && value !== original;
  return (
    <div className="rounded-lg border">
      <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 p-3 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium uppercase">{label}</span>
          <span className="block truncate text-xs text-muted-foreground">{value.trim() || original}</span>
          {attachments.length > 0 && (
            <span className="block truncate text-xs text-text-3">
              Con adjuntos: {attachments.map((a) => attachmentKindLabel(a).toLowerCase()).join(", ")}
            </span>
          )}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {onDelete && (
        <Button type="button" variant="ghost" size="icon" aria-label="Eliminar" className="mr-2 shrink-0" onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
      </div>
      {open && (
        <div className="space-y-1 border-t p-3">
          <Label className="sr-only">{label}</Label>
          <Textarea
            rows={2}
            maxLength={600}
            className="resize-y"
            value={value.trim() ? value : original}
            onChange={(e) => onChange(e.target.value === original ? "" : e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{hint}</p>
          {error && <p className="text-xs text-destructive">{error}</p>}
          {changed && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
              <RotateCcw className="h-4 w-4" /> Volver al texto de siempre
            </Button>
          )}
          <div className="pt-2">
            <AttachmentsEditor value={attachments} onChange={onAttachmentsChange} />
          </div>
        </div>
      )}
    </div>
  );
}
