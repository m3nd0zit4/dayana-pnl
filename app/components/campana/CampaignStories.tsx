"use client";

import { useState } from "react";
import { TESTIMONIOS, youtubeEmbedUrl, youtubeThumb } from "@/lib/content/testimonios";
import { Garland } from "./Festive";

// Se reproduce aquí mismo (dueña, 4-dic: «me redirige a YouTube… toca corregir eso»).

/**
 * Historias reales, compactas. La sección de la home de siempre ocupa ~6
 * pantallas con animación fijada al scroll: en una página de un solo objetivo
 * eso aleja el botón y, a mitad de animación, se ve una pantalla negra.
 */
type Props = {
  /** Clase de fondo que decide la portada: degradado (`cmp-tone-N`) o tono alterno. */
  toneClass?: string;
  garland?: boolean;
  /** Color del menú sobre esta sección (`white` en fondos oscuros). */
  navColor?: "white" | "black";
};

export default function CampaignStories({ toneClass = "", garland = false, navColor = "black" }: Props) {
  const items = TESTIMONIOS.slice(0, 3);
  // Un solo video montado a la vez: pulsar otro cambia el que suena.
  const [playing, setPlaying] = useState<number | null>(null);
  return (
    <section
      data-nav-color={navColor}
      aria-labelledby="cmp-stories"
      className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneClass}`}
    >
      {garland && <Garland />}
      <div className="mx-auto max-w-6xl">
        <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
          Historias reales
        </p>
        <h2 id="cmp-stories" className="cmp-reveal mt-3 max-w-2xl font-[font2] text-3xl leading-tight md:text-5xl">
          Personas que ya dieron el primer paso
        </h2>
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {items.map((t) => (
            <li key={t.id} className="cmp-reveal cmp-story overflow-hidden rounded-[var(--radius-3xl)]">
              <div className="relative aspect-video overflow-hidden bg-[var(--cmp-bg)]">
                {playing === t.id ? (
                  <iframe
                    src={youtubeEmbedUrl(t.youtubeId)}
                    title={`Historia de ${t.name}`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    className="absolute inset-0 h-full w-full border-0"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlaying(t.id)}
                    className="group absolute inset-0 block h-full w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cmp-accent)]"
                    aria-label={`Ver la historia de ${t.name}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={youtubeThumb(t.youtubeId)}
                      alt=""
                      loading="lazy"
                      width={480}
                      height={270}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                    />
                    <span
                      aria-hidden
                      className="absolute inset-0 m-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--cmp-bg)]/90 text-[var(--cmp-accent)] transition-transform duration-200 group-hover:scale-110"
                    >
                      <svg viewBox="0 0 24 24" className="ml-1 h-6 w-6" fill="currentColor">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </button>
                )}
              </div>
              <div className="p-6">
                <p className="font-[font1] text-base leading-relaxed text-[var(--cmp-fg)]">“{t.excerpt}”</p>
                <p className="mt-4 font-[font2] text-sm text-[var(--cmp-muted)]">
                  {t.name} · {t.cameFrom}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
