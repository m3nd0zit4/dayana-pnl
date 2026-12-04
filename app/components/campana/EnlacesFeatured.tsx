import type { ResolvedCampaign } from "@/lib/site-campaign/rules";
import CampaignCta from "./CampaignCta";
import CampaignWhen from "./CampaignWhen";
import Countdown from "./Countdown";
import WhatsAppButton from "./WhatsAppButton";

type Props = {
  campaign: ResolvedCampaign;
  userCountry: string | null;
};

/**
 * La tarjeta destacada de /enlaces cuando hay campaña, primera y más grande que
 * todo lo demás. Siempre con una foto de Dayana.
 *
 * En Navidad, si hay un evento gratuito abierto, la tarjeta es el evento
 * («Reservar mi lugar gratis» + cuenta regresiva). Si no, la misma acción que
 * el inicio: «Agendar mi sesión gratis» lleva a la agenda (`/llamada`).
 * Debajo, siempre, el botón verde que abre WhatsApp directo (dueña, 4-dic:
 * «así la persona puede contactarse al WhatsApp si desea… dos en la tarjeta
 * principal»; «verde, con el logo de WhatsApp»).
 */
const EnlacesFeatured = ({ campaign, userCountry }: Props) => {
  const ev = campaign.design === "navidad" ? campaign.openEvent : null;
  const shown: ResolvedCampaign = ev
    ? {
        ...campaign,
        action: "evento",
        href: ev.publicPath,
        external: false,
        event: ev,
        countdownTo: campaign.openEventCountdownTo,
        content: { ...campaign.content, headline: ev.headline, ctaLabel: "Reservar mi lugar gratis" },
      }
    : campaign;
  return <Card campaign={shown} userCountry={userCountry} whatsappHref={campaign.callHref} />;
};

const Card = ({ campaign, userCountry, whatsappHref }: Props & { whatsappHref: string }) => {
  const { content } = campaign;
  return (
    <section
      aria-labelledby="enlaces-campana"
      className="lt-fade w-full overflow-hidden rounded-[1.75rem] bg-[var(--cmp-card-bg)] text-[var(--cmp-card-fg)] shadow-[0_24px_60px_-28px_var(--cmp-cta-glow)]"
      style={{ animationDelay: "120ms" }}
    >
      <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--cmp-pill-bg)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={content.imageWide}
          alt={content.imageAlt}
          width={1920}
          height={1080}
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover object-[70%_30%]"
        />
      </div>
      <div className="flex flex-col items-start px-5 pb-6 pt-5">
        <span className="inline-flex rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-3 py-1 font-[font2] text-xs text-[var(--cmp-pill-fg)]">
          {content.eyebrow}
        </span>
        <h2
          id="enlaces-campana"
          className="mt-3 text-balance font-[font2] text-[1.6rem] leading-[1.1] tracking-[-0.01em]"
        >
          {content.headline}
        </h2>
        {campaign.countdownTo && <Countdown to={campaign.countdownTo} compact className="mt-4" />}
        <CampaignCta
          href={campaign.href}
          external={campaign.external}
          track={campaign.action === "llamada" ? "enlaces-campana" : null}
          block
          className="mt-5"
        >
          {content.ctaLabel}
        </CampaignCta>
        <WhatsAppButton href={whatsappHref} track="enlaces-campana" block className="mt-3" />
        <CampaignWhen
          campaign={campaign}
          userCountry={userCountry}
          className="mt-3 text-[var(--cmp-card-muted)]"
        />
      </div>
    </section>
  );
};

export default EnlacesFeatured;
