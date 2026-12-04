"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Suspense, useRef } from "react";
import {
  PROXIMO_WORKSHOP_SLUG,
  WORKSHOPS,
  getWorkshopStatusLabel,
  type WorkshopCard,
} from "../../../lib/workshops";
import type { Plan } from "../../../lib/plans";
import { isPlanVisibleForRegion } from "../../../lib/pricing/plan-visibility";
import PortalCheckoutCta from "../payments/PortalCheckoutCta";
import LocalInstantText from "@/app/components/datetime/LocalInstantText";
import { Garland, Sparkles } from "@/app/components/campana/Festive";
import SnowField from "@/app/components/campana/SnowField";
import Footer from "@/app/components/home/Footer";
import { heroIsDark, navColorFor } from "@/app/components/webinar/event-view";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";

gsap.registerPlugin(ScrollTrigger);

// Colores sólo de la paleta de temporada (`--cmp-*`, campana.css).
const statusBadgeClass = (status: WorkshopCard["status"]) => {
  if (status === "completed") {
    return "border-transparent bg-[var(--cmp-fg)] text-[var(--color-ivory)]";
  }
  if (status === "open") {
    return "border-transparent bg-[var(--cmp-accent)] text-[var(--cmp-cta-fg)]";
  }
  return "border-[var(--cmp-line)] text-[var(--cmp-muted)]";
};

const statusDotClass = (status: WorkshopCard["status"]) => {
  if (status === "open") return "bg-[var(--cmp-accent)]";
  return "bg-[var(--cmp-muted)]";
};

const UpcomingWorkshopCard = () => (
  <article
    className="wk-card relative flex min-h-[300px] items-center justify-center overflow-hidden rounded-[var(--radius-3xl)] border border-dashed border-[var(--cmp-line)] bg-[var(--cmp-surface)] p-8"
    aria-label="Próximo taller — próximamente"
  >
    <span className="relative font-[font2] text-3xl uppercase tracking-[0.28em] text-[var(--cmp-muted)] lg:text-4xl">
      Próximamente
    </span>
  </article>
);

type WorkshopCardItemProps = {
  workshop: WorkshopCard;
  plan?: Plan | null;
  userCountry?: string | null;
  googleEnabled?: boolean;
  hasAccess?: boolean;
};

