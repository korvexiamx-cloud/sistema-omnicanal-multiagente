import { CalendarClock, Construction, Facebook, ImagePlus, Instagram, MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Dónde se podrá publicar. Solo informa: nada de esta pantalla guarda ni se conecta todavía. */
const DESTINATIONS = [
  { icon: Facebook, name: "Facebook", detail: "Publicación en tu página" },
  { icon: Instagram, name: "Instagram", detail: "Publicación en tu feed" },
  { icon: Instagram, name: "Historia de Instagram", detail: "Foto o video por 24 h" },
  { icon: Facebook, name: "Historia de Facebook", detail: "Foto o video por 24 h" },
  { icon: MessageCircle, name: "Estado de WhatsApp", detail: "Para quienes te tienen guardado" },
];

export function PublicacionesProximamente() {
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="space-y-4 p-4 sm:p-6">
        <div
          role="status"
          className="flex items-center justify-center gap-3 rounded-lg border-2 border-black px-4 py-5 text-black"
          style={{
            backgroundImage:
              "repeating-linear-gradient(-45deg, #facc15 0 18px, #111111 18px 36px)",
          }}
        >
          <span className="flex items-center gap-2 rounded-md bg-[#facc15] px-4 py-2 text-black">
            <Construction className="h-5 w-5 shrink-0" strokeWidth={2} />
            <span className="text-sm font-black uppercase tracking-widest">Próximamente</span>
          </span>
        </div>

        <section className="rounded-lg border p-5">
          <h3 className="text-[15px] font-bold tracking-tight">Publica en tus redes desde el CRM</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {DESTINATIONS.map(({ icon: Icon, name, detail }) => (
              <div key={name} className="flex items-center gap-3 rounded-lg border bg-subtle/40 p-3 opacity-80">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle text-text-2">
                  <Icon className="h-5 w-5" strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{name}</p>
                  <p className="truncate text-xs text-text-3">{detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Vista previa del editor: deshabilitado, solo para ver cómo va a quedar. */}
        <section aria-label="Vista previa del editor (no disponible todavía)" className="rounded-lg border p-5">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-text-3">Vista previa</p>
          <fieldset disabled className="space-y-3 opacity-60">
            <Textarea rows={4} placeholder="Escribe el texto de tu publicación…" aria-label="Texto de la publicación" />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm">
                <ImagePlus className="h-4 w-4" />
                Agregar foto o video
              </Button>
              <Button type="button" variant="outline" size="sm">
                <CalendarClock className="h-4 w-4" />
                Programar
              </Button>
              <Button type="button" size="sm" className="ml-auto">
                <Send className="h-4 w-4" />
                Publicar
              </Button>
            </div>
          </fieldset>
        </section>
      </div>
    </div>
  );
}
