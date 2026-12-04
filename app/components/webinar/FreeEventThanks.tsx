"use client";

import { ArrowRight, CalendarPlus, Check, Download, Laptop, MessageCircle, NotebookPen, Sparkles as SparkleIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import CampaignCta from "@/app/components/campana/CampaignCta";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import SnowField from "@/app/components/campana/SnowField";
import Footer from "@/app/components/home/Footer";
import LocalScheduleChips from "@/app/components/datetime/LocalScheduleChips";
import { EVENT_NAME_STORAGE_KEY } from "@/app/components/leads/LeadCaptureForm";
import ConfirmationMedia from "@/app/components/webinar/ConfirmationMedia";
import EventCountdown, { LiveNowPill, useEventPhase } from "@/app/components/webinar/EventCountdown";
import { useReveal } from "@/app/components/campana/Reveal";
import { downloadIcs, googleCalendarUrl } from "@/app/components/webinar/event-calendar";
import { heroIsDark, navColorFor, type FreeEventView } from "@/app/components/webinar/event-view";
import { buildWhatsAppUrl } from "@/lib/contact";
import type { FreeEventConfirmation } from "@/lib/free-event-confirmation/rules";
import type { FreeEventPremium } from "@/lib/free-event-premium/rules";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";

type Props = {
  event: FreeEventView;
  premium: FreeEventPremium | null;
  /** Video opcional de Dayana (`free_event.confirmation.<id>`); sin él, su foto. */
  video: FreeEventConfirmation | null;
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

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

/**
 * La página después de inscribirse a un evento GRATUITO, con la lógica del
 * `/confirmacion/` de la referencia pero más directa:
 *
 * 1. Primera pantalla: «¡Listo! Tu lugar está reservado», el mensaje de Dayana
 *    (video si el evento lo tiene, si no su foto) y UN solo siguiente paso:
 *    confirmar por WhatsApp. Sin precios.
 * 2. Los pasos prácticos: WhatsApp, calendario (Google + .ics), qué preparar.
 * 3. Sólo si el evento tiene cupo premium encendido: la propuesta de valor
 *    (qué suma y por qué), con el precio DENTRO de la tarjeta de la oferta.
 * 4. Cierre con la cuenta regresiva (o «En vivo ahora»).
 *
 * Nunca muestra el enlace de la reunión: llega por correo y WhatsApp.
 */
const FreeEventThanks = ({ event, premium, video, userCountry, design, style, image, imageAlt }: Props) => {
  const name = useRegisteredName();
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const navidad = design === "navidad";
  const startIso = event.startsAtIso && event.startsAtHasTime ? event.startsAtIso : null;
  const phase = useEventPhase(startIso);
  const live = phase === "live";
  const showCountdown = startIso !== null && phase !== "after";
  const waUrl = buildWhatsAppUrl(`Hola Dayana, me inscribí a «${event.headline}» y confirmo mi lugar.`);
  const gcal = googleCalendarUrl(event);

  let idx = 0;
  const tonePasos = sectionToneClass(style.palette, "seccion", idx++);
  const toneOferta = premium ? sectionToneClass(style.palette, "seccion", idx++) : "";
  const toneCierre = sectionToneClass(style.palette, "cierre", 0);

  const revealRef = useReveal<HTMLDivElement>(style.motion !== "ninguna");

  const calendarButtons = (center = false) => (
    <div className={`flex flex-wrap gap-3 ${center ? "justify-center" : ""}`}>
      {gcal && (
        <a href={gcal} target="_blank" rel="noopener noreferrer" className="cmp-btn-soft">
          <CalendarPlus aria-hidden="true" className="h-5 w-5" />
          Google Calendar
          <span className="sr-only"> (se abre en otra pestaña)</span>
        </a>
      )}
      <button type="button" onClick={() => downloadIcs(event)} className="cmp-btn-soft">
        <Download aria-hidden="true" className="h-5 w-5" />
        Apple u Outlook (.ics)
      </button>
    </div>
  );

  const waButton = (size: "md" | "lg" = "lg") => (
    <CampaignCta href={waUrl} external track={WA_TRACK} size={size}>
      <MessageCircle aria-hidden="true" className="h-5 w-5" />
      Confirmar por WhatsApp
    </CampaignCta>
  );

  const prepare = [
    { icon: Laptop, text: "Conéctate unos minutos antes, desde el computador o el celular." },
    { icon: NotebookPen, text: "Busca un lugar tranquilo y ten algo para escribir." },
    { icon: MessageCircle, text: "El enlace para entrar te llega por correo y por WhatsApp (revisa también el spam)." },
  ];

  return (
    <div
      ref={revealRef}
      style={{ "--cmp-tone-last": "var(--cmp-tone-4)" } as React.CSSProperties}
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main>
        {/* ── 1. Listo + el mensaje de Dayana + UN paso: WhatsApp ─────────
            Celular: texto, video/foto, botón. Computador: texto y botón a
            la izquierda, el video/foto a la derecha. Sin precios aquí. */}
        <section
          id="gr-hero"
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="gr-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}

          <div className="relative z-[3] mx-auto grid max-w-6xl gap-x-14 gap-y-6 px-5 pb-14 pt-24 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-12 lg:pb-24 lg:pt-36">
            <div className="flex flex-col items-start lg:col-start-1 lg:row-start-1 lg:self-end">
              {live ? (
                <LiveNowPill className="cmp-enter" />
              ) : (
                <span
                  className="cmp-enter inline-flex items-center gap-2 rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-3.5 py-1.5 font-[font2] text-sm text-[var(--cmp-pill-fg)]"
                  style={d(60)}
                >
                  <Check aria-hidden="true" className="h-4 w-4" />
                  Inscripción recibida
                </span>
              )}
              <h1
                id="gr-title"
                className="cmp-enter mt-4 text-balance font-[font2] text-[2.1rem] leading-[1.04] tracking-[-0.02em] sm:text-5xl lg:mt-5 lg:text-[3.3rem]"
                style={d(140)}
              >
                ¡Listo{name ? `, ${name}` : ""}! Tu lugar está reservado
              </h1>
              <p
                className="cmp-enter mt-4 max-w-[46ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] md:text-lg"
                style={d(200)}
              >
                {live
                  ? `«${event.headline}» ya empezó: entra con el enlace que te llegó por correo y por WhatsApp.`
                  : video
                    ? `Te esperamos en «${event.headline}». Antes, mira este mensaje corto de Dayana.`
                    : `Te esperamos en «${event.headline}». El enlace para entrar te llega por correo y por WhatsApp.`}
              </p>
            </div>

            <ConfirmationMedia
              video={video}
              image={image}
              imageAlt={imageAlt}
              navidad={navidad}
              className="cmp-enter w-full lg:col-start-2 lg:row-span-2 lg:row-start-1"
            />

            {/* El único siguiente paso de la primera pantalla. */}
            <div className="cmp-enter flex flex-col items-start lg:col-start-1 lg:row-start-2 lg:self-start" style={d(300)}>
              <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-pill-fg)]">
                Te falta un paso
              </p>
              <div className="mt-3 flex w-full flex-wrap items-center gap-x-4 gap-y-3">
                {waButton()}
              </div>
              <p className="mt-3 max-w-[40ch] font-[font1] text-sm text-[var(--cmp-hero-muted)]">
                Confírmalo con un toque: el mensaje ya va escrito y por ahí te llegan los recordatorios.
              </p>
              {event.startsAtIso && (
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <LocalScheduleChips
                    startsAtIso={event.startsAtIso}
                    hasTime={event.startsAtHasTime}
                    userCountry={userCountry}
                    chipClassName="cmp-chip"
                  />
                </div>
              )}
              {showCountdown && !live && startIso && (
                <EventCountdown to={startIso} variant="inline" className="mt-4 text-sm text-[var(--cmp-hero-muted)]" />
              )}
            </div>
          </div>
        </section>

        {/* ── 2. Tus próximos pasos: WhatsApp · calendario · qué preparar ── */}
        <section
          id="gr-pasos"
          data-nav-color={navColorFor(tonePasos, dark)}
          aria-labelledby="gr-pasos-title"
          className={`relative px-5 py-20 sm:px-8 md:py-24 lg:px-12 ${tonePasos}`}
        >
          {style.garland && <Garland />}
          <div className="mx-auto max-w-6xl">
            <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">Antes del encuentro</p>
            <h2 id="gr-pasos-title" className="cmp-reveal mt-3 max-w-2xl text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
              Tus próximos pasos
            </h2>
            <ol className={`mt-10 grid gap-6 ${gcal ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
              <li id="gr-whatsapp" className="cmp-reveal cmp-story flex scroll-mt-28 flex-col rounded-[var(--radius-3xl)] p-7 md:p-8">
                <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">Paso 1</p>
                <h3 className="mt-3 font-[font2] text-2xl leading-tight">Confírmalo por WhatsApp</h3>
                <p className="mt-3 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">
                  Por ahí te llegan los recordatorios y el enlace para entrar, y puedes preguntarnos lo que necesites.
                </p>
                <div className="mt-auto pt-6">{waButton("md")}</div>
              </li>

              {gcal && (
                <li id="gr-calendario" className="cmp-reveal cmp-story flex scroll-mt-28 flex-col rounded-[var(--radius-3xl)] p-7 md:p-8">
                  <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">Paso 2</p>
                  <h3 className="mt-3 font-[font2] text-2xl leading-tight">Guárdalo en tu calendario</h3>
                  <p className="mt-3 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">
                    Con un aviso 30 minutos antes, en tu hora local.
                  </p>
                  <div className="mt-auto pt-6">{calendarButtons()}</div>
                </li>
              )}

              <li className="cmp-reveal cmp-story flex flex-col rounded-[var(--radius-3xl)] p-7 md:p-8">
                <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">Paso {gcal ? 3 : 2}</p>
                <h3 className="mt-3 font-[font2] text-2xl leading-tight">Prepárate</h3>
                <ul className="mt-4 space-y-3 font-[font1] text-base leading-relaxed">
                  {prepare.map(({ icon: Icon, text }) => (
                    <li key={text} className="flex items-start gap-3">
                      <Icon aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[var(--cmp-accent)]" />
                      <span className="text-[var(--cmp-muted)]">{text}</span>
                    </li>
                  ))}
                </ul>
                <figure className="mt-auto flex items-center gap-3 border-t border-[var(--cmp-line)] pt-5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/dayana-photos/opt/IMG_4007-600.webp"
                    alt=""
                    width={600}
                    height={800}
                    loading="lazy"
                    className="h-11 w-11 shrink-0 rounded-full object-cover object-top"
                  />
                  <blockquote className="font-[font1] text-sm leading-snug">
                    «Este rato es para ti, y lo vamos a aprovechar.»
                    <span className="block text-[var(--cmp-muted)]">Dayana Beltrán, coach</span>
                  </blockquote>
                </figure>
              </li>
            </ol>
          </div>
        </section>

        {/* ── 3. Cupo premium (opcional): la propuesta de valor; el precio
            sólo dentro de la tarjeta de la oferta, junto a su botón. ───── */}
        {premium && (
          <section
            id="gr-cupos"
            data-nav-color={navColorFor(toneOferta, dark)}
            aria-labelledby="gr-cupos-title"
            className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneOferta}`}
          >
            {style.garland && <Garland />}
            <div className="mx-auto grid max-w-6xl items-start gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
              <div>
                <p className="cmp-reveal inline-flex items-center gap-1.5 font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
                  <SparkleIcon aria-hidden="true" className="h-3.5 w-3.5" />
                  Opcional · si quieres ir más allá
                </p>
                <h2 id="gr-cupos-title" className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
                  {premium.title}
                </h2>
                <p className="cmp-reveal mt-4 max-w-[52ch] font-[font1] text-base leading-relaxed text-[var(--cmp-muted)] md:text-lg">
                  {premium.pitch}
                </p>
                <p className="cmp-reveal mt-8 font-[font2] text-sm">Todo lo de tu cupo gratis, y además:</p>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {premium.extras.map((item) => (
                    <li key={item} className="cmp-reveal cmp-story flex items-start gap-3 rounded-[var(--radius-2xl)] p-4 font-[font1] text-base">
                      <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cmp-accent)]" />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="cmp-reveal mt-6 font-[font1] text-sm text-[var(--cmp-muted)]">
                  Tu cupo gratis ya está reservado y no cambia: esto es sólo si quieres más.
                </p>
              </div>

              <article
                aria-labelledby="gr-offer-title"
                className="cmp-reveal cmp-offer cmp-on-light flex flex-col p-7 md:p-9 lg:sticky lg:top-28"
              >
                {premium.ribbon && <span className="cmp-offer-badge mb-4 self-start">{premium.ribbon}</span>}
                <h3 id="gr-offer-title" className="font-[font2] text-2xl leading-tight">
                  {premium.title}
                </h3>
                <p className="mt-3 flex items-start gap-2 font-[font1] text-sm sm:text-base">
                  <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cmp-offer-accent)]" />
                  El encuentro en vivo y {premium.extras.length === 1 ? "lo que suma" : `las ${premium.extras.length} cosas que suma`} el cupo premium.
                </p>
                <p className="mt-6 flex flex-wrap items-baseline gap-x-3">
                  {premium.compareAtLabel && (
                    <s className="font-[font1] text-base opacity-60">
                      <span className="sr-only">Antes </span>
                      {premium.compareAtLabel}
                    </s>
                  )}
                  <span className="font-[font2] text-4xl tracking-[-0.02em] text-[var(--cmp-offer-accent)]">{premium.priceLabel}</span>
                </p>
                <div className="mt-5">
                  <CampaignCta href={premium.checkoutPath} external={false} block>
                    {premium.ctaLabel}
                    <ArrowRight aria-hidden="true" className="h-5 w-5" />
                  </CampaignCta>
                </div>
                <p className="mt-3 text-center font-[font1] text-xs opacity-70">Pago seguro con PayPal o Mercado Pago.</p>
              </article>
            </div>
          </section>
        )}

        {/* ── 4. Cierre: la cuenta y los dos pasos otra vez ────────────── */}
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
              {waButton()}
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
