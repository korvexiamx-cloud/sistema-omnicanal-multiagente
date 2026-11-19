import { ListSkeleton } from "@/components/page-skeleton";

/** Esqueleto de Tareas mientras el servidor resuelve la página: evita el lienzo en blanco al navegar. */
export default function TasksLoading() {
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <ListSkeleton title="Tareas" rows={6} />
      </div>
    </div>
  );
}
