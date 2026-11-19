"use client";

import { useEffect, useRef } from "react";

type Node = { x: number; y: number; vx: number; vy: number; glow: number; c: string };
type Pulse = { a: number; b: number; t: number; speed: number };

// Colores del logo: cian → azul → violeta → magenta.
const PALETTE = ["26,208,240", "37,99,216", "124,58,237", "212,31,208"];
const LINK_DIST = 150;
const MAX_PULSES = 18;

/**
 * Red neuronal animada para el fondo del login: nodos que derivan despacio,
 * se conectan entre sí y mandan destellos de luz por las conexiones. Es
 * decorativa (aria-hidden, sin eventos de puntero). Se pausa con la pestaña
 * oculta y, con «reducir movimiento», dibuja un solo cuadro estático.
 */
export function NeuralBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let nodes: Node[] = [];
    let pulses: Pulse[] = [];
    let raf = 0;
    let last = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Densidad constante: menos nodos en móvil.
      const count = Math.max(37, Math.min(120, Math.round((w * h) / 12900)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.334,
        vy: (Math.random() - 0.5) * 0.334,
        glow: 0,
        c: PALETTE[Math.floor(Math.random() * PALETTE.length)]!,
      }));
      pulses = [];
    };

    const dark = () => document.documentElement.dataset.theme === "dark";

    const frame = (now: number) => {
      const dt = Math.min(now - last, 50) / 16.67;
      last = now;
      const isDark = dark();
      // Más tenue sobre fondo claro.
      const lineAlpha = isDark ? 0.3 : 0.22;

      ctx.clearRect(0, 0, w, h);

      for (const n of nodes) {
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
        n.glow = Math.max(0, n.glow - 0.02 * dt);
      }

      // Conexiones
      const links: [number, number, number][] = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i]!;
          const b = nodes[j]!;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < LINK_DIST) {
            links.push([i, j, d]);
            const al = (1 - d / LINK_DIST) * lineAlpha;
            const lg = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
            lg.addColorStop(0, `rgba(${a.c},${al})`);
            lg.addColorStop(1, `rgba(${b.c},${al})`);
            ctx.strokeStyle = lg;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Nace un destello nuevo de vez en cuando por una conexión al azar.
      if (!reduced && pulses.length < MAX_PULSES && links.length && Math.random() < 0.106 * dt) {
        const [a, b] = links[Math.floor(Math.random() * links.length)]!;
        pulses.push({ a, b, t: 0, speed: 0.0159 + Math.random() * 0.0199 });
      }

      // Destellos: viajan por la conexión y, al llegar, encienden el nodo
      // destino, que a veces dispara otro destello (efecto de cascada).
      pulses = pulses.filter((p) => {
        p.t += p.speed * dt;
        const a = nodes[p.a]!;
        const b = nodes[p.b]!;
        if (p.t >= 1) {
          b.glow = 1;
          const next = links.filter(([i, j]) => i === p.b || j === p.b);
          if (next.length && Math.random() < 0.55 && pulses.length < MAX_PULSES) {
            const [i, j] = next[Math.floor(Math.random() * next.length)]!;
            pulses.push({ a: p.b, b: i === p.b ? j : i, t: 0, speed: p.speed });
          }
          return false;
        }
        const x = a.x + (b.x - a.x) * p.t;
        const y = a.y + (b.y - a.y) * p.t;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 14);
        g.addColorStop(0, `rgba(${a.c},0.95)`);
        g.addColorStop(1, `rgba(${a.c},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      // Nodos
      for (const n of nodes) {
        ctx.fillStyle = `rgba(${n.c},${(isDark ? 0.7 : 0.55) + n.glow * 0.3})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 1.6 + n.glow * 2.4, 0, Math.PI * 2);
        ctx.fill();
        if (n.glow > 0.05) {
          ctx.fillStyle = `rgba(${n.c},${n.glow * 0.3})`;
          ctx.beginPath();
          ctx.arc(n.x, n.y, 10 + n.glow * 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduced) raf = requestAnimationFrame(frame);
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
  }, []);

  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}
