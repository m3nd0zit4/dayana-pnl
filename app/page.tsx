import type { Metadata } from "next";
import { preload } from "react-dom";
import Hero from "./components/home/Hero";
import ServicesTeaser from "./components/home/ServicesTeaser";
import TestimonialsSection from "./components/home/TestimonialsSection";
import ContactSection from "./components/home/ContactSection";
import Footer from "./components/home/Footer";
import FloatingWhatsApp from "./components/ui/FloatingWhatsApp";
import { getVisiblePublicPlans } from "@/lib/pricing/public-plans";
import { SITE_TITLE, SITE_DESCRIPTION } from "@/lib/seo/site-meta";
import { siteOgMetadata } from "@/lib/seo/site-og";
import CampaignHome from "./components/campana/CampaignHome";
import { getResolvedCampaign } from "@/lib/site-campaign/store";
import { getServerUserCountry } from "@/lib/geo/user-country";

export const generateMetadata = async (): Promise<Metadata> => ({
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  ...(await siteOgMetadata({ title: SITE_TITLE, description: SITE_DESCRIPTION, url: "/" })),
});

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `?vista=navidad|normal`: vista previa de un diseño de campaña. */
const previewDesign = (raw: string | string[] | undefined) =>
  raw === "navidad" || raw === "normal" ? raw : undefined;

/**
 * La foto del hero de siempre, precargada por tamaño exactamente igual que los
 * <source> de `Hero` para que se reutilice la descarga (LCP). Vivía en el
 * layout y se pedía en todas las páginas; ahora sólo en este inicio.
 */
const preloadClassicHero = () => {
  preload("/hero/hero-desktop.avif", {
    as: "image",
    type: "image/avif",
    media: "(min-width: 768px)",
    imageSrcSet: "/hero/hero-desktop.avif 1500w, /hero/hero-desktop-2200.avif 2200w",
    imageSizes: "100vw",
    fetchPriority: "high",
  });
  preload("/hero/hero-mobile.avif", {
    as: "image",
    type: "image/avif",
    media: "(max-width: 767px)",
    imageSrcSet: "/hero/hero-mobile.avif 900w, /hero/hero-mobile-1320.avif 1320w",
    imageSizes: "100vw",
    fetchPriority: "high",
  });
};

const Home = async ({ searchParams }: Props) => {
  const { vista } = await searchParams;
  const campaign = await getResolvedCampaign({ forceDesign: previewDesign(vista) });

  if (campaign) {
    // Mismo corte que el <picture> de `CampaignHome` (lg = 1024 px).
    preload(campaign.content.imageWide, {
      as: "image",
      media: "(min-width: 1024px)",
      fetchPriority: "high",
    });
    preload(campaign.content.image, {
      as: "image",
      media: "(max-width: 1023px)",
      fetchPriority: "high",
    });
    const userCountry = await getServerUserCountry();
    return <CampaignHome campaign={campaign} userCountry={userCountry} />;
  }

  // Campaña apagada (o la base no respondió): el inicio de siempre.
  preloadClassicHero();
  const { therapyPlans, coursePlan, userCountry, isColombia } =
    await getVisiblePublicPlans();

  const fromUsd =
    therapyPlans.length > 0
      ? Math.min(...therapyPlans.map((p) => p.amountUsd))
      : null;
  const copValues = therapyPlans
    .map((p) => p.amountCop)
    .filter((v): v is number => v != null);
  const fromCop = copValues.length > 0 ? Math.min(...copValues) : null;

  return (
    <>
      <main>
        <Hero />
        {/* Aquí vivía «Al punto donde se instaló», el bloque del método.
            Se retiró de la portada por decisión de producto: el mismo
            argumento sigue contándose en el resultado del cuestionario
            (`/terapias/resultado/<token>`), que es donde alguien se lo está
            preguntando de verdad. `METHOD_STEPS` se queda en
            `lib/diagnostico/profiles.ts` porque esa página lo usa.

            Aquí llegó a haber también una invitación al cuestionario, y se
            quitó antes: pedirle a alguien que se autodiagnostique antes de
            saber quién eres es cobrar la entrada antes de enseñar la casa. */}
        <ContactSection userCountry={userCountry} />
        <TestimonialsSection />
        <ServicesTeaser
          fromUsd={fromUsd}
          fromCop={fromCop}
          isColombia={isColombia}
          courseUsd={coursePlan?.amountUsd ?? null}
          courseCop={coursePlan?.amountCop ?? null}
        />
      </main>
      <Footer />
      <FloatingWhatsApp />
    </>
  );
};

export default Home;
