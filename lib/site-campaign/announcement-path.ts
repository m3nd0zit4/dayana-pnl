/**
 * Donde se agenda la sesión gratis: el embudo de la llamada (`/llamada`), con
 * la agenda de Dayana, las preguntas y la confirmación. «Agendar mi sesión
 * gratis» lleva aquí, nunca directo a WhatsApp (dueña, 4-dic). Aquí y no en
 * `rules.ts` para que el botón del navegador no cargue zod.
 */
export const BOOK_PATH = "/llamada";

/** Dónde puede salir el anuncio: `inicio` = sólo `/`; `sitio` = páginas públicas. */
export type AnnouncementWhere = "inicio" | "sitio";

/** Páginas donde nunca sale el anuncio (pago, panel, portal, la agenda de la llamada, el propio destino). */
export const announcementAllowedOn = (
  pathname: string,
  where: AnnouncementWhere,
  targetPath: string | null
): boolean => {
  if (where === "inicio") return pathname === "/";
  // `/llamada`: quien está agendando su sesión no necesita un anuncio encima del formulario.
  if (/^\/(admin|miembros|pagar|pago|enlaces|llamada|api)(\/|$)/.test(pathname)) return false;
  if (pathname.startsWith("/eventos-gratuitos")) return false;
  if (targetPath && pathname === targetPath) return false;
  return true;
};
