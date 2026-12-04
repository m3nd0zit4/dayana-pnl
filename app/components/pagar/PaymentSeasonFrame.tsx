import type { ReactNode } from "react";

import { Garland, Sparkles } from "@/app/components/campana/Festive";
import SnowField from "@/app/components/campana/SnowField";
import { heroIsDark } from "@/app/components/webinar/event-view";
import { DARK_PALETTES, sectionToneClass, type CampaignDesign, type CampaignStyle } from "@/lib/site-campaign/rules";

/**
 * El marco de temporada de las páginas de pago (`/pagar/…` y `/pago/…`).
 *
 * El mismo «look» que la página del taller y la del evento gratuito
 * (`getCampaignLook`): una portada con la foto de Dayana y la paleta del
 * diseño (pino y oro en Navidad, lino y terracota en el normal), y debajo una
 * tarjeta clara montada sobre el final de la portada, donde va TODO lo que ya
 * había: precio, rieles, términos, errores, recibo, formulario. En Navidad la
 * tarjeta lleva la cinta de regalo, como la tarjeta de pago del taller.
 *
 * Es sólo presentación. Sin cuenta regresiva, sin botones que saquen de la
 * página, sin animación que retrase el botón de pagar (sólo una entrada suave,
 * que con `prefers-reduced-motion` no ocurre). Quien llega aquí ya decidió.
 */

export type PaymentLook = {
  design: CampaignDesign;
  style: CampaignStyle;
  image: string;
  imageWide: string;
  imageAlt: string;
};

type Props = PaymentLook & {
  /** Línea pequeña sobre el titular (la marca, «Gracias por tu confianza»…). */
  eyebrow: ReactNode;
  title: ReactNode;
  /** Texto bajo el titular, en la portada. */
  intro?: ReactNode;
  /**
   * `/pago/*` lleva el menú del sitio encima (las de `/pagar/` no): la portada
   * deja su alto libre.
   */
  withNav?: boolean;
  /**
   * `false` = el contenido va suelto bajo la portada (varias tarjetas de
   * producto, cada una ya es una tarjeta). Por defecto, dentro de la tarjeta clara.
   */
  boxed?: boolean;
  /** Nota bajo la tarjeta (pago seguro, «o escríbenos al…»). */
  below?: ReactNode;
  children: ReactNode;
};

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

const PaymentSeasonFrame = ({
  design,
  style,
  image,
  imageWide,
  imageAlt,
  eyebrow,
  title,
  intro,
  withNav = false,
  boxed = true,
  below,
  children,
}: Props) => {
  const dark = DARK_PALETTES.has(style.palette);
  const heroDark = heroIsDark(style.palette);
  const navidad = design === "navidad";
  // La sección de la tarjeta: marfil en las paletas oscuras, lino en las claras.
  const toneCard = sectionToneClass(style.palette, "seccion", 0);

  return (
    <div
      className={`cmp cmp-landing ${dark ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} flex min-h-[100svh] flex-col bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main className="flex flex-1 flex-col">
        {/* ── Portada: la foto de Dayana y el titular ─────────────────────── */}
        <section
          data-nav-color={heroDark ? "white" : "black"}
          className="relative isolate overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)]"
        >
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <picture>
              <source media="(min-width: 1024px)" srcSet={imageWide} />
              <img
                src={image}
                alt=""
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_14%] opacity-90 lg:object-[82%_30%] lg:opacity-75"
              />
            </picture>
            {/* Velo: en el móvil la cara arriba y el texto abajo sobre el
                fondo; en el computador, el fondo a la izquierda. */}
            <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,color-mix(in_oklab,var(--cmp-hero-bg)_30%,transparent)_30%,var(--cmp-hero-bg)_62%)] lg:bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_92%,transparent)_40%,transparent_72%)]" />
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,var(--cmp-hero-bg),transparent)]" />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}
          <span className="sr-only">{imageAlt}</span>

          <div
            className={`relative z-[3] mx-auto flex max-w-6xl flex-col justify-end px-5 sm:px-8 lg:min-h-[28rem] lg:justify-center lg:px-12 ${
              boxed ? "pb-32 lg:pb-36" : "pb-12 lg:pb-16"
            } ${
              withNav ? "pt-[min(46svh,20rem)] lg:pt-32" : "pt-[min(40svh,17rem)] lg:pt-16"
            }`}
          >
            <div className="flex max-w-[34rem] flex-col items-start">
              <p
                className="cmp-enter inline-flex items-center gap-3 font-[font2] text-xs uppercase tracking-[0.16em] text-[var(--cmp-pill-fg)]"
                style={d(40)}
              >
                <span aria-hidden="true" className="h-0.5 w-6 bg-[var(--cmp-accent)]" />
                {eyebrow}
              </p>
              <h1
                className="cmp-enter mt-4 text-balance font-[font2] text-[2.1rem] leading-[1.04] tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-5xl"
                style={d(100)}
              >
                {title}
              </h1>
              {intro ? (
                <div
                  className="cmp-enter mt-4 max-w-[46ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] [overflow-wrap:anywhere] md:text-lg"
                  style={d(160)}
                >
                  {intro}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* ── La tarjeta: todo lo del pago, igual que siempre ─────────────── */}
        <section className={`relative flow-root flex-1 px-4 pb-16 sm:px-8 md:pb-24 ${toneCard}`}>
          {boxed ? (
            <div
              className={`cmp-enter cmp-on-light relative z-[4] mx-auto -mt-24 max-w-[34rem] overflow-hidden rounded-[var(--radius-3xl)] bg-[var(--color-ivory)] ${navidad ? "text-[var(--color-pine-deep)]" : "text-[var(--color-ink)]"} shadow-[0_40px_90px_-40px_var(--cmp-cta-glow),0_24px_60px_-30px_color-mix(in_oklab,var(--color-ink)_55%,transparent)] ring-1 ring-[var(--cmp-line)]`}
              style={d(200)}
            >
              {navidad ? (
                <>
                  {/* Cinta de regalo: franja arriba y un lazo al centro. */}
                  <div aria-hidden="true" className="h-2.5 bg-[linear-gradient(90deg,var(--color-garnet),var(--color-gold),var(--color-garnet))]" />
                  <svg aria-hidden="true" viewBox="0 0 64 24" className="mx-auto -mt-px h-6 w-16">
                    <path d="M32 0 C20 0 14 20 26 18 L32 6 L38 18 C50 20 44 0 32 0Z" className="fill-[var(--color-garnet)]" />
                  </svg>
                </>
              ) : null}
              <div className={`px-5 pb-6 sm:px-8 sm:pb-8 ${navidad ? "pt-2" : "pt-6 sm:pt-8"}`}>{children}</div>
            </div>
          ) : (
            <div className="cmp-enter cmp-on-light relative z-[4] mx-auto max-w-[34rem] pt-10" style={d(200)}>
              {children}
            </div>
          )}
          {below ? <div className="relative z-[4] mx-auto mt-6 max-w-[34rem] text-center">{below}</div> : null}
        </section>
      </main>
    </div>
  );
};

export default PaymentSeasonFrame;
