"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SessionProvider } from "next-auth/react";
import { ThemeProvider } from "next-themes";
import NavContext from "./context/NavContext";
import { CheckoutModalProvider } from "./context/CheckoutModalContext";
import Stairs from "./components/common/Stairs";
import Navbar from "./components/Navigation/Navbar";
import FullScreenNav from "./components/Navigation/FullScreenNav";
import ScrollTriggerRefresher from "./components/common/ScrollTriggerRefresher";
import SmoothScroll from "./components/common/SmoothScroll";
import { TooltipProvider } from "./components/ui/tooltip";
import { Toaster } from "./components/ui/sonner";
import CampaignAnnouncement from "./components/campana/CampaignAnnouncement";
import SeasonSync from "./components/common/SeasonSync";
import SeasonDecor from "./components/common/SeasonDecor";

const MarketingChrome = ({ children }: { children: ReactNode }) => (
  <NavContext>
    <CheckoutModalProvider>
      <SmoothScroll />
      <SeasonSync />
      <ScrollTriggerRefresher />
      <Stairs>
        <div className="overflow-x-hidden">
          <Navbar />
          <FullScreenNav />
          {children}
        </div>
      </Stairs>
      {/*
        Era el único grupo de rutas sin `<Toaster />`, y no se notaba mientras
        aquí sólo hubiera páginas de marketing. Ahora `/cuenta` se sirve por
        esta rama —salió del portal, que sí montaba el suyo— y es una pantalla
        de formularios: contraseña, sesiones, avisos. Un `toast.error` sin
        Toaster montado no falla, desaparece en silencio, que es la peor forma
        de perder el aviso de que algo no se guardó.
      */}
      <Toaster />
      {/* El anuncio de la campaña al bajar. Sólo aquí: /enlaces, el panel, el
          portal y las páginas de pago no pasan por esta rama. */}
      <CampaignAnnouncement />
    </CheckoutModalProvider>
  </NavContext>
);

const ProvidersInner = ({ children }: { children: ReactNode }) => {
  const pathname = usePathname() ?? "";
  const isAdmin = pathname.startsWith("/admin");
  // Portal de miembros + acceso: sin chrome de la landing (Stairs, navbar,
  // Lenis) — es un panel, no una página de marketing. Los modales de pago sí
  // se necesitan (renovación de membresía en /miembros/cuenta).
  const isPortal =
    pathname.startsWith("/miembros") || pathname.startsWith("/acceso");
  // Linktree-style link hub: meant to be a fast, chrome-free landing target
  // from social bios — skips the marketing site's Stairs transition/navbar.
  const isEnlaces = pathname.startsWith("/enlaces");
  // El cuestionario, y sólo el cuestionario: un embudo de pasos compite
  // consigo mismo si deja a la vista un menú, un enlace a "Terapias" y un
  // WhatsApp flotante — cada uno es una salida. La página de resultado
  // (/terapias/resultado/<token>) sí lleva el chrome completo: ya no tiene
  // botón de pago (termina en hablar con Dayana), pero sigue siendo una página
  // de la web y no un paso del embudo.
  const isCuestionario = pathname === "/terapias/empezar";
  // La página de un pago acordado: nombre, precio, botón. Un enlace a
  // "Terapias" en la cabecera devolvería al catálogo justo a quien ya salió de
  // él y ya decidió. Necesita el modal de pago, así que no puede ir por la
  // rama sin proveedores de /enlaces.
  const isPagar = pathname.startsWith("/pagar/");

  // La entrega de un material prometido en un video («comenta ÉXITO»): dos
  // campos y el archivo. Quien llega no viene a mirar el catálogo, y una
  // cabecera con «Ingresar / Crear cuenta» encima del formulario es la forma
  // más rápida de perderla antes de que deje el correo.
  const isMaterial = pathname.startsWith("/material");

  // La agenda de la sesión gratis (`/llamada`) y la página de cada persona
  // (`/llamada/<token>`): un paso de una sola acción, como el cuestionario. Sin
  // menú (cada enlace de la cabecera es una salida), sin la transición de
  // entrada ni el anuncio al bajar encima del formulario.
  const isLlamada = pathname === "/llamada" || pathname.startsWith("/llamada/");

  // Dark mode is scoped to the CRM + member portal. It used to be scoped by
  // mounting ThemeProvider only on those routes — but next-themes renders an
  // inline <script> to set the class before paint, and a client-side
  // navigation from the marketing site into /miembros mounted that provider
  // (and its script) in the browser, where React 19 warns "Encountered a
  // script tag while rendering React component" and never executes it.
  //
  // So the provider is always mounted (its script ships in the SSR HTML, once)
  // and the scoping happens with `forcedTheme`: outside the panel and the
  // portal the theme is pinned to light, which is exactly what "no dark mode
  // here" means.
  const themed = isAdmin || isPortal;

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      forcedTheme={themed ? undefined : "light"}
    >
      {/* Temporada (Navidad) en todas las páginas públicas: ver SeasonDecor. */}
      {!isAdmin && <SeasonDecor />}
      {isAdmin ? (
        <TooltipProvider>
          {children}
          {/*
            Abajo al CENTRO en el panel, y no abajo a la derecha como en el
            resto del sitio.

            El aviso caía justo encima del pie del panel lateral de edición —
            donde vive Guardar— y se lo comía: pulsabas y no pasaba
            absolutamente nada, sin error y sin petición. Costó dos guardados
            perdidos descubrir que el clic ni siquiera llegaba al botón.

            Es el peor fallo posible en un formulario, porque se parece a «no
            había nada que guardar». La esquina inferior derecha es de los
            botones de acción; el aviso se aparta.
          */}
          <Toaster position="bottom-center" />
        </TooltipProvider>
      ) : isEnlaces || isCuestionario || isLlamada ? (
        <>
          {children}
          <Toaster />
        </>
      ) : isPortal || isPagar || isMaterial ? (
        <CheckoutModalProvider>
          {children}
          <Toaster />
        </CheckoutModalProvider>
      ) : (
        <MarketingChrome>{children}</MarketingChrome>
      )}
    </ThemeProvider>
  );
};

// Client-side session read for UI that needs to react to auth state (e.g.
// the public header's logged-in indicator) without forcing every page into
// server-dynamic rendering — this repo has no Partial Prerendering enabled,
// so a server-side session read anywhere in the root layout's tree would
// opt every route out of static generation. useSession() sidesteps that
// entirely: it fetches after hydration, at the cost of a brief "logged out"
// flash before it resolves.
const Providers = ({ children }: { children: ReactNode }) => (
  <SessionProvider>
    <ProvidersInner>{children}</ProvidersInner>
  </SessionProvider>
);

export default Providers;
