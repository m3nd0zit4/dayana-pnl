"use client";

import { useEffect, useRef } from "react";

type Props = {
  /** `poca` ≈ 70 copos en escritorio, `mucha` ≈ 190 (la mitad en el móvil). */
  amount: "poca" | "mucha";
};

type Flake = {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** Velocidad de caída propia (los grandes caen más rápido: parecen cerca). */
  fall: number;
  phase: number;
  alpha: number;
};

const RADIUS = 130;

/**
 * Nieve en toda la página, en un lienzo fijo que no recibe clics. Los copos
 * se apartan del cursor (o del dedo) y un clic/toque los sopla hacia fuera.
 * Se apaga sola si la persona pidió menos movimiento o la pestaña no se ve.
 * El color sale de `--cmp-snow` / `--cmp-snow-edge` (la paleta), nunca de un
 * color escrito aquí.
 */
export default function SnowField({ amount }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const css = getComputedStyle(canvas);
    const color = css.getPropertyValue("--cmp-snow").trim() || "white";
    // Borde fino y oscuro: sobre las secciones claras (marfil) el copo claro
    // solo no se veía; sobre las oscuras el borde casi no se nota.
    const edge = css.getPropertyValue("--cmp-snow-edge").trim();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    let flakes: Flake[] = [];
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };

    const make = (initial: boolean): Flake => {
      const r = 0.8 + Math.random() ** 2 * 3.4;
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : -10 - Math.random() * 40,
        r,
        vx: 0,
        vy: 0,
        fall: 0.25 + r * 0.22 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.45 + Math.random() * 0.5,
      };
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const base = amount === "mucha" ? 190 : 70;
      const target = Math.round(base * Math.min(1, w / 1280) + (amount === "mucha" ? 40 : 15));
      if (flakes.length < target) {
        flakes = flakes.concat(Array.from({ length: target - flakes.length }, () => make(true)));
      } else flakes.length = target;
    };

    const onMove = (e: PointerEvent) => {
      pointer.vx = e.clientX - pointer.x;
      pointer.vy = e.clientY - pointer.y;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onLeave = () => {
      pointer.active = false;
      pointer.x = pointer.y = -9999;
    };
    // Un clic o toque «sopla»: los copos cercanos salen disparados hacia fuera.
    const onDown = (e: PointerEvent) => {
      for (const f of flakes) {
        const dx = f.x - e.clientX;
        const dy = f.y - e.clientY;
        const d = Math.hypot(dx, dy);
        if (d < RADIUS * 2.2 && d > 0.1) {
          const push = (1 - d / (RADIUS * 2.2)) * 9;
          f.vx += (dx / d) * push;
          f.vy += (dy / d) * push - 1.5;
        }
      }
    };

    let raf = 0;
    let t = 0;
    const tick = () => {
      t += 0.012;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = 0.8;
      }
      const wind = Math.sin(t * 0.7) * 0.35;
      for (const f of flakes) {
        if (pointer.active) {
          const dx = f.x - pointer.x;
          const dy = f.y - pointer.y;
          const d = Math.hypot(dx, dy);
          if (d < RADIUS && d > 0.1) {
            const k = (1 - d / RADIUS) ** 2;
            f.vx += (dx / d) * k * 1.6 + pointer.vx * k * 0.04;
            f.vy += (dy / d) * k * 1.6 + pointer.vy * k * 0.04;
          }
        }
        f.vx *= 0.94;
        f.vy *= 0.94;
        f.x += f.vx + wind + Math.sin(t * 2 + f.phase) * 0.35 * (f.r / 2);
        f.y += f.vy + f.fall;
        if (f.y > h + 10 || f.x < -30 || f.x > w + 30) Object.assign(f, make(false));
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        if (edge) ctx.stroke();
      }
      pointer.vx *= 0.8;
      pointer.vy *= 0.8;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [amount]);

  return <canvas ref={ref} aria-hidden="true" className="cmp-snowfield" />;
}
