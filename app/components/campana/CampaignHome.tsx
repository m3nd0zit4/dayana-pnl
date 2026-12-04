import { sectionToneClass, type ResolvedCampaign } from "@/lib/site-campaign/rules";
import CampaignStories from "@/app/components/campana/CampaignStories";
import Footer from "@/app/components/home/Footer";
import CampaignCta from "./CampaignCta";
import Countdown from "./Countdown";
import CampaignWhen from "./CampaignWhen";
import { Garland, Sparkles } from "./Festive";
import SnowField from "./SnowField";

/** Origen del clic de WhatsApp cuando la acción es la llamada. */
const TRACK_SOURCE = "inicio-campana";

type Props = {
  campaign: ResolvedCampaign;
  userCountry: string | null;
};

/**
 * El inicio en modo campaña: una sola meta. Todo empuja al mismo botón
 * (agendar la llamada gratis o reservar el evento) y no hay otra acción en el
 * cuerpo de la página. El menú de arriba y el pie siguen siendo los del sitio.
 */
const CampaignHome = ({ campaign, userCountry }: Props) => {
  const { content, design, style } = campaign;
  const darkHero = style.palette !== "lino-terracota";
  const darkBody = style.palette === "pino-oro" || style.palette === "granate-oro" || style.palette === "noche-oro";
  const bodyNav = darkBody ? "white" : "black";
  const layout = style.heroLayout;
  const track = campaign.action === "llamada" ? TRACK_SOURCE : null;
  // El título lo escribe la dueña o un agente (hasta 110 caracteres): uno
  // largo baja un escalón para no ocupar media pantalla.
  const longHeadline = content.headline.length > 64;

  const cta = (size: "md" | "lg" = "lg", block = false) => (
    <CampaignCta href={campaign.href} external={campaign.external} track={track} size={size} block={block}>
      {content.ctaLabel}
    </CampaignCta>
  );

  return (
    <div
      style={
        {
          "--cmp-tone-last": style.sections.at(-1) === "cierre" ? "var(--color-garnet)" : "var(--cmp-tone-1)",
        } as React.CSSProperties
      }
      className={`cmp cmp-home ${darkBody ? "cmp-toned" : ""} cmp--${design} cmp-pal--${style.palette} cmp-shape--${style.buttonShape} cmp-font--${style.headingFont} cmp-motion--${style.motion} bg-[var(--cmp-bg)] text-[var(--cmp-fg)]`}
    >
      {style.snow !== "no" && style.motion !== "ninguna" && <SnowField amount={style.snow} />}
      <main>
        {/* ── Hero ─────────────────────────────────────────────────────── */}
        <section
          id="hero"
          data-nav-color={darkHero ? "white" : "black"}
          aria-labelledby="cmp-title"
          className="relative isolate flex flex-col overflow-hidden bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)] lg:min-h-[100svh] lg:justify-center"
        >
          {/* Foto: banda arriba en el móvil y la tableta (la cara a la vista y el
              botón dentro de la primera pantalla); de fondo en escritorio. */}
          <div className="relative h-[52svh] min-h-[18rem] w-full lg:absolute lg:inset-0 lg:-z-10 lg:h-auto">
            <picture>
              <source media="(min-width: 1024px)" srcSet={content.imageWide} />
              <img
                src={content.image}
                alt={content.imageAlt}
                width={1200}
                height={1600}
                fetchPriority="high"
                decoding="async"
                className={`h-full w-full object-cover object-[50%_15%] ${layout === "foto-izquierda" ? "lg:-scale-x-100 lg:object-[72%_30%]" : layout === "centrado" ? "lg:object-[60%_25%]" : "lg:object-[72%_30%]"}`}
              />
            </picture>
            {/* Velo para que el texto lea: desde abajo en el móvil, desde la
                izquierda en escritorio. */}
            <div
              aria-hidden="true"
              className={`absolute inset-0 bg-[linear-gradient(to_top,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_70%,transparent)_22%,transparent_48%)] ${
                layout === "foto-izquierda"
                  ? "lg:bg-[linear-gradient(to_left,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_94%,transparent)_40%,transparent_70%)]"
                  : layout === "centrado"
                    ? "lg:bg-[radial-gradient(ellipse_at_center,color-mix(in_oklab,var(--cmp-hero-bg)_88%,transparent)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_62%,transparent)_55%,color-mix(in_oklab,var(--cmp-hero-bg)_35%,transparent)_100%)]"
                    : "lg:bg-[linear-gradient(to_right,var(--cmp-hero-bg)_0%,color-mix(in_oklab,var(--cmp-hero-bg)_94%,transparent)_40%,transparent_70%)]"
              }`}
            />
          </div>
          {style.garland && <Garland />}
          {style.motion === "viva" && <Sparkles />}

          <div className="relative z-[3] mx-auto -mt-20 w-full max-w-7xl px-5 pb-12 sm:px-8 md:-mt-28 md:pb-16 lg:mt-0 lg:px-12 lg:py-28">
            <div
              className={`flex max-w-xl flex-col items-start lg:max-w-[32rem] xl:max-w-[36rem] ${
                layout === "foto-izquierda"
                  ? "lg:ml-auto"
                  : layout === "centrado"
                    ? "lg:mx-auto lg:max-w-3xl lg:items-center lg:text-center xl:max-w-3xl"
                    : ""
              }`}
            >
              <span
                className="cmp-enter order-1 inline-flex items-center rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-3.5 py-1.5 font-[font2] text-sm text-[var(--cmp-pill-fg)]"
                style={{ "--d": "60ms" } as React.CSSProperties}
              >
                {content.eyebrow}
              </span>
              <h1
                id="cmp-title"
                className={`cmp-enter order-2 mt-4 text-balance font-[font2] leading-[1.05] tracking-[-0.02em] md:mt-6 ${longHeadline ? "text-[1.75rem] sm:text-4xl lg:text-[2.9rem] xl:text-[3.25rem]" : "text-[2rem] sm:text-5xl lg:text-[3.4rem] xl:text-[4rem]"}`}
                style={{ "--d": "140ms" } as React.CSSProperties}
              >
                {content.headline}
              </h1>
              {/* En el móvil el botón va justo bajo el título; el texto de apoyo
                  y la cuenta regresiva, debajo. En escritorio, en orden de lectura. */}
              <p
                className="cmp-enter order-5 mt-6 max-w-[42ch] font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)] md:text-lg lg:order-3"
                style={{ "--d": "220ms" } as React.CSSProperties}
              >
                {content.subheadline}
              </p>
              {campaign.countdownTo && (
                <Countdown to={campaign.countdownTo} className="cmp-enter order-4 mt-6 lg:mt-8" />
              )}
              <div
                className="cmp-enter order-3 mt-6 flex w-full flex-col items-start gap-3 sm:w-auto lg:order-5 lg:mt-8"
                style={{ "--d": "300ms" } as React.CSSProperties}
              >
                {cta("lg", false)}
                <CampaignWhen campaign={campaign} userCountry={userCountry} className="text-[var(--cmp-hero-muted)]" />
              </div>
            </div>
          </div>
        </section>

        {style.sections.map((id, i) => {
          // Secciones alternas en dos tonos del mismo diseño.
          // Paletas oscuras: degradado de la sección anterior a esta
          // (campana.css, `.cmp-toned`); claras: dos tonos alternos.
          const idx = style.sections.slice(0, i).filter((x) => x !== "cierre").length;
          // Ritmo de la referencia (oscuro → claro → oscuro → rojo): rules.ts.
          const tone = sectionToneClass(style.palette, id === "cierre" ? "cierre" : "seccion", idx);
          const nav = tone === "cmp-sec--light" ? "black" : bodyNav;
          switch (id) {
            case "puntos":
              return (
                <section
                  data-nav-color={nav}
                  key={id}
                  aria-labelledby="cmp-points"
                  className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${tone}`}
                >
                  {style.garland && <Garland />}
                  <div className="mx-auto grid max-w-7xl gap-10 md:grid-cols-12 md:gap-12">
                    <div className="md:col-span-5">
                      <p className="font-[font1] text-base text-[var(--cmp-muted)]">
                        {campaign.action === "evento"
                          ? "En el encuentro en vivo"
                          : `En tu sesión gratuita de ${campaign.callMinutes} minutos`}
                      </p>
                      <h2
                        id="cmp-points"
                        className="mt-2 font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl"
                      >
                        Lo que te llevas
                      </h2>
                    </div>
                    <ol className="md:col-span-7">
                      {content.points.map((point, i) => (
                        <li
                          key={point}
                          className="cmp-reveal flex items-baseline gap-5 border-t border-[var(--cmp-line)] py-6 last:border-b md:gap-8 md:py-8"
                        >
                          <span
                            aria-hidden="true"
                            className="w-10 shrink-0 font-[font2] text-4xl leading-none tabular-nums text-[var(--cmp-accent)] md:w-14 md:text-5xl"
                          >
                            {i + 1}
                          </span>
                          <span className="font-[font1] text-xl leading-snug md:text-2xl">{point}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              );
            case "historias":
              return <CampaignStories key={id} toneClass={tone} garland={style.garland} navColor={nav} />;
            case "quien":
              return (
                <section
                  data-nav-color={nav}
                  key={id}
                  aria-labelledby="cmp-about"
                  className={`relative px-5 py-20 sm:px-8 md:py-28 lg:px-12 ${tone}`}
                >
                  {style.garland && <Garland />}
                  <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-12 md:gap-16">
                    <div className="cmp-reveal md:col-span-5">
                      <div className="mx-auto aspect-[3/4] w-full max-w-[22rem] overflow-hidden rounded-[var(--radius-4xl)] bg-[var(--cmp-surface)]">
                        <picture>
                          <source
                            srcSet="/dayana-photos/opt/IMG_4007-600.avif 600w, /dayana-photos/opt/IMG_4007-900.avif 900w"
                            sizes="(min-width: 768px) 22rem, 90vw"
                            type="image/avif"
                          />
                          <source
                            srcSet="/dayana-photos/opt/IMG_4007-600.webp 600w, /dayana-photos/opt/IMG_4007-900.webp 900w"
                            sizes="(min-width: 768px) 22rem, 90vw"
                            type="image/webp"
                          />
                          <img
                            src="/dayana-photos/opt/IMG_4007-600.webp"
                            alt="Dayana Beltrán"
                            width={600}
                            height={800}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover object-top"
                          />
                        </picture>
                      </div>
                    </div>
                    <div className="cmp-reveal md:col-span-7">
                      <h2
                        id="cmp-about"
                        className="font-[font2] text-4xl leading-[1.05] tracking-[-0.02em] md:text-5xl"
                      >
                        Quién es Dayana
                      </h2>
                      <div className="mt-6 max-w-[58ch] space-y-4 font-[font1] text-lg leading-relaxed text-[var(--cmp-muted)]">
                        <p>
                          Dayana Beltrán es coach. Acompaña a personas que viven con ansiedad o con heridas de abandono
                          y de rechazo a encontrar la raíz de lo que sienten y a soltarla.
                        </p>
                        <p>
                          Trabaja uno a uno y en vivo, al ritmo de cada persona, para que el cambio no se quede en una
                          buena intención: se nota en cómo vives el día a día.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              );
            case "cierre":
              return (
                <section
                  data-nav-color="white"
                  key={id}
                  aria-labelledby="cmp-final"
                  className={`relative overflow-hidden bg-[var(--cmp-band-bg)] px-5 py-20 text-[var(--cmp-band-fg)] sm:px-8 md:py-28 lg:px-12 ${tone}`}
                >
                  {style.garland && <Garland />}
                  {style.motion === "viva" && <Sparkles />}
                  <div className="cmp-reveal mx-auto flex max-w-3xl flex-col items-center text-center">
                    <p className="font-[font1] text-base text-[var(--cmp-band-muted)]">{content.eyebrow}</p>
                    <h2
                      id="cmp-final"
                      className="mt-3 text-balance font-[font2] text-3xl leading-[1.08] tracking-[-0.02em] md:text-5xl"
                    >
                      {content.headline}
                    </h2>
                    {campaign.countdownTo && (
                      <Countdown to={campaign.countdownTo} className="mt-8 flex flex-col items-center" />
                    )}
                    <div className="mt-8 flex w-full flex-col items-center gap-3 sm:w-auto">
                      {cta("lg", true)}
                      <CampaignWhen
                        campaign={campaign}
                        userCountry={userCountry}
                        className="justify-center text-[var(--cmp-band-muted)]"
                      />
                    </div>
                  </div>
                </section>
              );
          }
        })}
      </main>
      <Footer />
    </div>
  );
};

export default CampaignHome;
