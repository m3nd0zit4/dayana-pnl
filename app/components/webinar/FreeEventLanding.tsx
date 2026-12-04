"use client";

import { ArrowRight, ChevronDown, Gift, Laptop, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import CampaignStories from "@/app/components/campana/CampaignStories";
import SnowField from "@/app/components/campana/SnowField";
import Footer from "@/app/components/home/Footer";
import LeadCaptureForm from "@/app/components/leads/LeadCaptureForm";
import EventCountdown, { useEventPhase } from "@/app/components/webinar/EventCountdown";
import LocalScheduleChips from "@/app/components/datetime/LocalScheduleChips";
import { heroIsDark, navColorFor, type FreeEventView } from "@/app/components/webinar/event-view";
import { WEBINAR_INTEREST_LABEL } from "@/lib/crm/webinar-interest";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";

type Props = {
  webinar: FreeEventView;
  userCountry?: string | null;
  /** Diseño y estilo de la temporada (los mismos del inicio). */
  design: CampaignDesign;
  style: CampaignStyle;
  /** Foto de Dayana del diseño (vertical y ancha). */
  image: string;
  imageWide: string;
  imageAlt: string;
  /** `?vista=` de la vista previa: se conserva al ir a «gracias». */
  vista?: "navidad" | "normal";
  /**
   * «Quién te acompaña» con dos fotos (antes / después): la página (servidor)
   * pasa `/campanas/dayana-antes.webp` y `/campanas/dayana-despues.webp` sólo
   * si existen en `public/campanas`; si falta cualquiera de las dos se ve la
   * foto de siempre.
   */
  aboutBefore?: string | null;
  aboutAfter?: string | null;
};

/** La foto de siempre de «Quién te acompaña». */
const ABOUT_PHOTO = "/dayana-photos/opt/IMG_4007-600.webp";

const CARD_ID = "ev-registro";
const FORM_ID = "ev-form";

/**
 * Todos los botones llevan aquí: la tarjeta del formulario al centro de la
 * pantalla y el cursor en «Nombre» (como la referencia).
 */
const goToForm = () => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(CARD_ID)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  const input = document.querySelector<HTMLInputElement>(`#${FORM_ID} input[name="firstName"]`);
  if (input) window.setTimeout(() => input.focus({ preventScroll: true }), reduce ? 0 : 450);
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

const FaqItem = ({ q, a }: { q: string; a: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-[var(--cmp-line)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 py-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--cmp-accent)]"
        aria-expanded={open}
      >
        <span className="font-[font2] text-lg leading-snug md:text-xl">{q}</span>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-[var(--cmp-accent)] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">
          <p className="pb-5 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">{a}</p>
        </div>
      </div>
    </div>
  );
};

const ORNAMENT_TONES = ["is-garnet", "is-pine", "is-gold"] as const;

/**
 * Bola de árbol grande (sólo en Navidad): hilo, argolla, tapa dorada, brillo
 * y el número de la clave. Va por encima de su tarjeta y se mece sola.
 */
const Ornament = ({ n }: { n: number }) => {
  const gid = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 88 132"
      aria-hidden="true"
      className={`cmp-key__ornament ${ORNAMENT_TONES[(n - 1) % ORNAMENT_TONES.length]}`}
      style={{ "--sway-delay": `${-(n - 1) * 1.3}s` } as React.CSSProperties}
    >
      <defs>
        <radialGradient id={`${gid}-glow`} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="100%" className="[stop-color:var(--color-ink)]" stopOpacity="0.38" />
        </radialGradient>
      </defs>
      <path className="o-string" d="M44 0V35" />
      <circle className="o-ring" cx="44" cy="38" r="4" />
      <rect className="o-cap" x="35" y="41" width="18" height="13" rx="2.5" />
      <rect className="o-cap-shade" x="35" y="50" width="18" height="4" rx="1" />
      <circle className="o-ball" cx="44" cy="92" r="35" />
      <circle cx="44" cy="92" r="35" fill={`url(#${gid}-glow)`} />
      <path className="o-band" d="M10.5 82Q44 96 77.5 82" />
      <path className="o-band" d="M10.5 102Q44 116 77.5 102" />
      <ellipse className="o-shine" cx="30" cy="76" rx="7" ry="12" opacity="0.4" transform="rotate(32 30 76)" />
      <circle className="o-shine" cx="37" cy="64" r="2.5" opacity="0.55" />
      <text className="o-num" x="44" y="101" textAnchor="middle">
        {n}
      </text>
    </svg>
  );
};

