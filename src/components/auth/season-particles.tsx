"use client";

import { useEffect, useRef } from "react";

type P = { x: number; y: number; vy: number; sway: number; phase: number; size: number; rot: number; vr: number; g: string; a: number };

/**
 * Figuras (emoji) que caen o suben despacio por el fondo del login. Decorativo
 * (aria-hidden, sin eventos). Se pausa con la pestaña oculta y, con «reducir
 * movimiento», dibuja un solo cuadro estático.
 */
export function SeasonParticles({ glyphs, motion }: { glyphs: string[]; motion: "fall" | "rise" }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || glyphs.length === 0) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dir = motion === "fall" ? 1 : -1;
    let w = 0;
    let h = 0;
    let ps: P[] = [];
    let raf = 0;
    let last = 0;

    const spawn = (anywhere: boolean): P => ({
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : dir === 1 ? -30 : h + 30,
      vy: (0.35 + Math.random() * 0.7) * dir,
      sway: 8 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      size: 14 + Math.random() * 18,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.02,
      g: glyphs[Math.floor(Math.random() * glyphs.length)]!,
      a: 0.55 + Math.random() * 0.4,
    });

    // Cada emoji se rasteriza UNA vez a un sprite; dibujar emoji a color con
    // fillText + cambio de fuente en cada cuadro era lo que ponía el login a ~1 fps.
    const SPRITE = 64;
    const sprites = new Map<string, HTMLCanvasElement>();
    for (const g of new Set(glyphs)) {
      const c = document.createElement("canvas");
      c.width = SPRITE;
      c.height = SPRITE;
      const sctx = c.getContext("2d");
      if (!sctx) continue;
      sctx.textAlign = "center";
      sctx.textBaseline = "middle";
      sctx.font = `${SPRITE * 0.8}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      sctx.fillText(g, SPRITE / 2, SPRITE / 2);
      sprites.set(g, c);
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(14, Math.min(28, Math.round((w * h) / 60000)));
      ps = Array.from({ length: count }, () => spawn(true));
    };

    const frame = (now: number) => {
      if (!reduced) raf = requestAnimationFrame(frame);
      if (now - last < 32 && last !== 0 && !reduced) return; // ~30 fps
      const dt = Math.min(now - last, 50) / 16.67;
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i]!;
        p.y += p.vy * dt;
        p.phase += 0.012 * dt;
        p.rot += p.vr * dt;
        if ((dir === 1 && p.y > h + 30) || (dir === -1 && p.y < -30)) {
          ps[i] = spawn(false);
          continue;
        }
        ctx.save();
        ctx.translate(p.x + Math.sin(p.phase) * p.sway, p.y);
        ctx.rotate(Math.sin(p.phase) * 0.35 + p.rot * 0.15);
        ctx.globalAlpha = p.a;
        const sp = sprites.get(p.g);
        if (sp) ctx.drawImage(sp, -p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }
    };

    const start = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else if (!reduced) start();
    };

    resize();
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [glyphs, motion]);

  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}
