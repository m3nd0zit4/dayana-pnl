"use client";

import { ArrowRight, Laptop, MessageCircle, Users } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import CampaignStories from "@/app/components/campana/CampaignStories";
import SnowField from "@/app/components/campana/SnowField";
import LocalScheduleChips from "@/app/components/datetime/LocalScheduleChips";
import WorkshopSlotLocalTime from "@/app/components/datetime/WorkshopSlotLocalTime";
import Footer from "@/app/components/home/Footer";
import PortalCheckoutCta from "@/app/components/payments/PortalCheckoutCta";
import PublicProductCard from "@/app/components/productos/PublicProductCard";
import EventCountdown, { useEventPhase } from "@/app/components/webinar/EventCountdown";
import { heroIsDark, navColorFor } from "@/app/components/webinar/event-view";
import { buildWhatsAppUrl } from "@/lib/contact";
import type { Plan } from "@/lib/plans";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";
import { DEFAULT_SCHEDULE_SECTION_TITLE, type WorkshopDetail } from "@/lib/workshops";

type Props = {
  workshop: WorkshopDetail;
  /** Ya resuelto por región y visibilidad (`isPlanVisibleForRegion`) — `null`
   *  significa "nada que cobrar", nunca "cárgalo tú". */
  plan: Plan | null;
  userCountry?: string | null;
  googleEnabled?: boolean;
  /** Informational only — never enforced as a hard cap (same rule as the webinar). */
  capacity?: number | null;
  /** Resuelto en el servidor. "open" solo cuando hay `plan`. "unavailable" es
   *  OPEN sin plan visible para la región del visitante — no es lo mismo que
   *  "closed" (inscripciones cerradas de verdad). */
  state: "open" | "unavailable" | "closed" | "completed";
  /** Diseño y estilo de la temporada (`getCampaignLook`), los mismos del
   *  evento gratuito y del inicio. */
  design: CampaignDesign;
  style: CampaignStyle;
  /** Foto de Dayana del diseño (vertical y ancha). */
  image: string;
  imageWide: string;
  imageAlt: string;
};

const PAGO_ID = "pago";

/** Todos los botones llevan a la tarjeta de pago (o de WhatsApp si no hay precio). */
const scrollToPago = () => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(PAGO_ID)?.scrollIntoView({
    behavior: reduce ? "auto" : "smooth",
    block: "start",
  });
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

/**
 * La página de venta de un taller con la estética de la página del evento
 * gratuito (`FreeEventLanding`): franja con la cuenta regresiva, portada con la
 * foto de Dayana, la tarjeta de pago montada sobre el final de la portada, lo
 * que se trabaja, la estructura del día, quién es Dayana, historias, el cierre
 * con la cuenta grande y una barra fija abajo cuando la tarjeta quedó atrás.
 * Colores sólo de la paleta de campaña (`campana.css`). El cobro, los textos,
 * los estados y el enlace «¿Ya lo compraste?» son los de siempre.
 */
