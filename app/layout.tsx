import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";
import { CookieConsentProvider } from "./context/CookieConsentContext";
import ConsentBasedVercelInsights from "./components/legal/ConsentBasedVercelInsights";
import ConsentBasedGtm from "./components/analytics/ConsentBasedGtm";
import ConsentModeDefaults from "./components/analytics/ConsentModeDefaults";
import MetaPixel from "./components/analytics/MetaPixel";
import CookieConsentBanner from "./components/legal/CookieConsentBanner";
import JsonLd from "./components/seo/JsonLd";
import { getSiteUrl } from "@/lib/site-url";
import { SITE_TITLE, SITE_DESCRIPTION } from "@/lib/seo/site-meta";
import { SITE_OG } from "@/lib/seo/site-og";
import { buildOrganizationSchema } from "@/lib/seo/schema";
import { TEMPORADA_SCRIPT } from "@/lib/site-campaign/temporada";

const siteUrl = getSiteUrl();
const siteTitle = SITE_TITLE;
const siteDescription = SITE_DESCRIPTION;

// Imagen fija: el layout también envuelve páginas estáticas (generadas al
// publicar), que se quedarían con la de Navidad pasado el 6-ene. La de
// temporada la ponen las páginas dinámicas (`siteOgMetadata`).
const og = SITE_OG.normal;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: siteTitle,
  description: siteDescription,
  keywords: [
    "PNL",
    "programación neurolingüística",
    "coaching PNL",
    "terapia online",
    "reprogramación neurolingüística",
    "Dayana Beltrán",
  ],
  alternates: {
    canonical: siteUrl,
  },
  other: {
    // Verificación de dominio de Meta (Business Portfolio "Dayana Beltrán").
    // Necesaria para Aggregated Event Measurement: sin dominio verificado, Meta
    // limita qué eventos del Pixel se pueden usar y priorizar en campañas.
    // Tiene que quedar en el <head> — Meta no lo lee si lo inyecta JS.
    "facebook-domain-verification": "3jdjygzjg6js8b8ww6jghbymhyyewc",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
    },
  },
  icons: {
    icon: [
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/site.webmanifest",
  appleWebApp: {
    title: "Dayana B",
  },
  openGraph: {
    type: "website",
    locale: "es_ES",
    url: siteUrl,
    siteName: "Dayana Beltrán",
    title: siteTitle,
    description: siteDescription,
    images: [og],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: [og.url],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const analyticsAllowed = process.env.VERCEL === "1";

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Temporada del menú y la transición (Navidad / normal) antes de pintar. */}
        <script dangerouslySetInnerHTML={{ __html: TEMPORADA_SCRIPT }} />
        {/* La foto del hero se precarga en `app/page.tsx` (sólo el inicio de
            siempre la usa; con una campaña activa se precarga la suya). */}
        <link
          rel="preload"
          href="/fonts/Lausanne-300.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/Lausanne-500.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/SpaceGrotesk-700.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/DMMono-500.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <ConsentModeDefaults />
        <JsonLd data={buildOrganizationSchema()} />
        <CookieConsentProvider analyticsAllowed={analyticsAllowed}>
          <Providers>{children}</Providers>
          <ConsentBasedVercelInsights />
          <ConsentBasedGtm />
          <MetaPixel />
          <CookieConsentBanner />
        </CookieConsentProvider>
      </body>
    </html>
  );
}
