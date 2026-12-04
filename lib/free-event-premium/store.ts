import { deleteSiteSetting, getSiteSetting, setSiteSetting } from "@/lib/crm/site-settings";
import { parsePremium, premiumSchema, premiumSettingKey, type FreeEventPremium } from "./rules";

/** El cupo premium del evento, o null (sin configurar, apagado o roto). Nunca lanza. */
export const getFreeEventPremium = async (eventId: string): Promise<FreeEventPremium | null> => {
  try {
    const p = parsePremium(await getSiteSetting(premiumSettingKey(eventId)));
    return p && p.enabled ? p : null;
  } catch (err) {
    console.error("[evento premium] no se pudo leer", err);
    return null;
  }
};

/** Lo guardado tal cual (también apagado), para el MCP. */
export const getFreeEventPremiumRaw = async (eventId: string): Promise<FreeEventPremium | null> =>
  parsePremium(await getSiteSetting(premiumSettingKey(eventId)));

export const setFreeEventPremium = (eventId: string, premium: FreeEventPremium) =>
  setSiteSetting(premiumSettingKey(eventId), JSON.stringify(premiumSchema.parse(premium)));

export const clearFreeEventPremium = (eventId: string) => deleteSiteSetting(premiumSettingKey(eventId));
