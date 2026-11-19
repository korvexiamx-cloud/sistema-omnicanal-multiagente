import { slotViews, type CardState, type LoyaltyDesign } from "@/lib/loyalty";

/**
 * La tarjeta dibujada (casillas, sellos y premios). Sin estado ni hooks: la usan igual la página
 * pública del cliente (/t/<token>), el editor del negocio y la vista previa. Los colores vienen del diseño
 * de cada negocio y se aplican en línea (ya validados como #rrggbb).
 */
/** «14 oct»: el día en que se puso el sello. */
function stampDay(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(".", "");
}

export function LoyaltyCardView({
  design,
  card,
  orgName,
  holder,
}: {
  design: LoyaltyDesign;
  card: CardState;
  orgName: string;
  holder?: string;
}) {
  const slots = slotViews(design, card);
  const cols = design.slots <= 8 ? 4 : 5;
  return (
    <div
      className="w-full max-w-md rounded-2xl p-5 shadow-lg"
      style={{ background: design.bg, color: design.fg }}
    >
      <p className="text-center text-xs font-semibold uppercase tracking-[0.2em]" style={{ color: design.accent }}>
        {orgName}
      </p>
      <h2 className="mt-1 text-center text-xl font-semibold leading-tight">{design.title}</h2>
      {holder && <p className="mt-1 text-center text-sm opacity-80">{holder}</p>}

      <div className="mt-4 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {slots.map((s) => (
          <div key={s.n} className="flex flex-col items-center gap-1">
            <div
              className="flex aspect-square w-full items-center justify-center rounded-full text-lg font-bold"
              style={{
                background: s.stamped ? design.accent : "transparent",
                color: s.stamped ? design.bg : design.fg,
                border: `2px ${s.reward ? "solid" : "dashed"} ${design.accent}`,
                opacity: s.stamped ? 1 : 0.75,
              }}
              aria-label={`Casilla ${s.n}${s.stamped ? ", sellada" : ""}${s.reward ? `, premio: ${s.reward}` : ""}`}
            >
              {s.stamped ? design.stampIcon : <span className="text-xs font-semibold opacity-60">{s.n}</span>}
            </div>
            {s.stamped && s.date && (
              <span className="text-center text-[11px] font-medium leading-tight opacity-80">{stampDay(s.date)}</span>
            )}
            {s.reward && (
              <span
                className="text-center text-[10px] font-semibold leading-tight"
                style={{ color: design.accent, textDecoration: s.redeemed ? "line-through" : undefined }}
              >
                {s.reward}
              </span>
            )}
          </div>
        ))}
      </div>

      {design.rule && <p className="mt-4 text-center text-sm font-medium">{design.rule}</p>}
      {design.subtitle && <p className="mt-1 text-center text-xs opacity-80">{design.subtitle}</p>}
      {card.cycles > 0 && (
        <p className="mt-2 text-center text-[11px] opacity-70">
          {card.cycles === 1 ? "1 tarjeta completada" : `${card.cycles} tarjetas completadas`}
        </p>
      )}
      {design.terms && <p className="mt-3 border-t pt-2 text-center text-[10px] opacity-60" style={{ borderColor: design.accent }}>{design.terms}</p>}
    </div>
  );
}
