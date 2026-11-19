/**
 * Marco de una página de configuración movida al menú lateral: título propio y
 * contenido a todo el ancho del área, con el scroll de la página (mismo patrón
 * que el Dashboard). Sustituye al contenedor «Configuración» de Ajustes.
 */
export function PageShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
      </header>
      <div className="p-4 sm:p-6">{children}</div>
    </div>
  );
}
