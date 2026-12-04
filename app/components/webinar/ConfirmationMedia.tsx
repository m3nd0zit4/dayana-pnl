"use client";

import { Play, Volume2 } from "lucide-react";
import { useState } from "react";
import { confirmationEmbedUrl, DEFAULT_VIDEO_TITLE, type FreeEventConfirmation } from "@/lib/free-event-confirmation/rules";

type Props = {
  /** El video del evento (opcional). Sin video, la foto de Dayana. */
  video: FreeEventConfirmation | null;
  /** Foto vertical de Dayana del diseño de temporada. */
  image: string;
  imageAlt: string;
  navidad: boolean;
  className?: string;
};

/**
 * El «mira este mensaje» de la confirmación: el video de Dayana (YouTube, se
 * reproduce aquí mismo al tocarlo, con youtube-nocookie) o, si el evento no
 * tiene video, su foto en el mismo marco. Antes de tocar «play» no se carga
 * nada de YouTube: el póster es la foto del propio sitio.
 */
const ConfirmationMedia = ({ video, image, imageAlt, navidad, className = "" }: Props) => {
  const [playing, setPlaying] = useState(false);
  const title = video?.title ?? DEFAULT_VIDEO_TITLE;
  const vertical = Boolean(video?.vertical);

  const frame = `relative overflow-hidden rounded-[var(--radius-3xl)] bg-[var(--cmp-hero-bg)] ring-1 ring-[var(--cmp-line)] shadow-[0_40px_90px_-40px_var(--cmp-cta-glow),0_24px_60px_-30px_color-mix(in_oklab,var(--color-ink)_55%,transparent)]`;
  // Video: 16:9 (o 9:16 si es un Short, con alto máximo). Foto: más baja en el
  // celular (la cara a la vista sin empujar el botón fuera de la pantalla).
  const box = video
    ? vertical
      ? "aspect-[9/16] h-[min(66svh,34rem)] w-auto max-w-full"
      : "aspect-video w-full"
    : "aspect-[16/10] max-h-[32svh] w-full lg:aspect-[4/5] lg:max-h-none";

  return (
    <figure className={className}>
      {video ? (
        <figcaption className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-[font2] text-sm">
          <span className="text-[var(--cmp-hero-fg)]">{title}</span>
          <span className="inline-flex items-center gap-1.5 font-[font1] text-xs text-[var(--cmp-hero-muted)]">
            <Volume2 aria-hidden="true" className="h-3.5 w-3.5" />
            Activa el sonido
          </span>
        </figcaption>
      ) : null}
      <div className={`${frame} ${vertical ? "mx-auto w-fit max-w-full" : ""}`}>
        {navidad ? (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 z-[2] h-2 bg-[linear-gradient(90deg,var(--color-garnet),var(--color-gold),var(--color-garnet))]"
          />
        ) : null}
        <div className={`relative ${box}`}>
          {video && playing ? (
            <iframe
              src={confirmationEmbedUrl(video.youtubeId)}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="absolute inset-0 h-full w-full border-0"
            />
          ) : video ? (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              className="group absolute inset-0 block h-full w-full cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[var(--cmp-accent)]"
              aria-label={`Ver el video: ${title}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image}
                alt=""
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_18%] transition-transform duration-700 group-hover:scale-[1.03] motion-reduce:transition-none"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-[linear-gradient(to_top,color-mix(in_oklab,var(--color-ink)_62%,transparent),transparent_55%)]"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 m-auto grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full bg-[var(--cmp-cta-bg)] text-[var(--cmp-cta-fg)] shadow-[0_14px_34px_-16px_var(--cmp-cta-glow)] transition-transform duration-200 group-hover:scale-110 motion-reduce:transition-none"
              >
                <Play className="ml-1 h-7 w-7" fill="currentColor" />
              </span>
              <span className="absolute inset-x-0 bottom-0 p-4 text-left font-[font2] text-sm text-[var(--color-ivory)] sm:p-5">
                Toca para ver el mensaje
              </span>
            </button>
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image}
                alt={imageAlt}
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_16%]"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-[linear-gradient(to_top,color-mix(in_oklab,var(--color-ink)_55%,transparent),transparent_45%)]"
              />
              <span className="absolute inset-x-0 bottom-0 p-4 font-[font1] text-sm text-[var(--color-ivory)] sm:p-5">
                <span className="font-[font2]">Dayana Beltrán</span>, coach · te espera en vivo
              </span>
            </>
          )}
        </div>
      </div>
    </figure>
  );
};

export default ConfirmationMedia;