const WorkshopCardItem = ({
  workshop,
  plan,
  userCountry,
  googleEnabled = false,
  hasAccess = false,
}: WorkshopCardItemProps) => {
  // Only real editions with a public page get the whole-card link and full
  // rendering: OPEN, CLOSED, COMPLETED. "upcoming" covers DRAFT editions
  // (not public yet) and the "próximo taller" placeholder — checked by slug
  // too, defensively, since that's the other thing that identifies it.
  const isLinkableEdition =
    workshop.slug !== PROXIMO_WORKSHOP_SLUG && workshop.status !== "upcoming";

  if (!isLinkableEdition) {
    return <UpcomingWorkshopCard />;
  }

  const statusLabel = getWorkshopStatusLabel(workshop.status);
  const isColombia = userCountry === "CO";
  const visiblePlan = plan && isPlanVisibleForRegion(plan, isColombia) ? plan : null;

  return (
    <article className="wk-card cmp-story group relative flex h-full flex-col rounded-[var(--radius-3xl)] p-6 text-[var(--cmp-fg)] lg:p-8">
      {/* Whole card links to the edition page — the pay button (below, given
          its own stacking context) still intercepts its own clicks. */}
      <Link
        href={`/taller-virtual/${workshop.slug}`}
        className="absolute inset-0 z-0 rounded-[var(--radius-3xl)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--cmp-accent)]"
        aria-label={`Ver taller: ${workshop.title}`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full border border-[var(--cmp-line)] px-3 py-1 font-[font2] text-[10px] uppercase tracking-[0.22em] text-[var(--cmp-muted)]">
          {workshop.editionLabel}
        </span>
        <span
          className={`inline-flex items-center rounded-full border px-3 py-1 font-[font2] text-[10px] uppercase tracking-[0.22em] ${statusBadgeClass(workshop.status)}`}
        >
          {statusLabel}
        </span>
      </div>

      <h2 className="mt-5 text-balance font-[font2] text-3xl leading-[1.05] tracking-[-0.02em] lg:text-4xl">
        {workshop.title}
      </h2>
      <p className="mt-3 flex-1 font-[font1] text-base leading-relaxed text-[var(--cmp-muted)]">
        {workshop.cardSummary}
      </p>

      <div className="mt-6 rounded-[var(--radius-2xl)] border border-[var(--cmp-line)] bg-[color-mix(in_oklab,var(--cmp-fg)_4%,transparent)] px-4 py-3">
        <div className="flex items-center gap-2 font-[font2] text-[10px] uppercase tracking-[0.2em] text-[var(--cmp-muted)]">
          <span
            className={`inline-block h-2 w-2 rounded-full ${statusDotClass(workshop.status)}`}
            aria-hidden
          />
          {statusLabel}
        </div>
        <div className="font-[font1] mt-1 text-lg leading-tight">
          {workshop.startsAtIso ? (
            <LocalInstantText
              startsAtIso={workshop.startsAtIso}
              mode="date"
              userCountry={userCountry}
              placeholder={workshop.dateLabel || "…"}
            />
          ) : (
            workshop.dateLabel
          )}
        </div>
        <div className="font-[font1] text-sm text-[var(--cmp-muted)]">
          {workshop.startsAtIso ? (
            <LocalInstantText
              startsAtIso={workshop.startsAtIso}
              mode="timeWithPlace"
              userCountry={userCountry}
              placeholder={workshop.scheduleLabel || "…"}
            />
          ) : (
            workshop.scheduleLabel
          )}
        </div>
      </div>

      {workshop.status === "open" ? (
        <div className="relative z-10 mt-4">
          {hasAccess ? (
            <Link
              href={`/taller-virtual/${workshop.slug}`}
              className="cmp-btn cmp-btn--block"
            >
              Ver taller
            </Link>
          ) : visiblePlan ? (
            <Suspense fallback={<div className="h-[60px]" aria-hidden />}>
              <PortalCheckoutCta
                plan={visiblePlan}
                userCountry={userCountry}
                isDark={false}
                googleEnabled={googleEnabled}
                autopayReturnPath="/taller-virtual"
              />
            </Suspense>
          ) : (
            <Link
              href={`/taller-virtual/${workshop.slug}`}
              className="cmp-btn cmp-btn--block mt-2"
            >
              Ver taller
            </Link>
          )}
        </div>
      ) : null}
    </article>
  );
};

type WorkshopsListingProps = {
  workshops?: WorkshopCard[];
  /** Plan por productId de cada taller abierto — habilita el pago en tarjeta. */
  plans?: Record<string, Plan>;
  userCountry?: string | null;
  googleEnabled?: boolean;
  /** Por slug: true si el visitante ya puede entrar (owner o ya inscrito) — la
   *  tarjeta muestra "Ver taller" en vez del botón de pago. */
  accessBySlug?: Record<string, boolean>;
  /** Diseño y estilo de la temporada (`getCampaignLook`): el mismo look que
   *  la página de cada taller y la del evento gratuito. */
  design: CampaignDesign;
  style: CampaignStyle;
};

const WorkshopsListing = ({
  workshops: workshopsProp,
  plans,
  userCountry,
  googleEnabled = false,
  accessBySlug,
  design,
  style,
}: WorkshopsListingProps) => {
  const workshops = workshopsProp ?? WORKSHOPS;
  const rootRef = useRef<HTMLElement>(null);
  const hasOpen = workshops.some((w) => w.status === "open");
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const toneCards = sectionToneClass(style.palette, "seccion", 0);
  const toneCierre = sectionToneClass(style.palette, "cierre", 0);

  useGSAP(
    () => {
      gsap.utils.toArray<HTMLElement>(".wk-list-reveal").forEach((el, i) => {
        gsap.from(el, {
          y: 36,
          opacity: 0,
          duration: 0.85,
          delay: i * 0.05,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 90%" },
        });
      });

      gsap.utils.toArray<HTMLElement>(".wk-card").forEach((el, i) => {
        gsap.from(el, {
          y: 48,
          opacity: 0,
          duration: 0.9,
          delay: i * 0.08,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 92%" },
        });
      });
    },
    { scope: rootRef }
  );

  return (
    <div
      style={{ "--cmp-tone-last": "var(--cmp-tone-1)" } as React.CSSProperties}
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main ref={rootRef}>
        {/* Portada corta con el color de la temporada. */}
        <section
          data-nav-color={heroDark ? "white" : "black"}
          aria-labelledby="wk-list-title"
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <div className="relative z-[3] mx-auto max-w-7xl px-5 pb-16 pt-28 sm:px-8 lg:px-12 lg:pb-20 lg:pt-32">
            <div className="wk-list-reveal">
              <span className="inline-flex items-center gap-3 font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-pill-fg)]">
                <span aria-hidden="true" className="h-0.5 w-6 bg-[var(--cmp-accent)]" />
                Talleres virtuales
              </span>
            </div>
            <h1
              id="wk-list-title"
              className="wk-list-reveal mt-5 font-[font2] text-[3.2rem] leading-[0.95] tracking-[-0.02em] sm:text-7xl lg:text-8xl"
            >
              Talleres
            </h1>
            <p className="wk-list-reveal mt-6 max-w-3xl font-[font1] text-lg leading-relaxed text-[var(--cmp-hero-muted)] lg:text-xl">
              {hasOpen
                ? "Jornadas intensivas de transformación con Dayana Beltrán. Hay inscripciones abiertas: entra al taller activo para ver el programa completo."
                : "Jornadas intensivas de transformación con Dayana Beltrán. Cuando abramos una nueva edición, la verás aquí."}
            </p>
          </div>
        </section>

        <section
          data-nav-color={navColorFor(toneCards, dark)}
          aria-label="Ediciones del taller"
          className={`relative px-5 py-16 sm:px-8 md:py-24 lg:px-12 ${toneCards}`}
        >
          {style.garland && <Garland />}
          <div className="wk-list-reveal mx-auto grid max-w-7xl grid-cols-1 gap-5 md:grid-cols-2 lg:gap-6">
            {workshops.map((workshop) => (
              <WorkshopCardItem
                key={workshop.slug}
                workshop={workshop}
                plan={
                  workshop.productId ? plans?.[workshop.productId] ?? null : null
                }
                userCountry={userCountry}
                googleEnabled={googleEnabled}
                hasAccess={accessBySlug?.[workshop.slug] ?? false}
              />
            ))}
          </div>
        </section>

        <section
          data-nav-color="white"
          aria-labelledby="wk-list-next"
          className={`relative overflow-hidden bg-[var(--cmp-band-bg)] px-5 py-20 text-[var(--cmp-band-fg)] sm:px-8 md:py-24 lg:px-12 ${toneCierre}`}
        >
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <div className="wk-list-reveal relative z-[2] mx-auto flex max-w-3xl flex-col items-center text-center">
            <p className="font-[font2] text-xs uppercase tracking-[0.2em] text-[var(--cmp-band-muted)]">
              ¿Quieres el siguiente taller?
            </p>
            <h2 id="wk-list-next" className="mt-4 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-4xl">
              Cuando abramos una nueva edición, la verás aquí.
            </h2>
            <p className="mt-4 max-w-2xl font-[font1] text-base leading-relaxed text-[var(--cmp-band-muted)] lg:text-lg">
              Mientras tanto, puedes explorar terapias y cursos en vivo.
            </p>
            <Link href="/terapias/empezar" className="cmp-btn cmp-btn--lg mt-8">
              Ver servicios
              <ArrowRight aria-hidden="true" className="h-5 w-5" />
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default WorkshopsListing;
