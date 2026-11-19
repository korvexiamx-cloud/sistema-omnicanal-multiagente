import { cn } from "@/lib/utils";

/**
 * Esqueletos que se pintan AL INSTANTE al cambiar de sección, mientras el
 * servidor resuelve la página y llegan los datos. Sin estos, una ruta dinámica
 * no se precarga y el clic espera toda la ida y vuelta al servidor antes de
 * mostrar nada. Solo CSS (sin JS ni peticiones); la pulsación respeta
 * `prefers-reduced-motion`.
 */
const bar = "rounded-md bg-subtle motion-safe:animate-pulse";

function SkeletonHeader({ title, action = true }: { title?: string; action?: boolean }) {
  return (
    <header className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
      <div className="flex items-center gap-2">
        {title ? <h2 className="text-[17px] font-bold tracking-tight">{title}</h2> : <div className={cn(bar, "h-5 w-32")} />}
        {action && <div className={cn(bar, "h-8 w-28")} />}
      </div>
      <div className={cn(bar, "hidden h-9 w-56 sm:block")} />
    </header>
  );
}

/** Lista/tabla genérica: encabezado + filas. */
export function ListSkeleton({ title, rows = 8 }: { title?: string; rows?: number }) {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-live="polite">
      <SkeletonHeader title={title} />
      <div className="space-y-2 p-4 sm:p-6">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={cn(bar, "h-12 w-full")} />
        ))}
      </div>
    </div>
  );
}

/** Tablero por columnas (Pipeline). */
export function BoardSkeleton({ title }: { title?: string }) {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-live="polite">
      <SkeletonHeader title={title} />
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden p-3 sm:p-4">
        {Array.from({ length: 4 }, (_, c) => (
          <div key={c} className="flex h-full min-w-[16rem] flex-1 flex-col gap-2 rounded-lg border bg-subtle p-2">
            <div className={cn(bar, "h-5 w-24 bg-background")} />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={cn(bar, "h-20 w-full bg-background")} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Dos o tres paneles (Bandeja, Chat de equipo, Atiéndelo). */
export function PanesSkeleton() {
  return (
    <div className="flex h-full min-h-0" aria-busy="true" aria-live="polite">
      <div className="w-full shrink-0 space-y-2 border-r p-3 sm:w-80">
        <div className={cn(bar, "h-9 w-full")} />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className={cn(bar, "h-9 w-9 shrink-0 rounded-full")} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className={cn(bar, "h-3.5 w-2/3")} />
              <div className={cn(bar, "h-3 w-full")} />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden min-w-0 flex-1 flex-col sm:flex">
        <div className="border-b p-4">
          <div className={cn(bar, "h-5 w-40")} />
        </div>
        <div className="flex-1 space-y-3 p-4">
          <div className={cn(bar, "h-10 w-1/2")} />
          <div className={cn(bar, "ml-auto h-10 w-1/3")} />
          <div className={cn(bar, "h-10 w-2/5")} />
        </div>
      </div>
    </div>
  );
}

/** Tarjetas de resumen (Dashboard, Reportes, cuentas). */
export function CardsSkeleton({ title }: { title?: string }) {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-live="polite">
      <SkeletonHeader title={title} action={false} />
      <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(bar, "h-24")} />
        ))}
        <div className={cn(bar, "h-64 sm:col-span-2 lg:col-span-4")} />
      </div>
    </div>
  );
}
