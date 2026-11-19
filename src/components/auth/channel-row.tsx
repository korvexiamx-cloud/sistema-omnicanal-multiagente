/**
 * Fila de canales para la pantalla de entrada: los 4 canales que el operador
 * CRM atiende, con un ícono en el color oficial de su marca para que se
 * distingan de un vistazo.
 */
const CHANNELS = [
  { name: "WhatsApp", icon: WhatsAppGlyph, color: "#25D366" },
  { name: "Instagram", icon: InstagramGlyph, color: "#DD2A7B" },
  { name: "Facebook", icon: FacebookGlyph, color: "#1877F2" },
  { name: "Telegram", icon: TelegramGlyph, color: "#26A5E4" },
] as const;

export function ChannelRow() {
  return (
    <ul className="flex items-center justify-center gap-2.5" aria-label="Canales disponibles">
      {CHANNELS.map(({ name, icon: Icon, color }) => (
        <li
          key={name}
          title={name}
          className="group flex items-center gap-1.5 rounded-full border border-border-strong bg-card/80 px-2.5 py-1.5 text-text-2 shadow-sm transition-colors hover:border-brand hover:text-brand-text"
        >
          <Icon className="h-[15px] w-[15px] shrink-0" style={{ color }} />
          <span className="hidden text-xs font-semibold tracking-tight sm:inline">
            {name}
          </span>
        </li>
      ))}
    </ul>
  );
}

type GlyphProps = { className?: string; style?: React.CSSProperties };

function WhatsAppGlyph({ className, style }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} style={style} aria-hidden>
      <path
        d="M12 3a9 9 0 0 0-7.79 13.47L3 21l4.65-1.19A9 9 0 1 0 12 3Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.6 8.4c-.2.9 0 1.9.9 3.1 1 1.3 2 2.1 3.5 2.6.8.3 1.2-.1 1.5-.5.3-.4.5-.7.9-.6.4.1 1.5.7 1.7.9.2.2.2.5 0 .9-.3.6-1.3 1.3-2.4 1.2-1.6-.1-3.4-1-4.6-2.2-1.2-1.2-2-2.6-2.2-4-.1-1 .4-1.9 1-2.3.3-.2.6-.2.8 0 .2.2.6 1.1.8 1.5.1.2.1.3 0 .4Z"
        fill="currentColor"
      />
    </svg>
  );
}

function InstagramGlyph({ className, style }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id="ig-brand" x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset="0.35" stopColor="#F58529" />
          <stop offset="0.6" stopColor="#DD2A7B" />
          <stop offset="1" stopColor="#8134AF" />
        </linearGradient>
      </defs>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" stroke="url(#ig-brand)" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="3.6" stroke="url(#ig-brand)" strokeWidth="1.6" />
      <circle cx="16.6" cy="7.4" r="1" fill="url(#ig-brand)" />
    </svg>
  );
}

function FacebookGlyph({ className, style }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} style={style} aria-hidden>
      <path
        d="M14.5 21v-7h2.4l.4-3h-2.8V9.2c0-.9.3-1.5 1.6-1.5h1.4V5.1c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8V11H9v3h2.6v7h2.9Z"
        fill="currentColor"
      />
    </svg>
  );
}

function TelegramGlyph({ className, style }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} style={style} aria-hidden>
      <path
        d="M4 11.6 19 5.3c.7-.3 1.4.2 1.1 1.1l-2.7 12.8c-.2.9-.9 1.1-1.5.7l-4-3-2 1.9c-.2.2-.5.3-.7.1l.3-3.6 7-6.4c.3-.3-.1-.4-.4-.2l-8.6 5.4-3.7-1.1c-.9-.3-.9-1 .2-1.4Z"
        fill="currentColor"
      />
    </svg>
  );
}