const WorkshopSalesPage = ({
  workshop,
  plan,
  userCountry,
  googleEnabled = false,
  capacity,
  state,
  design,
  style,
  image,
  imageWide,
  imageAlt,
}: Props) => {
  const isColombia = userCountry === "CO";
  const heroTitle = workshop.heroLines.filter(Boolean).join(" ") || workshop.title;
  const editionLabel = workshop.editionLabel || "Taller virtual";
  const whatsappMessage =
    workshop.whatsappMessage?.trim() ||
    `Hola Dayana, me interesa el taller ${workshop.title}.`;
  const whatsappHref = buildWhatsAppUrl(whatsappMessage);

  const statusBadgeLabel =
    state === "open" || state === "unavailable"
      ? "Inscripciones abiertas"
      : state === "completed"
        ? "Taller finalizado"
        : "Inscripciones cerradas";

  const ctaLabel =
    state === "open" ? "Inscribirme y pagar" : "Escríbenos por WhatsApp";

  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  // Cuenta regresiva sólo con una fecha real (con hora) que aún no pasó, y
  // nunca para un taller que ya se realizó o sin inscripciones.
  const startIso =
    workshop.startsAtIso && (state === "open" || state === "unavailable")
      ? workshop.startsAtIso
      : null;
  const phase = useEventPhase(startIso);
  const showCountdown = startIso !== null && phase !== "after";

  // Ritmo de fondos: claro → oscuro → claro → … → cierre (rojo en las oscuras).
  let idx = 0;
  const nextTone = () => sectionToneClass(style.palette, "seccion", idx++);
  const tonePago = nextTone();
  const toneDia = workshop.daySchedule.length > 0 ? nextTone() : "";
  const toneQuien = nextTone();
  const toneHistorias = nextTone();
  const toneCierre = sectionToneClass(style.palette, "cierre", 0);

  // Barra fija: sólo cuando la tarjeta de pago ya subió fuera de la pantalla.
  const cardRef = useRef<HTMLDivElement>(null);
  const [stickyOn, setStickyOn] = useState(false);
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      setStickyOn(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const chip =
    "inline-flex items-center gap-2 rounded-full border border-[var(--cmp-line)] px-3.5 py-2 font-[font1] text-sm";

  return (
    <div
      style={{ "--cmp-tone-last": "var(--cmp-tone-4)" } as React.CSSProperties}
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main>
        {/* ── Franja de arriba: qué es y cuánto falta ───────────────────── */}
        <div
          id="tl-strip"
          data-nav-color={heroDark ? "white" : "black"}
          className="relative z-[3] bg-[var(--cmp-hero-bg)] pt-16 text-[var(--cmp-hero-fg)] lg:pt-20"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 border-y border-[var(--cmp-line)] px-5 py-2.5 text-center font-[font1] text-xs uppercase tracking-[0.14em] sm:text-[0.8rem]">
            <span className="text-[var(--cmp-hero-muted)]">
              {editionLabel} en vivo con Dayana Beltrán ·{" "}
              <strong className="font-[font2] text-[var(--cmp-hero-fg)]">{statusBadgeLabel}</strong>
            </span>
            {showCountdown && startIso && (
              <EventCountdown to={startIso} variant="inline" className="normal-case tracking-normal text-[var(--cmp-pill-fg)]" />
            )}
          </div>
        </div>

        {/* ── Portada ───────────────────────────────────────────────────── */}
        <section
          id="tl-hero"
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="tl-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <picture>
              <source media="(min-width: 1024px)" srcSet={imageWide} />
              <img
                src={image}
                alt=""
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_12%] opacity-90 lg:object-[82%_30%] lg:opacity-70"
              />
            </picture>
            {/* Velo. En el móvil la cara queda arriba a la vista y el texto
                abajo sobre el fondo; en el computador, oscuro a la izquierda. */}
            <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,color-mix(in_oklab,var(--cmp-hero-bg)_35%,transparent)_28%,var(--cmp-hero-bg)_52%)] lg:bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_92%,transparent)_42%,transparent_72%)]" />
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,var(--cmp-hero-bg),transparent)]" />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <span className="sr-only">{imageAlt}</span>

          <div className="relative z-[3] mx-auto flex min-h-[min(88svh,52rem)] max-w-7xl flex-col justify-end px-5 pb-36 pt-[min(42svh,22rem)] sm:px-8 lg:justify-center lg:px-12 lg:pb-44 lg:pt-16">
            <div className="flex max-w-[40rem] flex-col items-start">
              <span
                className="cmp-enter inline-flex items-center gap-3 font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-pill-fg)]"
                style={d(60)}
              >
                <span aria-hidden="true" className="h-0.5 w-6 bg-[var(--cmp-accent)]" />
                {editionLabel} · {statusBadgeLabel}
              </span>
              <h1
                id="tl-title"
                className="cmp-enter mt-5 text-balance font-[font2] text-[2.2rem] leading-[1.03] tracking-[-0.02em] sm:text-5xl lg:text-[3.6rem]"
                style={d(140)}
              >
                {heroTitle}
              </h1>
              {workshop.detailSummary && (
                <p
                  className="cmp-enter mt-5 max-w-[46ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] md:text-lg"
                  style={d(220)}
                >
                  {workshop.detailSummary}
                </p>
              )}
              {workshop.intro?.trim() ? (
                <p
                  className="cmp-enter mt-2 max-w-[46ch] font-[font1] text-sm leading-relaxed text-[var(--cmp-hero-muted)]"
                  style={d(240)}
                >
                  {workshop.intro}
                </p>
              ) : null}
              <div className="cmp-enter mt-6 flex flex-wrap gap-2.5" style={d(280)}>
                {workshop.startsAtIso ? (
                  <LocalScheduleChips
                    startsAtIso={workshop.startsAtIso}
                    hasTime
                    userCountry={userCountry}
                  />
                ) : (
                  <>
                    {workshop.dateLabel ? (
                      <span className={`${chip} capitalize`}>{workshop.dateLabel}</span>
                    ) : null}
                    {workshop.scheduleLabel ? (
                      <span className={chip}>{workshop.scheduleLabel}</span>
                    ) : null}
                  </>
                )}
                <span className={chip}>
                  <Laptop className="h-4 w-4 text-[var(--cmp-accent)]" />
                  En vivo · Online
                </span>
                {capacity ? (
                  <span className={chip}>
                    <Users className="h-4 w-4 text-[var(--cmp-accent)]" />
                    Cupo para {capacity}
                  </span>
                ) : null}
              </div>

              {/* El cupo es una expectativa, no un tope — igual que en el webinar. */}
              {capacity && state === "open" ? (
                <p className="cmp-enter mt-3 font-[font1] text-xs text-[var(--cmp-hero-muted)]" style={d(300)}>
                  La sala está pensada para {capacity} personas. Si se llena
                  escríbenos por WhatsApp y vemos cómo ayudarte.
                </p>
              ) : null}

              <div className="cmp-enter mt-8" style={d(340)}>
                <button type="button" onClick={scrollToPago} className="cmp-btn cmp-btn--lg">
                  {ctaLabel}
                  <ArrowRight aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ── La tarjeta de pago (el ÚNICO cobro) + lo que vas a trabajar ── */}
        <section
          id="tl-pago"
          data-nav-color={navColorFor(tonePago, dark)}
          aria-labelledby={workshop.focusTopics.length > 0 ? "tl-topics" : undefined}
          className={`relative flow-root px-5 pb-20 sm:px-8 md:pb-28 lg:px-12 ${tonePago}`}
        >
          <div
            id={PAGO_ID}
            ref={cardRef}
            className="cmp-enter relative z-[4] mx-auto -mt-24 max-w-[40rem] scroll-mt-28 overflow-hidden rounded-[var(--radius-3xl)] bg-[var(--color-ivory)] text-[var(--color-pine-deep)] shadow-[0_40px_90px_-40px_var(--cmp-cta-glow),0_24px_60px_-30px_color-mix(in_oklab,var(--color-ink)_55%,transparent)] ring-1 ring-[var(--cmp-line)]"
            style={d(400)}
          >
            {/* Cinta de regalo: franja arriba y un lazo al centro. */}
            <div aria-hidden="true" className="h-2.5 bg-[linear-gradient(90deg,var(--cmp-accent),var(--cmp-cta-bg),var(--cmp-accent))]" />
            <svg aria-hidden="true" viewBox="0 0 64 24" className="mx-auto -mt-px h-6 w-16">
              <path d="M32 0 C20 0 14 20 26 18 L32 6 L38 18 C50 20 44 0 32 0Z" className="fill-[var(--cmp-accent)]" />
            </svg>
            <div className="px-5 pb-6 pt-2 sm:px-8 sm:pb-8">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1 font-[font2] text-[0.7rem] uppercase tracking-[0.14em] ${
                    state === "open" || state === "unavailable"
                      ? "bg-[var(--color-pine-deep)] text-[var(--color-ivory)]"
                      : "border border-[color-mix(in_oklab,var(--color-pine-deep)_20%,transparent)] text-[color-mix(in_oklab,var(--color-pine-deep)_75%,transparent)]"
                  }`}
                >
                  {statusBadgeLabel}
                </span>
              </div>

              {state === "open" && plan ? (
                <PublicProductCard
                  plan={plan}
                  isColombia={isColombia}
                  size="sm"
                  action={
                    <Suspense fallback={<div className="mt-6 h-[100px]" aria-hidden />}>
                      <PortalCheckoutCta
                        plan={plan}
                        userCountry={userCountry}
                        isDark={false}
                        googleEnabled={googleEnabled}
                        autopayReturnPath={`/taller-virtual/${workshop.slug}`}
                      />
                    </Suspense>
                  }
                />
              ) : (
                <div>
                  <h2 className="font-[font2] text-2xl leading-tight sm:text-[1.7rem]">{workshop.title}</h2>
                  <p className="mt-3 font-[font1] text-base leading-relaxed opacity-80">
                    {state === "completed"
                      ? "Este taller ya se realizó. Escríbenos por WhatsApp para avisarte de la próxima edición."
                      : state === "unavailable"
                        ? "Este taller aún no tiene precio en tu moneda. Escríbenos y te ayudamos a inscribirte."
                        : "Las inscripciones para esta edición no están abiertas en este momento. Escríbenos por WhatsApp y te avisamos apenas se abra un cupo."}
                  </p>
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cmp-btn cmp-btn--block mt-6"
                  >
                    <MessageCircle aria-hidden="true" className="h-5 w-5" />
                    Escríbenos por WhatsApp
                  </a>
                </div>
              )}

              {/* Alguien que ya compró (p. ej. desde el correo recordatorio)
                  puede llegar aquí sin sesión — este enlace evita que pague
                  otra vez. Vuelve a esta misma página tras iniciar sesión. */}
              <p className="mt-4 text-center font-[font1] text-sm opacity-75">
                <a
                  href={`/acceso?callbackUrl=${encodeURIComponent(`/taller-virtual/${workshop.slug}`)}`}
                  className="underline decoration-current/30 underline-offset-2 transition-opacity hover:opacity-100"
                >
                  ¿Ya lo compraste? Inicia sesión para verlo
                </a>
              </p>
            </div>
          </div>

          {workshop.focusTopics.length > 0 && (
            <div className="relative mx-auto mt-20 max-w-6xl md:mt-28">
              <div className="mx-auto max-w-2xl text-center">
                <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
                  {editionLabel}
                </p>
                <h2 id="tl-topics" className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
                  Lo que vas a trabajar
                </h2>
                {workshop.topicsSectionDescription ? (
                  <p className="cmp-reveal mt-4 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)] md:text-lg">
                    {workshop.topicsSectionDescription}
                  </p>
                ) : null}
              </div>
              <ol className="mt-12 grid gap-4 md:grid-cols-2 md:gap-5">
                {workshop.focusTopics.map((item, i) => (
                  <li
                    key={`${i}-${item}`}
                    className="cmp-reveal cmp-story flex items-start gap-4 rounded-[var(--radius-2xl)] px-5 py-4"
                  >
                    <span
                      aria-hidden="true"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--cmp-accent)] font-[font2] text-sm text-[var(--cmp-cta-fg)]"
                    >
                      {i + 1}
                    </span>
                    <span className="pt-1 font-[font1] text-base leading-snug md:text-lg">{item}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-12 flex justify-center">
                <button type="button" onClick={scrollToPago} className="cmp-btn cmp-btn--lg">
                  {ctaLabel}
                  <ArrowRight aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ── Estructura del día ───────────────────────────────────────── */}
        {workshop.daySchedule.length > 0 && (
          <section
            id="tl-dia"
            data-nav-color={navColorFor(toneDia, dark)}
            aria-labelledby="tl-dia-title"
            className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneDia}`}
          >
            {style.garland && <Garland />}
            <div className="mx-auto max-w-3xl">
              <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
                En vivo · Online
              </p>
              <h2 id="tl-dia-title" className="cmp-reveal mt-3 font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
                {DEFAULT_SCHEDULE_SECTION_TITLE}
              </h2>
              {workshop.scheduleSectionDescription ? (
                <p className="cmp-reveal mt-4 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)] md:text-lg">
                  {workshop.scheduleSectionDescription}
                </p>
              ) : null}
              <ol className="mt-10 border-l border-[var(--cmp-line)]">
                {workshop.daySchedule.map((slot) => (
                  <li
                    key={`${slot.startTime}-${slot.endTime}-${slot.title}`}
                    className="cmp-reveal relative grid gap-1 pb-7 pl-6 last:pb-0 sm:grid-cols-[13rem_1fr] sm:gap-6"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute -left-[0.3rem] top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--cmp-accent)]"
                    />
                    <div className="font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-muted)]">
                      <WorkshopSlotLocalTime
                        slot={slot}
                        startsAtIso={workshop.startsAtIso}
                        scheduleTimezone={workshop.scheduleTimezone}
                        userCountry={userCountry}
                      />
                    </div>
                    <p className="font-[font1] text-base leading-snug md:text-lg">{slot.title}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}

        {/* ── Quién es Dayana ──────────────────────────────────────────── */}
        <section
          id="tl-quien"
          data-nav-color={navColorFor(toneQuien, dark)}
          aria-labelledby="tl-about"
          className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneQuien}`}
        >
          {style.garland && <Garland />}
          <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-12 md:gap-16">
            <div className="cmp-reveal md:col-span-5">
              <div className="mx-auto aspect-[3/4] w-full max-w-[22rem] overflow-hidden rounded-[var(--radius-4xl)] bg-[var(--cmp-surface)]">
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
            </div>
            <div className="cmp-reveal md:col-span-7">
              <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">Quién te acompaña</p>
              <h2 id="tl-about" className="mt-3 font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
                Dayana Beltrán, coach
              </h2>
              <div className="mt-6 max-w-[58ch] space-y-4 font-[font1] text-lg leading-relaxed text-[var(--cmp-muted)]">
                <p>
                  Acompaña a personas que viven con ansiedad o con heridas de abandono y de rechazo a encontrar la raíz
                  de lo que sienten y a soltarla.
                </p>
                <p>En este taller en vivo te guía paso a paso y responde tus preguntas en directo.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Historias reales ─────────────────────────────────────────── */}
        <CampaignStories toneClass={toneHistorias} garland={style.garland} navColor={navColorFor(toneHistorias, dark)} />

        {/* ── Cierre: la cuenta grande y la misma acción ───────────────── */}
        <section
          id="tl-cierre"
          data-nav-color="white"
          aria-labelledby="tl-final"
          className={`relative overflow-hidden bg-[var(--cmp-band-bg)] px-5 pb-24 pt-24 text-[var(--cmp-band-fg)] sm:px-8 md:pb-32 md:pt-28 lg:px-12 ${toneCierre}`}
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <div className="cmp-reveal relative z-[2] mx-auto flex max-w-3xl flex-col items-center text-center">
            <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-band-muted)]">
              {editionLabel} · {statusBadgeLabel}
            </p>
            <h2 id="tl-final" className="mt-4 text-balance font-[font2] text-3xl leading-[1.06] tracking-[-0.02em] md:text-5xl">
              {state === "open" || state === "unavailable"
                ? `Reserva tu lugar en «${workshop.title}»`
                : `«${workshop.title}»`}
            </h2>
            {workshop.startsAtIso && (
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <LocalScheduleChips startsAtIso={workshop.startsAtIso} hasTime userCountry={userCountry} />
              </div>
            )}
            {showCountdown && startIso && <EventCountdown to={startIso} className="mt-9 flex flex-col items-center" />}
            <button type="button" onClick={scrollToPago} className="cmp-btn cmp-btn--lg mt-10">
              {ctaLabel}
              <ArrowRight aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
        </section>
      </main>
      <Footer />

      {/* ── Barra fija abajo: aparece cuando la tarjeta de pago ya quedó atrás ── */}
      <div
        id="tl-sticky"
        aria-hidden={!stickyOn}
        inert={!stickyOn}
        className={`fixed inset-x-0 bottom-0 z-[35] border-t border-[var(--cmp-line)] bg-[color-mix(in_oklab,var(--cmp-hero-bg)_94%,transparent)] text-[var(--cmp-hero-fg)] backdrop-blur-md transition-transform duration-500 motion-reduce:transition-none ${
          stickyOn ? "translate-y-0" : "translate-y-[110%]"
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="min-w-0">
            <p className="truncate font-[font2] text-sm sm:text-base">{workshop.title}</p>
            {showCountdown && startIso ? (
              <EventCountdown to={startIso} variant="inline" className="text-xs text-[var(--cmp-hero-muted)] sm:text-sm" />
            ) : (
              <p className="font-[font1] text-xs text-[var(--cmp-hero-muted)]">{statusBadgeLabel}</p>
            )}
          </div>
          <button type="button" onClick={scrollToPago} className="cmp-btn shrink-0 min-h-11! px-5! py-2.5! text-base!">
            {ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default WorkshopSalesPage;
