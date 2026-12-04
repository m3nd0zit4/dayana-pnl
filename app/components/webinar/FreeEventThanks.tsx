"use client";

import { ArrowRight, CalendarPlus, Check, Download, MessageCircle, Sparkles as SparkleIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import CampaignCta from "@/app/components/campana/CampaignCta";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import SnowField from "@/app/components/campana/SnowField";
import Footer from "@/app/components/home/Footer";
import LocalScheduleChips from "@/app/components/datetime/LocalScheduleChips";
import { EVENT_NAME_STORAGE_KEY } from "@/app/components/leads/LeadCaptureForm";
import EventCountdown, { useEventPhase } from "@/app/components/webinar/EventCountdown";
import { useReveal } from "@/app/components/campana/Reveal";
import { downloadIcs, googleCalendarUrl } from "@/app/components/webinar/event-calendar";
import { heroIsDark, navColorFor, type FreeEventView } from "@/app/components/webinar/event-view";
import { buildWhatsAppUrl } from "@/lib/contact";
import { FREE_TIER_ITEMS, type FreeEventPremium } from "@/lib/free-event-premium/rules";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";

type Props = {
  event: FreeEventView;
  premium: FreeEventPremium | null;
  userCountry?: string | null;
  design: CampaignDesign;
  style: CampaignStyle;
  image: string;
  imageWide: string;
  imageAlt: string;
};

/** Origen del clic de WhatsApp en esta página (`/api/whatsapp/click`). */
const WA_TRACK = "evento-gracias";

const noopSubscribe = () => () => {};
const readName = () => {
  try {
    const raw = sessionStorage.getItem(EVENT_NAME_STORAGE_KEY);
    return raw?.trim() ? raw.trim().split(/\s+/)[0].slice(0, 40) : null;
  } catch {
    return null;
  }
};

/** El nombre que dejó en el formulario (sólo en este navegador, nunca en la URL). */
const useRegisteredName = () => useSyncExternalStore(noopSubscribe, readName, () => null);

const scrollToId = (id: string) => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
};

/**
 * La página después de inscribirse, como el `/confirmacion/` de la
 * referencia: confirmación con la cuenta regresiva, confirmar por WhatsApp,
 * guardarlo en el calendario, (si hay) el cupo premium al lado del gratis,
 * una nota de Dayana y el cierre. Nunca muestra el enlace de la reunión.
 */
