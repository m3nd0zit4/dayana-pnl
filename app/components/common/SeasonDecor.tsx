"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Garland } from "@/app/components/campana/Festive";
import SnowField from "@/app/components/campana/SnowField";
import { applySitio, isSitioPath } from "@/lib/site-campaign/temporada";

/**
 * La temporada en TODAS las páginas públicas: marca `<html data-sitio>` al
 * navegar (el CSS de temporada de globals.css sólo aplica ahí) y, en
 * Navidad, pone la nieve. El inicio de campaña y /enlaces traen la suya.
 */
export default function SeasonDecor() {
  const pathname = usePathname() ?? "/";
  const [navidad, setNavidad] = useState(false);

  useEffect(() => {
    applySitio(pathname);
  }, [pathname]);

  useEffect(() => {
    const html = document.documentElement;
    const read = () => setNavidad(html.getAttribute("data-temporada") === "navidad");
    read();
    const obs = new MutationObserver(read);
    obs.observe(html, { attributes: true, attributeFilter: ["data-temporada"] });
    return () => obs.disconnect();
  }, []);

  // Estas páginas pintan su propia nieve y guirnalda según su diseño.
  const ownSnow =
    pathname === "/" ||
    pathname.startsWith("/enlaces") ||
    pathname.startsWith("/eventos-gratuitos") ||
    pathname.startsWith("/taller-virtual") ||
    // Las páginas de pago (PaymentSeasonFrame): su nieve sigue `style.snow`.
    pathname.startsWith("/pagar/") ||
    pathname.startsWith("/pago/");
  if (!navidad || ownSnow || !isSitioPath(pathname)) return null;
  return (
    <>
      <div className="temporada-garland" aria-hidden="true">
        <Garland />
      </div>
      <div className="temporada-snow">
        <SnowField amount="poca" />
      </div>
    </>
  );
}
