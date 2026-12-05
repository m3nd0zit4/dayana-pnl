import type { Metadata } from "next";

import { getCampaignLook } from "@/lib/site-campaign/store";

/**
 * La imagen que sale al compartir el sitio (WhatsApp, Facebook…), por
 * temporada. Navidad (dueña, 4-dic: «un OG diferente para la página en general…
 * que se cambie al que estaba anteriormente cuando terminen estas fechas»)
 * mientras `resolveDesign` diga `navidad` —por defecto del 1-dic al 6-ene—, y
 * fuera de eso la de siempre, sin tocar nada.
 *
 * La de Navidad es otra foto, no la del encabezado (dueña: «que el OG no sea el
 * mismo que la foto del header»). Las vistas previas que WhatsApp o Facebook ya
 * guardaron no se refrescan solas: cambian cuando vuelven a leer la página.
 */
export const SITE_OG = {
  normal: {
    url: "/og-image.png",
    width: 1083,
    height: 568,
    alt: "Dayana Beltrán, coach — Cambiamos Realidades",
  },
  navidad: {
    url: "/og-navidad.jpg",
    width: 1200,
    height: 630,
    alt: "Dayana Beltrán, coach — Esta Navidad, regálate tu sanación",
  },
} as const;

export type SiteOg = (typeof SITE_OG)[keyof typeof SITE_OG];

/** La imagen de hoy. Nunca lanza: con la base caída, la de siempre. */
export const siteOgImage = async (): Promise<SiteOg> => {
  const { design } = await getCampaignLook();
  return SITE_OG[design];
};

/**
 * `openGraph` y `twitter` completos para una página. Next no mezcla el
 * `openGraph` de la página con el del layout: una página que define el suyo sin
 * `images` sale sin imagen (le pasaba al inicio y a /enlaces).
 */
export const siteOgMetadata = async (og: {
  title?: string;
  description?: string;
  url: string;
}): Promise<Pick<Metadata, "openGraph" | "twitter">> => {
  const image = await siteOgImage();
  return {
    openGraph: {
      type: "website",
      locale: "es_ES",
      siteName: "Dayana Beltrán",
      url: og.url,
      ...(og.title ? { title: og.title } : {}),
      ...(og.description ? { description: og.description } : {}),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      ...(og.title ? { title: og.title } : {}),
      ...(og.description ? { description: og.description } : {}),
      images: [image.url],
    },
  };
};