const FreeEventThanks = ({ event, premium, userCountry, design, style, image, imageWide, imageAlt }: Props) => {
  const name = useRegisteredName();
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const startIso = event.startsAtIso && event.startsAtHasTime ? event.startsAtIso : null;
  const phase = useEventPhase(startIso);
  const showCountdown = startIso !== null && phase !== "after";
  const waUrl = buildWhatsAppUrl(`Hola Dayana, me inscribí a «${event.headline}» y confirmo mi lugar.`);
  const gcal = googleCalendarUrl(event);

  let idx = 0;
  const tonePasos = sectionToneClass(style.palette, "seccion", idx++);
  const toneCupos = premium ? sectionToneClass(style.palette, "seccion", idx++) : "";
  const toneNota = sectionToneClass(style.palette, "seccion", idx++);
  const toneCierre = sectionToneClass(style.palette, "cierre", 0);

  // Secundarios: sólidos y claros, con texto oscuro (sin fondo translúcido).
  const ghostBtn = "cmp-btn-soft";
  const chip = "cmp-chip";
  const revealRef = useReveal<HTMLDivElement>(style.motion !== "ninguna");

  const calendarButtons = (center = false) => (
    <div className={`flex flex-wrap gap-3 ${center ? "justify-center" : ""}`}>
      {gcal && (
        <a href={gcal} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
          <CalendarPlus aria-hidden="true" className="h-5 w-5" />
          Google Calendar
          <span className="sr-only"> (se abre en otra pestaña)</span>
        </a>
      )}
      <button type="button" onClick={() => downloadIcs(event)} className={ghostBtn}>
        <Download aria-hidden="true" className="h-5 w-5" />
        Apple u Outlook (.ics)
      </button>
    </div>
  );

  const waButton = (
    <CampaignCta href={waUrl} external track={WA_TRACK}>
      <MessageCircle aria-hidden="true" className="h-5 w-5" />
      Confirmar por WhatsApp
    </CampaignCta>
  );

  return (
    <div
      ref={revealRef}
      style={{ "--cmp-tone-last": "var(--cmp-tone-4)" } as React.CSSProperties}
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main>
        {/* ── 1. Listo: tu lugar está reservado (+ la oferta premium, lo
            primero que se ve). En el computador la foto ancha va detrás y el
            velo sólo cubre la columna del texto; en el celular la foto va
            como bloque propio arriba, con la cara a la vista. ─────────── */}
        <section
          id="gr-hero"
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="gr-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          <div aria-hidden="true" className="absolute inset-0 -z-10 hidden lg:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageWide} alt="" className="h-full w-full object-cover object-[78%_26%]" />
            <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,var(--cmp-hero-bg)_36%,color-mix(in_oklab,var(--cmp-hero-bg)_70%,transparent)_48%,transparent_62%)]" />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}

          <div className="relative pt-16 lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image}
              alt={imageAlt}
              className="aspect-[16/11] max-h-[34svh] w-full object-cover object-[50%_14%]"
            />
            <div aria-hidden="true" className="cmp-photo-fade absolute inset-0" />
          </div>
          <span className="sr-only hidden lg:inline">{imageAlt}</span>

          <div className="relative z-[3] mx-auto max-w-7xl px-5 pb-16 sm:px-8 lg:px-12 lg:pb-24 lg:pt-32">
            <div className="-mt-10 flex max-w-[40rem] flex-col items-start lg:mt-0">
              <span
                className="cmp-enter inline-flex items-center gap-2 rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-3.5 py-1.5 font-[font2] text-sm text-[var(--cmp-pill-fg)]"
                style={{ "--d": "60ms" } as React.CSSProperties}
              >
                <Check aria-hidden="true" className="h-4 w-4" />
                Inscripción recibida
              </span>
              <h1
                id="gr-title"
                className="cmp-enter mt-4 text-balance font-[font2] text-[2.1rem] leading-[1.04] tracking-[-0.02em] sm:text-5xl lg:mt-5 lg:text-[3.3rem]"
                style={{ "--d": "140ms" } as React.CSSProperties}
              >
                ¡Listo{name ? `, ${name}` : ""}! Tu lugar está reservado
              </h1>
              <p
                className="cmp-enter mt-4 max-w-[46ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] md:text-lg"
                style={{ "--d": "200ms" } as React.CSSProperties}
              >
                Te esperamos en «{event.headline}». El enlace para entrar te llega por correo y por WhatsApp.
              </p>

              {premium && (
                <article
                  aria-labelledby="gr-offer-title"
                  className="cmp-enter cmp-offer cmp-on-light mt-6 w-full max-w-[36rem] p-5 sm:p-6"
                  style={{ "--d": "240ms" } as React.CSSProperties}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 font-[font2] text-[0.7rem] uppercase tracking-[0.16em] text-[var(--cmp-offer-accent)]">
                      <SparkleIcon aria-hidden="true" className="h-3.5 w-3.5" />
                      Súmale más a tu lugar
                    </p>
                    {premium.ribbon && <span className="cmp-offer-badge">{premium.ribbon}</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
                    <h2 id="gr-offer-title" className="font-[font2] text-xl leading-tight sm:text-2xl">
                      {premium.title}
                    </h2>
                    <p className="flex items-baseline gap-2.5">
                      {premium.compareAtLabel && (
                        <s className="font-[font1] text-sm opacity-60">
                          <span className="sr-only">Antes </span>
                          {premium.compareAtLabel}
                        </s>
                      )}
                      <span className="font-[font2] text-3xl tracking-[-0.02em] text-[var(--cmp-offer-accent)]">{premium.priceLabel}</span>
                    </p>
                  </div>
                  <ul className="mt-3 grid gap-1.5 font-[font1] text-sm sm:text-[0.95rem]">
                    {premium.extras.slice(0, 3).map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cmp-offer-accent)]" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <CampaignCta href={premium.checkoutPath} external={false} size="md" className="min-h-12! px-6! text-base!">
                      {premium.ctaLabel}
                      <ArrowRight aria-hidden="true" className="h-5 w-5" />
                    </CampaignCta>
                    <button
                      type="button"
                      onClick={() => scrollToId("gr-cupos")}
                      className="font-[font2] text-sm underline underline-offset-4 opacity-75 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--cmp-offer-accent)]"
                    >
                      Ver qué incluye
                    </button>
                  </div>
                </article>
              )}

              {/* El paso que falta: confirmar por WhatsApp. */}
              <div
                className="cmp-enter mt-6 flex w-full max-w-[36rem] flex-wrap items-center gap-x-4 gap-y-3"
                style={{ "--d": "300ms" } as React.CSSProperties}
              >
                {waButton}
                <span className="font-[font1] text-sm text-[var(--cmp-hero-muted)]">
                  Te falta un paso: confírmalo con un toque.
                </span>
              </div>

              {event.startsAtIso && (
                <div className="cmp-enter mt-6 flex flex-wrap gap-2.5" style={{ "--d": "340ms" } as React.CSSProperties}>
                  <LocalScheduleChips
                    startsAtIso={event.startsAtIso}
                    hasTime={event.startsAtHasTime}
                    userCountry={userCountry}
                    chipClassName={chip}
                  />
                </div>
              )}
              {showCountdown && startIso && <EventCountdown to={startIso} variant="compact" className="cmp-enter mt-6" />}
            </div>
          </div>
        </section>

        {/* ── 2 y 3. Confirmar por WhatsApp · guardarlo en el calendario ── */}
        <section
          id="gr-pasos"
          data-nav-color={navColorFor(tonePasos, dark)}
          aria-label="Tus próximos pasos"
          className={`relative px-5 py-20 sm:px-8 md:py-24 lg:px-12 ${tonePasos}`}
        >
          {style.garland && <Garland />}
          <div className={`mx-auto grid max-w-6xl gap-6 ${gcal ? "md:grid-cols-2" : "max-w-3xl"}`}>
            <article id="gr-whatsapp" className="cmp-reveal cmp-story scroll-mt-28 rounded-[var(--radius-3xl)] p-7 md:p-9">
              <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">Paso 1 · Confirma tu lugar</p>
              <h2 className="mt-3 font-[font2] text-2xl leading-tight md:text-3xl">Confírmalo por WhatsApp</h2>
              <p className="mt-3 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">
                Escríbenos con un toque: el mensaje ya va escrito. Por ahí te llegan los recordatorios y el enlace para entrar,
                y puedes preguntarnos lo que necesites.
              </p>
              <div className="mt-6">{waButton}</div>
            </article>

            {gcal && (
              <article id="gr-calendario" className="cmp-reveal cmp-story scroll-mt-28 rounded-[var(--radius-3xl)] p-7 md:p-9">
                <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">Paso 2 · Que no se te pase</p>
                <h2 className="mt-3 font-[font2] text-2xl leading-tight md:text-3xl">Guárdalo en tu calendario</h2>
                <p className="mt-3 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">
                  Con un aviso 30 minutos antes. El enlace para entrar no va en el calendario: te llega por correo y por
                  WhatsApp.
                </p>
                <div className="mt-6">{calendarButtons()}</div>
              </article>
            )}
          </div>
        </section>

        {/* ── 4. Gratis o Premium (sólo si el evento tiene cupo premium) ── */}
        {premium && (
          <section
            id="gr-cupos"
            data-nav-color={navColorFor(toneCupos, dark)}
            aria-labelledby="gr-cupos-title"
            className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneCupos}`}
          >
            {style.garland && <Garland />}
            <div className="mx-auto max-w-5xl">
              <div className="mx-auto max-w-2xl text-center">
                <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">Tu cupo</p>
                <h2 id="gr-cupos-title" className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
                  Gratis o Premium: tú eliges
                </h2>
              </div>
              <div className="mt-12 grid items-stretch gap-6 md:grid-cols-2">
                {/* Gratis: lo que ya tiene. */}
                <article className="cmp-reveal flex flex-col rounded-[var(--radius-3xl)] border border-[var(--cmp-line)] p-7 md:p-9">
                  <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-muted)]">{event.priceLabel}</p>
                  <h3 className="mt-3 font-[font2] text-2xl leading-tight">Tu cupo gratis — ya lo tienes</h3>
                  <ul className="mt-6 space-y-3 font-[font1] text-base">
                    {FREE_TIER_ITEMS.map((item) => (
                      <li key={item} className="flex items-start gap-3">
                        <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cmp-muted)]" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => scrollToId("gr-whatsapp")}
                    className="mt-auto self-start pt-8 font-[font2] text-sm text-[var(--cmp-muted)] underline underline-offset-4 outline-none hover:text-[var(--cmp-fg)] focus-visible:ring-2 focus-visible:ring-[var(--cmp-accent)]"
                  >
                    Sigo con el cupo gratis
                  </button>
                </article>

                {/* Premium: destacado. */}
                <article className="cmp-reveal cmp-offer cmp-on-light flex flex-col p-7 md:p-9">
                  {premium.ribbon && <span className="cmp-offer-badge mb-4 self-start">{premium.ribbon}</span>}
                  <h3 className="font-[font2] text-2xl leading-tight">{premium.title}</h3>
                  <p className="mt-2 font-[font1] text-base leading-relaxed opacity-80">{premium.pitch}</p>
                  <p className="mt-5 flex flex-wrap items-baseline gap-x-3">
                    {premium.compareAtLabel && (
                      <s className="font-[font1] text-base opacity-60">
                        <span className="sr-only">Antes </span>
                        {premium.compareAtLabel}
                      </s>
                    )}
                    <span className="font-[font2] text-4xl tracking-[-0.02em] text-[var(--cmp-offer-accent)]">{premium.priceLabel}</span>
                  </p>
                  <p className="mt-6 font-[font2] text-sm">Todo lo del gratis, y además:</p>
                  <ul className="mt-3 space-y-3 font-[font1] text-base">
                    {premium.extras.map((item) => (
                      <li key={item} className="flex items-start gap-3">
                        <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cmp-offer-accent)]" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-8">
                    <CampaignCta href={premium.checkoutPath} external={false} block>
                      {premium.ctaLabel}
                      <ArrowRight aria-hidden="true" className="h-5 w-5" />
                    </CampaignCta>
                  </div>
                </article>
              </div>
            </div>
          </section>
        )}

        {/* ── 5. Una nota de Dayana ────────────────────────────────────── */}
        <section
          id="gr-nota"
          data-nav-color={navColorFor(toneNota, dark)}
          aria-label="Una nota de Dayana"
          className={`relative px-5 py-20 sm:px-8 md:py-24 lg:px-12 ${toneNota}`}
        >
          {style.garland && <Garland />}
          <figure className="cmp-reveal mx-auto flex max-w-3xl flex-col items-center gap-8 text-center md:flex-row md:text-left">
            <div className="h-32 w-32 shrink-0 overflow-hidden rounded-full ring-2 ring-[var(--cmp-accent)] ring-offset-4 ring-offset-transparent">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/dayana-photos/opt/IMG_4007-600.webp"
                alt="Dayana Beltrán"
                width={600}
                height={800}
                loading="lazy"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <div>
              <blockquote className="font-[font2] text-2xl leading-snug md:text-[1.75rem]">
                «Conéctate unos minutos antes, desde un lugar tranquilo y con algo para escribir. Este rato es para ti, y lo
                vamos a aprovechar.»
              </blockquote>
              <figcaption className="mt-4 font-[font1] text-base text-[var(--cmp-muted)]">Dayana Beltrán, coach</figcaption>
            </div>
          </figure>
        </section>

        {/* ── 6. Cierre: la cuenta y los dos pasos otra vez ────────────── */}
        <section
          id="gr-cierre"
          data-nav-color="white"
          aria-labelledby="gr-final"
          className={`relative overflow-hidden bg-[var(--cmp-band-bg)] px-5 py-24 text-[var(--cmp-band-fg)] sm:px-8 md:py-28 lg:px-12 ${toneCierre}`}
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <div className="cmp-reveal relative z-[2] mx-auto flex max-w-3xl flex-col items-center text-center">
            <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-band-muted)]">
              {event.eventLabel} · {event.priceLabel}
            </p>
            <h2 id="gr-final" className="mt-4 text-balance font-[font2] text-3xl leading-[1.06] tracking-[-0.02em] md:text-5xl">
              Nos vemos en «{event.headline}»
            </h2>
            {showCountdown && startIso && <EventCountdown to={startIso} className="mt-9 flex flex-col items-center" />}
            <div className="mt-10 flex flex-col items-center gap-4">
              {waButton}
              {gcal && calendarButtons(true)}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default FreeEventThanks;
