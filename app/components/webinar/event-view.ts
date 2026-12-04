import type { FreeWebinarPublic } from "@/lib/crm/free-webinar";

/**
 * Lo que las páginas públicas del evento (registro y «gracias») pueden mandar
 * al navegador: todo menos el enlace de la reunión. El Meet sólo llega a las
 * inscritas por correo y WhatsApp; si viajara en las props de un componente
 * de cliente quedaría escrito en el HTML de la página.
 */
export type FreeEventView = Omit<FreeWebinarPublic, "meetUrl">;

export const toFreeEventView = (w: FreeWebinarPublic): FreeEventView => {
  const { meetUrl, ...rest } = w;
  void meetUrl;
  return rest;
};

/** `?vista=navidad|normal` (vista previa de un diseño) o nada. */
export const pickVista = (vista?: string | string[]): "navidad" | "normal" | undefined => {
  const v = Array.isArray(vista) ? vista[0] : vista;
  return v === "navidad" || v === "normal" ? v : undefined;
};

/** Paletas con portada oscura (texto claro y menú blanco encima). */
export const heroIsDark = (palette: string) =>
  palette === "pino-oro" || palette === "granate-oro" || palette === "noche-oro" || palette === "arena-tinta";

/** Color del menú sobre una sección según su clase de fondo. */
export const navColorFor = (toneClass: string, darkPalette: boolean): "white" | "black" => {
  if (toneClass.includes("cmp-sec--light")) return "black";
  if (toneClass.includes("cmp-sec--dark") || toneClass.includes("cmp-sec--red")) return "white";
  return darkPalette ? "white" : "black";
};