/** El lazo de la tarjeta-regalo: dos lazadas, nudo y dos colas (colores en `.cmp-gift`). */
const GiftBow = () => (
  <svg viewBox="0 0 160 96" aria-hidden="true" className="cmp-gift__bow">
    {/* Colas */}
    <path className="s" d="M74 58 56 92l9-3 5 7 10-34Z" />
    <path className="s" d="M86 58l18 34-9-3-5 7-10-34Z" />
    <path className="r" d="M75 58 60 88l6-2 4 5 9-29Z" />
    <path className="r" d="M85 58l15 30-6-2-4 5-9-29Z" />
    {/* Lazadas */}
    <path className="r" d="M78 55C62 22 22 10 12 32c-9 21 26 34 66 27Z" />
    <path className="r" d="M82 55c16-33 56-45 66-23 9 21-26 34-66 27Z" />
    <path className="s" d="M78 56C64 36 36 28 28 40c14-2 34 6 50 18Z" />
    <path className="s" d="M82 56c14-20 42-28 50-16-14-2-34 6-50 18Z" />
    <path className="h" d="M20 30c8-10 26-8 40 4-14-6-28-8-40-4Z" opacity="0.7" />
    <path className="h" d="M140 30c-8-10-26-8-40 4 14-6 28-8 40-4Z" opacity="0.7" />
    {/* Nudo */}
    <rect className="r" x="69" y="46" width="22" height="20" rx="7" />
    <rect className="h" x="73" y="49" width="9" height="5" rx="2.5" opacity="0.6" />
  </svg>
);

/**
 * La página de un evento gratuito, armada como la referencia (masterclass de
 * fin de año): franja con la cuenta regresiva, portada oscura con la foto,
 * UNA tarjeta de inscripción que se monta sobre el final de la portada, lo que
 * se llevan (tarjetas), quién es Dayana, historias, preguntas, el cierre con
 * la cuenta grande y una barra fija abajo cuando la tarjeta ya quedó atrás.
 * Colores sólo de la paleta de campaña (`campana.css`).
 */
