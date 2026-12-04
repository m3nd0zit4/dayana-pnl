"use client";

import { ArrowRight, ChevronDown, Gift, Laptop, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import CampaignStories from "@/app/components/campana/CampaignStories";
import SnowField from "@/app/components/campana/SnowField";
import Footer from "@/app/components/home/Footer";
import LeadCaptureForm from "@/app/components/leads/LeadCaptureForm";
import EventCountdown, { useEventPhase } from "@/app/components/webinar/EventCountdown";
import WebinarLocalSchedule from "@/app/components/webinar/WebinarLocalSchedule";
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
};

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

/** Bola de árbol colgando de su gancho (sólo en el diseño de Navidad). */
const Ornament = ({ n }: { n: number }) => (
  <svg viewBox="0 0 48 72" aria-hidden="true" className="mx-auto -mb-3 h-[4.5rem] w-12 origin-top motion-safe:transition-transform motion-safe:duration-500 group-hover:rotate-3">
    <path d="M24 0v30" className="stroke-[var(--cmp-line)]" strokeWidth="1.5" fill="none" />
    <rect x="18" y="27" width="12" height="7" rx="1.5" className="fill-[var(--color-gold)]" />
    <circle cx="24" cy="52" r="18" className="fill-[var(--cmp-accent)]" />
    <circle cx="17" cy="45" r="5" className="fill-[var(--color-ivory)] opacity-40" />
    <text x="24" y="58" textAnchor="middle" className="fill-[var(--color-ivory)] font-[font2] text-[16px]">
      {n}
    </text>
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
const FreeEventLanding = ({ webinar, userCountry, design, style, image, imageWide, imageAlt, vista }: Props) => {
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const navidad = design === "navidad";
  const startIso = webinar.startsAtIso && webinar.startsAtHasTime ? webinar.startsAtIso : null;
  const phase = useEventPhase(startIso);
  const showCountdown = startIso !== null && phase !== "after";
  const learnTitle = webinar.learnSectionTitle?.trim() || "Lo que te vas a llevar";
  const redirectTo = `${webinar.publicPath}/gracias${vista ? `?vista=${vista}` : ""}`;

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

  const chip =
    "inline-flex items-center gap-2 rounded-full border border-[var(--cmp-line)] px-3.5 py-2 font-[font1] text-sm";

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

        {/* ── (b) Portada ───────────────────────────────────────────────── */}
        <section
          id="ev-hero"
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="ev-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <picture>
              <source media="(min-width: 1024px)" srcSet={imageWide} />
              { }
              <img
                src={image}
                alt=""
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_20%] opacity-35 lg:object-[82%_30%] lg:opacity-70"
              />
            </picture>
            {/* Velo: oscuro a la izquierda (el texto) y abajo (se funde con la tarjeta). */}
            <div className="absolute inset-0 bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--cmp-hero-bg)_55%,transparent),var(--cmp-hero-bg)_85%)] lg:bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_92%,transparent)_42%,transparent_72%)]" />
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,var(--cmp-hero-bg),transparent)]" />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <span className="sr-only">{imageAlt}</span>

          <div className="relative z-[3] mx-auto flex min-h-[min(88svh,52rem)] max-w-7xl flex-col justify-center px-5 pb-36 pt-12 sm:px-8 lg:px-12 lg:pb-44 lg:pt-16">
            <div className="flex max-w-[40rem] flex-col items-start">
              <span
                className="cmp-enter inline-flex items-center gap-3 font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-pill-fg)]"
                style={d(60)}
              >
                <span aria-hidden="true" className="h-0.5 w-6 bg-[var(--cmp-accent)]" />
                {webinar.eventLabel} · {webinar.priceLabel}
              </span>
              <h1
                id="ev-title"
                className="cmp-enter mt-5 text-balance font-[font2] text-[2.2rem] leading-[1.03] tracking-[-0.02em] sm:text-5xl lg:text-[3.6rem]"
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
                  <WebinarLocalSchedule
                    startsAtIso={webinar.startsAtIso}
                    hasTime={webinar.startsAtHasTime}
                    userCountry={userCountry}
                  />
                ) : null}
                <span className={chip}>
                  <Laptop className="h-4 w-4 text-[var(--cmp-accent)]" />
                  {webinar.locationLabel}
                </span>
                {webinar.capacity ? (
                  <span className={chip}>
                    <Users className="h-4 w-4 text-[var(--cmp-accent)]" />
                    Cupo para {webinar.capacity}
                  </span>
                ) : null}
              </div>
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

        {/* ── (c) La tarjeta de inscripción (el ÚNICO formulario) + (d) lo que se llevan ── */}
        <section
          id="ev-pilares"
          data-nav-color={navColorFor(toneRegistro, dark)}
          aria-labelledby="ev-learn"
          className={`relative flow-root px-5 pb-20 sm:px-8 md:pb-28 lg:px-12 ${toneRegistro}`}
        >
          <div
            id={CARD_ID}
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
              <div className="flex items-start justify-between gap-4">
                <h2 className="font-[font2] text-2xl leading-tight sm:text-[1.7rem]">{webinar.formTitle}</h2>
                <span className="shrink-0 rounded-full bg-[var(--color-pine-deep)] px-3 py-1 font-[font2] text-[0.7rem] uppercase tracking-[0.14em] text-[var(--color-ivory)]">
                  {webinar.priceLabel}
                </span>
              </div>
              <p className="mt-1.5 font-[font1] text-sm opacity-75">
                Déjanos tus datos y te enviamos el enlace por correo y por WhatsApp.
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

          {webinar.learnItems.length > 0 && (
            <div className="relative mx-auto mt-20 max-w-6xl md:mt-28">
              <div className="mx-auto max-w-2xl text-center">
                <p className="cmp-reveal font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-accent)]">
                  {webinar.eventLabel}
                </p>
                <h2 id="ev-learn" className="cmp-reveal mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl">
                  {learnTitle}
                </h2>
              </div>
              <ol className={`mt-12 grid gap-6 ${webinar.learnItems.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                {webinar.learnItems.map((item, i) => (
                  <li key={`${i}-${item}`} className="cmp-reveal group">
                    {navidad ? (
                      <Ornament n={i + 1} />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="relative z-[1] mx-auto -mb-6 grid h-12 w-12 place-items-center rounded-full bg-[var(--cmp-accent)] font-[font2] text-lg text-[var(--cmp-cta-fg)]"
                      >
                        {i + 1}
                      </span>
                    )}
                    <div className="cmp-story h-full rounded-[var(--radius-3xl)] px-6 pb-7 pt-9 text-center motion-safe:group-hover:-translate-y-1">
                      <p className="font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-accent)]">Clave {i + 1}</p>
                      <p className="mt-3 font-[font1] text-lg leading-snug md:text-xl">{item}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-12 flex justify-center">
                <button type="button" onClick={goToForm} className="cmp-btn cmp-btn--lg">
                  {webinar.ctaLabel}
                  <ArrowRight aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ── (f) Quién es Dayana ──────────────────────────────────────── */}
        <section
          id="ev-quien"
          data-nav-color={navColorFor(toneQuien, dark)}
          aria-labelledby="ev-about"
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
              <h2 id="ev-about" className="mt-3 font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl">
                Dayana Beltrán, coach
              </h2>
              <div className="mt-6 max-w-[58ch] space-y-4 font-[font1] text-lg leading-relaxed text-[var(--cmp-muted)]">
                <p>
                  Acompaña a personas que viven con ansiedad o con heridas de abandono y de rechazo a encontrar la raíz
                  de lo que sienten y a soltarla.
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
                <WebinarLocalSchedule
                  startsAtIso={webinar.startsAtIso}
                  hasTime={webinar.startsAtHasTime}
                  userCountry={userCountry}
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
