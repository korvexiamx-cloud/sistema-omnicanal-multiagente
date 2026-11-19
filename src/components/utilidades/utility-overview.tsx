import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { UtilityIconView } from "@/components/utilidades/utility-icon";

/** Lo que el resumen necesita de cada herramienta del giro (datos planos: no importa el registro de giros). */
export type OverviewUtility = {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** Calculadora (se arma en el navegador) o formato (se llena por contacto y se descarga en PDF). */
  kind: "calculadora" | "formato";
  /** Campos que se llenan, en un formato. */
  fields: number;
};

/**
 * Resumen de las herramientas del giro: tarjetas con ícono, qué hace cada una y si es un formato o una calculadora.
 * Es la primera pestaña de Utilidades; las demás son las herramientas.
 */
export function UtilityOverview({
  giro,
  examples,
  utilities,
}: {
  giro: string;
  examples: string;
  utilities: OverviewUtility[];
}) {
  const formatos = utilities.filter((u) => u.kind === "formato");
  const calculadoras = utilities.filter((u) => u.kind === "calculadora");
  const totalCampos = formatos.reduce((n, u) => n + u.fields, 0);
  return (
    <div className="space-y-6">
      <header className="rounded-xl border bg-card p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-text">Herramientas de tu giro</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{giro}</h1>
        {examples && <p className="mt-1 text-sm text-text-3">{examples}</p>}
        <dl className="mt-4 grid grid-cols-3 gap-3 text-center sm:max-w-md">
          <Stat label={utilities.length === 1 ? "Herramienta" : "Herramientas"} value={utilities.length} />
          <Stat label={formatos.length === 1 ? "Formato" : "Formatos"} value={formatos.length} />
          <Stat label={calculadoras.length === 1 ? "Calculadora" : "Calculadoras"} value={calculadoras.length} />
        </dl>
        <p className="mt-4 text-sm text-text-2">
          Los <strong>formatos</strong> se llenan por contacto, se guardan en su ficha y se descargan en PDF
          {totalCampos > 0 ? ` (${totalCampos} campos en total)` : ""}. Las <strong>calculadoras</strong> resuelven una cuenta rápida en el navegador y no guardan nada.
        </p>
      </header>

      {formatos.length > 0 && <Group title="Formatos" items={formatos} />}
      {calculadoras.length > 0 && <Group title="Calculadoras" items={calculadoras} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-subtle px-3 py-2">
      <dd className="text-xl font-bold leading-none">{value}</dd>
      <dt className="mt-1 text-xs text-text-3">{label}</dt>
    </div>
  );
}

function Group({ title, items }: { title: string; items: OverviewUtility[] }) {
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-text-3">{title}</h2>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((u) => (
          <li key={u.id}>
            <Link
              href={`/utilidades/${u.id}`}
              className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-subtle text-brand-text">
                  <UtilityIconView icon={u.icon} className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold leading-snug">{u.name}</span>
                  <span className="mt-0.5 block text-sm text-text-3">{u.description}</span>
                </span>
              </span>
              <span className="mt-auto flex items-center justify-between pt-1 text-xs text-text-3">
                <span>{u.kind === "formato" ? `${u.fields} campos` : "Cálculo en el momento"}</span>
                <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
                  Abrir <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