const FreeEventLanding = ({
  webinar,
  userCountry,
  design,
  style,
  image,
  imageWide,
  imageAlt,
  vista,
  aboutBefore = null,
  aboutAfter = null,
}: Props) => {
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const navidad = design === "navidad";
  const startIso = webinar.startsAtIso && webinar.startsAtHasTime ? webinar.startsAtIso : null;
  const phase = useEventPhase(startIso);
  const showCountdown = startIso !== null && phase !== "after";
  const learnTitle = webinar.learnSectionTitle?.trim() || "Lo que te vas a llevar";
  const redirectTo = `${webinar.publicPath}/gracias${vista ? `?vista=${vista}` : ""}`;
  const beforeAfter = aboutBefore && aboutAfter ? { before: aboutBefore, after: aboutAfter } : null;
  const keys = webinar.learnItems;

  // Ritmo de fondos: claro → oscuro → claro → … → cierre (rojo en las oscuras).
  let idx = 0;
  const nextTone = () => sectionToneClass(style.palette, "seccion", idx++);
  const toneRegistro = nextTone();
  const toneQuien = nextTone();
  const toneHistorias = nextTone();
  const toneFaq = webinar.faq.length > 0 ? nextTone() : "";
  const toneCierre = sectionToneClass(style.palette, "cierre", 0);

  // Barra fija: sólo cuando la tarjeta del formulario ya subió fuera de la pantalla.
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

  const chip = "cmp-chip";

  return (
    <div
      style={{ "--cmp-tone-last": "var(--cmp-tone-4)" } as React.CSSProperties}
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main>
        {/* ── (a) Franja de arriba: la promesa corta y cuánto falta ─────── */}
        <div
          id="ev-strip"
          data-nav-color={heroDark ? "white" : "black"}
          className="relative z-[3] bg-[var(--cmp-hero-bg)] pt-16 text-[var(--cmp-hero-fg)] lg:pt-20"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 border-y border-[var(--cmp-line)] px-5 py-2.5 text-center font-[font1] text-xs uppercase tracking-[0.14em] sm:text-[0.8rem]">
            <span className="text-[var(--cmp-hero-muted)]">
              {webinar.eventLabel} en vivo con Dayana Beltrán · <strong className="font-[font2] text-[var(--cmp-hero-fg)]">{webinar.priceLabel}</strong>
            </span>
            {showCountdown && startIso && (
              <EventCountdown to={startIso} variant="inline" className="normal-case tracking-normal text-[var(--cmp-pill-fg)]" />
            )}
          </div>
        </div>

        {/* ── (b) Portada: en el computador la foto ancha detrás (velo sólo
            detrás del texto); en el celular la foto va como bloque propio,
            con la cara a la vista, y el texto debajo. ─────────────────── */}
        <section
          id="ev-hero"
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="ev-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          <div aria-hidden="true" className="absolute inset-0 -z-10 hidden lg:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageWide} alt="" fetchPriority="high" className="h-full w-full object-cover object-[78%_28%]" />
            <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,var(--cmp-hero-bg)_30%,color-mix(in_oklab,var(--cmp-hero-bg)_75%,transparent)_44%,transparent_60%)]" />
            <div className="absolute inset-x-0 bottom-0 h-1/4 bg-[linear-gradient(to_top,var(--cmp-hero-bg),transparent)]" />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}

          {/* Celular / tablet: la foto como bloque, la cara arriba. */}
          <div className="relative lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image}
              alt={imageAlt}
              fetchPriority="high"
              className="aspect-[4/5] max-h-[62svh] w-full object-cover object-[50%_14%] sm:aspect-[16/11]"
            />
            <div aria-hidden="true" className="cmp-photo-fade absolute inset-0" />
          </div>
          <span className="sr-only hidden lg:inline">{imageAlt}</span>

          <div className="relative z-[3] mx-auto flex max-w-7xl flex-col justify-center px-5 pb-36 sm:px-8 lg:min-h-[min(88svh,52rem)] lg:px-12 lg:pb-44 lg:pt-16">
            <div className="-mt-14 flex max-w-[40rem] flex-col items-start lg:mt-0">
              <span
                className="cmp-enter inline-flex items-center gap-3 font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-pill-fg)]"
                style={d(60)}
              >
                <span aria-hidden="true" className="h-0.5 w-6 bg-[var(--cmp-accent)]" />
                {webinar.eventLabel} · {webinar.priceLabel}
              </span>
              <h1
                id="ev-title"
                className="cmp-enter mt-4 text-balance font-[font2] text-[2.2rem] leading-[1.03] tracking-[-0.02em] sm:text-5xl lg:mt-5 lg:text-[3.6rem]"
                style={d(140)}
              >
                {webinar.headline}
              </h1>
              {webinar.subheadline && (
                <p
                  className="cmp-enter mt-5 max-w-[46ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] md:text-lg"
                  style={d(220)}
                >
                  {webinar.subheadline}
                </p>
              )}
              <div className="cmp-enter mt-6 flex flex-wrap gap-2.5" style={d(280)}>
                {webinar.startsAtIso ? (
                  <LocalScheduleChips
                    startsAtIso={webinar.startsAtIso}
                    hasTime={webinar.startsAtHasTime}
                    userCountry={userCountry}
                    chipClassName={chip}
                  />
                ) : null}
                <span className={chip}>
                  <Laptop className="h-4 w-4" />
                  {webinar.locationLabel}
                </span>
                {webinar.capacity ? (
                  <span className={chip}>
                    <Users className="h-4 w-4" />
                    Cupo para {webinar.capacity}
                  </span>
                ) : null}
              </div>
              {showCountdown && startIso && (
                <EventCountdown to={startIso} variant="compact" className="cmp-enter mt-7" />
              )}
              <div className="cmp-enter mt-8 flex flex-wrap items-center gap-x-5 gap-y-3" style={d(340)}>
                <button type="button" onClick={goToForm} className="cmp-btn cmp-btn--lg">
                  {webinar.ctaLabel}
                  <ArrowRight aria-hidden="true" className="h-5 w-5" />
                </button>
                <span className="inline-flex items-center gap-2 font-[font1] text-sm text-[var(--cmp-hero-muted)]">
                  <Gift aria-hidden="true" className="h-4 w-4 text-[var(--cmp-accent)]" />
                  {webinar.priceLabel} · el enlace te llega por correo y WhatsApp
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ── (c) La tarjeta de inscripción, envuelta como un regalo (el ÚNICO
            formulario) + (d) las claves ─────────────────────────────────── */}
        <section
          id="ev-pilares"
          data-nav-color={navColorFor(toneRegistro, dark)}
          aria-labelledby="ev-learn"
          className={`relative flow-root px-5 pb-20 sm:px-8 md:pb-28 lg:px-12 ${toneRegistro}`}
        >
          <div
            id={CARD_ID}
            ref={cardRef}
            className="cmp-enter cmp-gift z-[4] mx-auto -mt-24 max-w-[40rem] scroll-mt-28"
            style={d(400)}
          >
            <div className="cmp-gift__paper">
              <span aria-hidden="true" className="cmp-gift__ribbon-v" />
              <span aria-hidden="true" className="cmp-gift__ribbon-h" />
              <div className="cmp-gift__panel px-5 pb-6 pt-6 sm:px-8 sm:pb-8 sm:pt-7">
                <h2 className="font-[font2] text-2xl leading-tight sm:text-[1.7rem]">{webinar.formTitle}</h2>
                <p className="mt-1.5 font-[font1] text-sm opacity-80">
                  Es tu regalo: déjanos tus datos y te enviamos el enlace por correo y por WhatsApp.
                </p>
                <div className="mt-5">
                  <LeadCaptureForm
                    formId={FORM_ID}
                    userCountry={userCountry}
                    fixedInterest={WEBINAR_INTEREST_LABEL}
                    source="web_lead_form"
                    sourceDetail={WEBINAR_INTEREST_LABEL}
                    submitLabel={webinar.ctaLabel}
                    variant="webinar"
                    successMessage={webinar.successMessage}
                    freeEventId={webinar.id}
                    redirectTo={redirectTo}
                  />
                </div>
              </div>
            </div>
            <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none" className="cmp-gift__string">
              <path d="M0 1C30 2 70 6 100 16" />
            </svg>
            <GiftBow />
            <span className="cmp-gift__tag">
              <span>
                Para ti<span className="cmp-gift__tag-sep"> · </span>
                <span className="cmp-gift__tag-b">{webinar.priceLabel}</span>
              </span>
            </span>
          </div>

          {keys.length > 0 && (
            <div className="relative mx-auto mt-20 max-w-6xl md:mt-28">
              <div className="mx-auto max-w-2xl text-center">
                <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
                  {keys.length === 1 ? "La clave" : `${keys.length} claves`} · {webinar.eventLabel}
                </p>
                <h2 id="ev-learn" className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
                  {learnTitle}
                </h2>
              </div>
              <ol className={`mt-14 grid gap-x-6 gap-y-10 ${keys.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                {keys.map((item, i) => (
                  <li key={`${i}-${item}`} className={`cmp-reveal cmp-key ${navidad ? "" : "cmp-key--plain"}`}>
                    {navidad ? (
                      <Ornament n={i + 1} />
                    ) : (
                      <span aria-hidden="true" className="cmp-key__badge">
                        {i + 1}
                      </span>
                    )}
                    <div className="cmp-key__card">
                      <span aria-hidden="true" className="cmp-key__num">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <p className="font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]">
                        Clave {i + 1} de {keys.length}
                      </p>
                      <h3 className="mt-3 text-balance font-[font2] text-2xl leading-[1.15] tracking-[-0.01em] md:text-[1.65rem]">
                        {item}
                      </h3>
                      <span aria-hidden="true" className="mx-auto mt-5 block h-px w-12 bg-[var(--cmp-accent)] opacity-60" />
                      <p className="mt-4 font-[font1] text-sm leading-relaxed text-[var(--cmp-muted)]">
                        La trabajamos en vivo, paso a paso, con Dayana.
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-14 flex justify-center">
                <button type="button" onClick={goToForm} className="cmp-btn cmp-btn--lg">
                  {webinar.ctaLabel}
                  <ArrowRight aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ── (f) Quién es Dayana: antes / después (o la foto de siempre) ── */}
        <section
          id="ev-quien"
          data-nav-color={navColorFor(toneQuien, dark)}
          aria-labelledby="ev-about"
          className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneQuien}`}
        >
          {style.garland && <Garland />}
          <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-12 md:gap-14">
            <div className={`cmp-reveal ${beforeAfter ? "md:col-span-6" : "md:col-span-5"}`}>
              {beforeAfter ? (
                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  {[
                    { src: beforeAfter.before, label: "Antes", alt: "Dayana Beltrán, antes", after: false },
                    { src: beforeAfter.after, label: "Después", alt: "Dayana Beltrán, después", after: true },
                  ].map((ph) => (
                    <figure
                      key={ph.label}
                      className={`relative aspect-[3/4] overflow-hidden rounded-[var(--radius-3xl)] bg-[var(--cmp-surface)] ${ph.after ? "translate-y-6" : ""}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ph.src} alt={ph.alt} loading="lazy" className="h-full w-full object-cover object-top" />
                      <figcaption className={`cmp-ba-label ${ph.after ? "cmp-ba-label--after" : ""}`}>{ph.label}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <div className="mx-auto aspect-[3/4] w-full max-w-[22rem] overflow-hidden rounded-[var(--radius-4xl)] bg-[var(--cmp-surface)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ABOUT_PHOTO}
                    alt="Dayana Beltrán"
                    width={600}
                    height={800}
                    loading="lazy"
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              )}
            </div>
            <div className={`cmp-reveal ${beforeAfter ? "md:col-span-6" : "md:col-span-7"}`}>
              <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">Quién te acompaña</p>
              <h2 id="ev-about" className="mt-3 font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
                Dayana Beltrán, coach
              </h2>
              <div className="mt-6 max-w-[58ch] space-y-4 font-[font1] text-lg leading-relaxed text-[var(--cmp-muted)]">
                <p>
                  <strong className="font-[font2] font-normal text-[var(--cmp-fg)]">Antes</strong> de guiar a otras personas,
                  Dayana pasó por su propio proceso de sanación.
                </p>
                <p>
                  <strong className="font-[font2] font-normal text-[var(--cmp-fg)]">Hoy</strong> acompaña a personas que viven con
                  ansiedad o con heridas de abandono y de rechazo a encontrar la raíz de lo que sienten y a soltarla.
                </p>
                <p>En este encuentro en vivo te guía paso a paso y responde tus preguntas en directo.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ── (e) Historias reales ─────────────────────────────────────── */}
        <CampaignStories toneClass={toneHistorias} garland={style.garland} navColor={navColorFor(toneHistorias, dark)} />

        {/* ── (g) Preguntas frecuentes ─────────────────────────────────── */}
        {webinar.faq.length > 0 && (
          <section
            id="ev-faq"
            data-nav-color={navColorFor(toneFaq, dark)}
            aria-labelledby="ev-faq-title"
            className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${toneFaq}`}
          >
            {style.garland && <Garland />}
            <div className="mx-auto max-w-3xl">
              <h2 id="ev-faq-title" className="font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
                {webinar.faqTitle?.trim() || "Preguntas frecuentes"}
              </h2>
              <div className="mt-8">
                {webinar.faq.map((item) => (
                  <FaqItem key={item.q} q={item.q} a={item.a} />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── (h) Cierre: la cuenta grande y la misma acción ───────────── */}
        <section
          id="ev-cierre"
          data-nav-color="white"
          aria-labelledby="ev-final"
          className={`relative overflow-hidden bg-[var(--cmp-band-bg)] px-5 pb-24 pt-24 text-[var(--cmp-band-fg)] sm:px-8 md:pb-32 md:pt-28 lg:px-12 ${toneCierre}`}
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <div className="cmp-reveal relative z-[2] mx-auto flex max-w-3xl flex-col items-center text-center">
            <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-band-muted)]">
              {webinar.eventLabel} · {webinar.priceLabel}
            </p>
            <h2 id="ev-final" className="mt-4 text-balance font-[font2] text-3xl leading-[1.06] tracking-[-0.02em] md:text-5xl">
              Reserva tu lugar en «{webinar.headline}»
            </h2>
            {webinar.startsAtIso && (
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <LocalScheduleChips
                  startsAtIso={webinar.startsAtIso}
                  hasTime={webinar.startsAtHasTime}
                  userCountry={userCountry}
                  chipClassName={chip}
                />
              </div>
            )}
            {showCountdown && startIso && <EventCountdown to={startIso} className="mt-9 flex flex-col items-center" />}
            <button type="button" onClick={goToForm} className="cmp-btn cmp-btn--lg mt-10">
              {webinar.ctaLabel}
              <ArrowRight aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
        </section>
      </main>
      <Footer />

      {/* ── (i) Barra fija abajo: aparece cuando la tarjeta ya quedó atrás ── */}
      <div
        id="ev-sticky"
        aria-hidden={!stickyOn}
        inert={!stickyOn}
        className={`fixed inset-x-0 bottom-0 z-[35] border-t border-[var(--cmp-line)] bg-[color-mix(in_oklab,var(--cmp-hero-bg)_94%,transparent)] text-[var(--cmp-hero-fg)] backdrop-blur-md transition-transform duration-500 motion-reduce:transition-none ${
          stickyOn ? "translate-y-0" : "translate-y-[110%]"
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="min-w-0">
            <p className="truncate font-[font2] text-sm sm:text-base">{webinar.headline}</p>
            {showCountdown && startIso ? (
              <EventCountdown to={startIso} variant="inline" className="text-xs text-[var(--cmp-hero-muted)] sm:text-sm" />
            ) : (
              <p className="font-[font1] text-xs text-[var(--cmp-hero-muted)]">{webinar.priceLabel}</p>
            )}
          </div>
          <button type="button" onClick={goToForm} className="cmp-btn shrink-0 min-h-11! px-5! py-2.5! text-base!">
            {webinar.ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default FreeEventLanding;
