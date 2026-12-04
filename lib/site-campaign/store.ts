import { getSiteSetting, setSiteSetting } from "@/lib/crm/site-settings";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { buildWhatsAppUrl } from "@/lib/contact";
import {
  CAMPAIGN_SETTING_KEY,
  campaignConfigSchema,
  parseCampaignConfig,
  resolveCampaign,
  type CampaignConfig,
  type CampaignEvent,
  type ResolvedCampaign,
} from "./rules";

/**
 * Lectura/escritura de `site.campaign`. Sin `next/server` en el grafo: lo usan
 * también las herramientas MCP, que corren fuera de Next.
 *
 * Las páginas que lo leen (`/`, `/enlaces`) ya son dinámicas (geo, evento
 * abierto), así que un cambio se ve en la siguiente visita sin revalidar.
 */

export const getCampaignConfig = async (): Promise<CampaignConfig> =>
  parseCampaignConfig(await getSiteSetting(CAMPAIGN_SETTING_KEY));

export const setCampaignConfig = (config: CampaignConfig): Promise<void> =>
  setSiteSetting(CAMPAIGN_SETTING_KEY, JSON.stringify(campaignConfigSchema.parse(config)));

export const getCampaignEvent = async (): Promise<CampaignEvent | null> => {
  const event = await getOpenFreeEvent();
  if (!event) return null;
  return {
    headline: event.headline,
    publicPath: event.publicPath,
    startsAtIso: event.startsAtIso,
    startsAtHasTime: event.startsAtHasTime,
  };
};

/**
 * Qué se ve ahora. Nunca lanza: si la base falla, `null` y la página pinta el
 * inicio de siempre (una caída de Neon no puede dejar el inicio en blanco).
 */
export const getResolvedCampaign = async (
  opts: { now?: Date; forceDesign?: "normal" | "navidad" } = {}
): Promise<ResolvedCampaign | null> => {
  try {
    const [config, event] = await Promise.all([getCampaignConfig(), getCampaignEvent()]);
    const effective: CampaignConfig = opts.forceDesign ? { ...config, mode: opts.forceDesign } : config;
    return resolveCampaign(effective, opts.now ?? new Date(), event, buildWhatsAppUrl);
  } catch (err) {
    console.error("[campaña] no se pudo leer la campaña; se muestra el inicio de siempre", err);
    return null;
  }
};
