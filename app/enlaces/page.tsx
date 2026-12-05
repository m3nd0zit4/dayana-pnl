import type { Metadata } from "next";
import { BRAND } from "@/lib/contact";
import LinktreePage from "@/app/components/enlaces/LinktreePage";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { getServerUserCountry } from "@/lib/geo/user-country";
import { getResolvedCampaign } from "@/lib/site-campaign/store";
import { siteOgMetadata } from "@/lib/seo/site-og";

const title = `Enlaces — ${BRAND.name}`;
const description =
  "Todos los enlaces de Dayana Beltrán: WhatsApp, eventos gratuitos, servicios, talleres, portal de miembros y redes sociales.";

export const generateMetadata = async (): Promise<Metadata> => ({
  title,
  description,
  alternates: { canonical: "/enlaces" },
  ...(await siteOgMetadata({ title, description, url: "/enlaces" })),
});

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const Page = async ({ searchParams }: Props) => {
  // `?vista=navidad|normal`: vista previa de un diseño de campaña.
  const { vista } = await searchParams;
  const forceDesign = vista === "navidad" || vista === "normal" ? vista : undefined;
  // null = campaña apagada o la base no respondió: la página de siempre.
  const campaignPromise = getResolvedCampaign({ forceDesign });

  let webinarActive = false;
  let webinarCtaTitle = "Evento gratuito";
  let webinarCtaSubtitle = "Regístrate gratis";
  let webinarStartsAtIso: string | null = null;
  let webinarHasTime = true;

  const userCountry = await getServerUserCountry();

  try {
    // El publicado, con fecha y sin terminar. El botón se configura en el CRM
    // (Eventos → el evento → Botón en Enlaces).
    const webinar = await getOpenFreeEvent();
    if (webinar?.linkEnabled) {
      webinarActive = true;
      webinarCtaTitle = webinar.linkTitle?.trim() || webinar.eventLabel;
      webinarHasTime = webinar.startsAtHasTime;
      const customSubtitle = webinar.linkSubtitle?.trim();
      // Con subtítulo propio se muestra tal cual; sin él, la fecha en la hora
      // local de quien mira.
      webinarStartsAtIso = customSubtitle ? null : webinar.startsAtIso;
      webinarCtaSubtitle =
        customSubtitle ||
        (webinarHasTime
          ? `${webinar.eventLabel} en vivo`
          : "Fecha confirmada · hora por definir");
    }
  } catch {
    /* DB down — hide webinar CTA */
  }

  const campaign = await campaignPromise;

  return (
    <LinktreePage
      campaign={campaign}
      webinarActive={webinarActive}
      webinarCtaTitle={webinarCtaTitle}
      webinarCtaSubtitle={webinarCtaSubtitle}
      webinarStartsAtIso={webinarStartsAtIso}
      webinarHasTime={webinarHasTime}
      userCountry={userCountry}
    />
  );
};

export default Page;
