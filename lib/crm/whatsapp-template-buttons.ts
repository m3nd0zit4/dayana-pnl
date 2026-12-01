import { encodeShortLink, isShortLinkTarget } from "@/lib/short-link";
import { dynamicLinkButtons, SITE_HOME, v2TemplateByMetaName } from "./whatsapp-templates-v2";

/**
 * El final del enlace de cada botón dinámico de una plantilla v2 (`/l/<código>`), con el
 * enlace que trae el envío (`enlace`: Meet, pago, comunidad…). Sin enlace (o uno que no es
 * https), el botón lleva a la página de inicio: Meta rechaza el mensaje si falta el parámetro.
 * `undefined` si la plantilla no tiene botones dinámicos.
 */
export const urlButtonsFor = (
  templateName: string,
  vars: Record<string, string | null | undefined>
): { index: number; suffix: string }[] | undefined => {
  const spec = v2TemplateByMetaName(templateName);
  const buttons = spec ? dynamicLinkButtons(spec) : [];
  if (buttons.length === 0) return undefined;
  return buttons.map(({ index, linkVar }) => ({ index, suffix: shortLinkCode(vars[linkVar]) }));
};

/** «inicio» si no se puede firmar: `/l/inicio` no se decodifica y lleva a la página de inicio. */
const shortLinkCode = (url: string | null | undefined): string => {
  const target = url?.toString().trim();
  try {
    return encodeShortLink(target && isShortLinkTarget(target) ? target : SITE_HOME);
  } catch {
    return "inicio";
  }
};
