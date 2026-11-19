"use client";

import { NeuralBackground } from "@/components/auth/neural-background";
import { SeasonParticles } from "@/components/auth/season-particles";
import { useSeason } from "@/components/auth/season-provider";

/**
 * Fondo del login: la rejilla, los dos resplandores y, encima, la red neuronal
 * de siempre o —en temporada— las figuras de la fecha. Los resplandores y el
 * tono de la rejilla toman los colores de la temporada.
 */
export function AuthBackdrop() {
  const season = useSeason();
  const seasonal = season.id !== "normal";
  const [a, b] = season.glow;
  return (
    <>
      <div
        className="brand-grid absolute inset-0"
        style={seasonal ? { filter: `hue-rotate(${season.gridHue}deg) saturate(1.4)` } : undefined}
        aria-hidden
      />
      <div
        className="brand-glow brand-glow-a"
        style={seasonal ? { background: `radial-gradient(circle, rgba(${a},0.22), transparent 65%)` } : undefined}
        aria-hidden
      />
      <div
        className="brand-glow brand-glow-b"
        style={seasonal ? { background: `radial-gradient(circle, rgba(${b},0.2), transparent 65%)` } : undefined}
        aria-hidden
      />
      {seasonal ? <SeasonParticles key={season.id} glyphs={season.glyphs} motion={season.motion} /> : <NeuralBackground />}
    </>
  );
}
