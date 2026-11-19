"use client";

import { useSeason } from "@/components/auth/season-provider";
import type { SeasonId } from "@/lib/seasons";

/**
 * Detalle de la temporada sobre el logo (gorro de Santa, sombrero de bruja…).
 * Dibujado en SVG y colocado con porcentajes sobre el ícono "K" del logo, así
 * escala con él. Decorativo (aria-hidden).
 */
const ACCESSORIES: Partial<Record<SeasonId, { box: React.CSSProperties; svg: React.ReactNode }>> = {
  navidad: {
    box: { left: "-1%", top: "-33%", width: "24%", transform: "rotate(-14deg)" },
    svg: (
      <svg viewBox="0 0 100 90">
        <path d="M8 70 C 20 20, 55 4, 82 40 C 88 52, 92 62, 94 70 Z" fill="#dc2626" />
        <path d="M8 70 C 30 58, 66 58, 94 70 L 94 82 C 66 74, 30 74, 8 82 Z" fill="#fff" stroke="#e5e7eb" strokeWidth="2" />
        <circle cx="84" cy="36" r="11" fill="#fff" stroke="#e5e7eb" strokeWidth="2" />
      </svg>
    ),
  },
  halloween: {
    box: { left: "0%", top: "-42%", width: "24%", transform: "rotate(-12deg)" },
    svg: (
      <svg viewBox="0 0 100 100">
        <ellipse cx="50" cy="84" rx="48" ry="11" fill="#4c1d95" />
        <path d="M30 84 L 50 6 L 70 84 Z" fill="#6d28d9" />
        <rect x="31" y="66" width="38" height="10" fill="#f97316" />
        <rect x="46" y="64" width="8" height="14" fill="#fde68a" />
      </svg>
    ),
  },
  "dia-de-muertos": {
    box: { left: "2%", top: "-24%", width: "26%", transform: "rotate(-8deg)" },
    svg: (
      <svg viewBox="0 0 120 50">
        {[10, 30, 50, 70, 90, 110].map((x, i) => (
          <g key={x} transform={`translate(${x} ${i % 2 ? 28 : 22})`}>
            {[0, 60, 120, 180, 240, 300].map((r) => (
              <ellipse key={r} cx="0" cy="-8" rx="5" ry="8" fill={i % 2 ? "#f59e0b" : "#f97316"} transform={`rotate(${r})`} />
            ))}
            <circle r="4" fill="#92400e" />
          </g>
        ))}
      </svg>
    ),
  },
  "ano-nuevo": {
    box: { left: "6%", top: "-40%", width: "20%", transform: "rotate(-10deg)" },
    svg: (
      <svg viewBox="0 0 100 100">
        <path d="M14 94 L 50 8 L 86 94 Z" fill="#facc15" />
        <path d="M30 94 L 42 66 L 58 66 L 70 94 Z" fill="#a855f7" opacity="0.85" />
        <circle cx="50" cy="8" r="9" fill="#f43f5e" />
      </svg>
    ),
  },
  "san-valentin": {
    box: { left: "4%", top: "-30%", width: "20%", transform: "rotate(-10deg)" },
    svg: (
      <svg viewBox="0 0 100 90">
        <path d="M50 84 C 8 52, 10 14, 34 12 C 44 12, 50 20, 50 26 C 50 20, 56 12, 66 12 C 90 14, 92 52, 50 84 Z" fill="#f43f5e" />
      </svg>
    ),
  },
  primavera: {
    box: { left: "4%", top: "-26%", width: "20%" },
    svg: (
      <svg viewBox="0 0 100 100">
        {[0, 72, 144, 216, 288].map((r) => (
          <ellipse key={r} cx="50" cy="28" rx="15" ry="22" fill="#f9a8d4" transform={`rotate(${r} 50 50)`} />
        ))}
        <circle cx="50" cy="50" r="12" fill="#facc15" />
      </svg>
    ),
  },
  "dia-del-nino": {
    box: { left: "6%", top: "-44%", width: "16%", transform: "rotate(-8deg)" },
    svg: (
      <svg viewBox="0 0 60 100">
        <ellipse cx="30" cy="32" rx="24" ry="30" fill="#38bdf8" />
        <path d="M30 62 L 24 70 L 36 70 Z" fill="#0ea5e9" />
        <path d="M30 70 C 24 82, 36 88, 30 98" stroke="#64748b" strokeWidth="2" fill="none" />
        <ellipse cx="21" cy="22" rx="6" ry="9" fill="#fff" opacity="0.4" />
      </svg>
    ),
  },
  "dia-de-las-madres": {
    box: { left: "4%", top: "-26%", width: "20%" },
    svg: (
      <svg viewBox="0 0 100 100">
        {[0, 72, 144, 216, 288].map((r) => (
          <ellipse key={r} cx="50" cy="28" rx="16" ry="22" fill="#fb7185" transform={`rotate(${r} 50 50)`} />
        ))}
        <circle cx="50" cy="50" r="11" fill="#fde68a" />
      </svg>
    ),
  },
  "dia-del-padre": {
    box: { left: "3%", top: "-20%", width: "22%", transform: "rotate(-8deg)" },
    svg: (
      <svg viewBox="0 0 100 60">
        <path d="M8 8 L 44 28 L 8 52 Z" fill="#1d4ed8" />
        <path d="M92 8 L 56 28 L 92 52 Z" fill="#1d4ed8" />
        <rect x="42" y="18" width="16" height="20" rx="4" fill="#1e40af" />
      </svg>
    ),
  },
  verano: {
    box: { left: "4%", top: "-24%", width: "22%" },
    svg: (
      <svg viewBox="0 0 100 50">
        <rect x="6" y="10" width="38" height="26" rx="12" fill="#111827" />
        <rect x="56" y="10" width="38" height="26" rx="12" fill="#111827" />
        <rect x="42" y="16" width="16" height="5" fill="#111827" />
        <path d="M14 16 L 26 16" stroke="#fff" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
  },
  independencia: {
    box: { left: "4%", top: "-24%", width: "22%", transform: "rotate(-10deg)" },
    svg: (
      <svg viewBox="0 0 100 40">
        <rect x="4" y="6" width="30" height="26" fill="#16a34a" />
        <rect x="34" y="6" width="32" height="26" fill="#fff" stroke="#e5e7eb" />
        <rect x="66" y="6" width="30" height="26" fill="#dc2626" />
      </svg>
    ),
  },
  otono: {
    box: { left: "6%", top: "-26%", width: "18%", transform: "rotate(-14deg)" },
    svg: (
      <svg viewBox="0 0 100 100">
        <path d="M50 94 C 6 70, 8 26, 50 6 C 92 26, 94 70, 50 94 Z" fill="#d97706" />
        <path d="M50 90 L 50 22" stroke="#92400e" strokeWidth="3" />
      </svg>
    ),
  },
};

export function SeasonAccessory() {
  const season = useSeason();
  const acc = ACCESSORIES[season.id];
  if (!acc) return null;
  return (
    <span className="pointer-events-none absolute z-10 block" style={acc.box} aria-hidden>
      {acc.svg}
    </span>
  );
}
