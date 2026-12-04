/**
 * Adornos del diseño de Navidad: una guirnalda de luces que titilan y unos
 * pocos copos. Sólo CSS (`globals.css`, bloque «Páginas de campaña»); con
 * `prefers-reduced-motion` las luces quedan quietas y no cae nieve.
 */

const SCALLOPS = 6;
const PER_SCALLOP = 3;
const SAG = 22; // px que cuelga el cable en el centro de cada tramo
const BULB_COLORS = ["var(--color-gold)", "var(--color-ivory)", "var(--color-terracotta)"];

const wirePath = (() => {
  const w = 100 / SCALLOPS;
  let d = "M0 2";
  for (let i = 0; i < SCALLOPS; i++) {
    const x0 = i * w;
    d += ` Q${x0 + w / 2} ${2 + SAG * 2} ${x0 + w} 2`;
  }
  return d;
})();

const bulbs = Array.from({ length: SCALLOPS * PER_SCALLOP }, (_, i) => {
  const scallop = Math.floor(i / PER_SCALLOP);
  const t = ((i % PER_SCALLOP) + 0.5) / PER_SCALLOP;
  // Punto de la curva cuadrática (0,2)→(w/2, 2+2·SAG)→(w,2) en t.
  const y = 2 + 2 * t * (1 - t) * (SAG * 2);
  return {
    left: ((scallop + t) / SCALLOPS) * 100,
    top: y + 1,
    color: BULB_COLORS[i % BULB_COLORS.length],
    delay: ((i * 7) % 11) * 0.27,
    speed: 2.2 + ((i * 5) % 7) * 0.25,
  };
});

export const Garland = ({ className = "" }: { className?: string }) => (
  <div className={`cmp-garland ${className}`} style={{ height: `${SAG + 8}px` }} aria-hidden="true">
    <svg viewBox={`0 0 100 ${SAG + 8}`} preserveAspectRatio="none">
      <path
        d={wirePath}
        fill="none"
        style={{ stroke: "color-mix(in oklab, var(--color-gold) 45%, transparent)" }}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
    {bulbs.map((b, i) => (
      <span
        key={i}
        className="cmp-bulb"
        style={
          {
            left: `${b.left}%`,
            top: `${b.top}px`,
            "--bulb": b.color,
            "--tw": `${b.speed}s`,
            "--tw-delay": `${b.delay}s`,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);

const FLAKES = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 2 + (i % 3),
  fall: 14 + ((i * 3) % 9),
  delay: -((i * 13) % 20),
  drift: ((i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 6)),
}));

export const Snow = () => (
  <div className="cmp-snow" aria-hidden="true">
    {FLAKES.map((f, i) => (
      <span
        key={i}
        className="cmp-flake"
        style={
          {
            left: `${f.left}%`,
            width: `${f.size}px`,
            height: `${f.size}px`,
            "--fall": `${f.fall}s`,
            "--fall-delay": `${f.delay}s`,
            "--drift": `${f.drift}px`,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);

const SPARKLES = Array.from({ length: 12 }, (_, i) => ({
  left: (i * 41 + 7) % 96,
  top: (i * 29 + 13) % 90,
  size: 7 + ((i * 5) % 4) * 3,
  speed: 2 + ((i * 3) % 5) * 0.45,
  delay: -((i * 7) % 9) * 0.4,
}));

/** Estrellitas que titilan (sólo con movimiento `viva`; quietas si no). */
export const Sparkles = () => (
  <div className="cmp-sparkles" aria-hidden="true">
    {SPARKLES.map((s, i) => (
      <svg
        key={i}
        viewBox="0 0 24 24"
        className="cmp-sparkle"
        style={
          {
            left: `${s.left}%`,
            top: `${s.top}%`,
            "--s": `${s.size}px`,
            "--tw": `${s.speed}s`,
            "--tw-delay": `${s.delay}s`,
          } as React.CSSProperties
        }
        fill="currentColor"
      >
        <path d="M12 0c.6 5.6 2.4 8 12 12-9.6 4-11.4 6.4-12 12-.6-5.6-2.4-8-12-12 9.6-4 11.4-6.4 12-12z" />
      </svg>
    ))}
  </div>
);
