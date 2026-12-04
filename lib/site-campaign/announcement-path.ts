/** Dónde puede salir el anuncio: `inicio` = sólo `/`; `sitio` = páginas públicas. */
export type AnnouncementWhere = "inicio" | "sitio";

/** Páginas donde nunca sale el anuncio (pago, panel, portal, el propio destino). */
export const announcementAllowedOn = (
  pathname: string,
  where: AnnouncementWhere,
  targetPath: string | null
): boolean => {
  if (where === "inicio") return pathname === "/";
  if (/^\/(admin|miembros|pagar|pago|enlaces|api)(\/|$)/.test(pathname)) return false;
  if (pathname.startsWith("/eventos-gratuitos")) return false;
  if (targetPath && pathname === targetPath) return false;
  return true;
};
