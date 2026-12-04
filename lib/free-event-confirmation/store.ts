import { deleteSiteSetting, getSiteSetting, setSiteSetting } from "@/lib/crm/site-settings";
import { confirmationSchema, confirmationSettingKey, parseConfirmation, type FreeEventConfirmation } from "./rules";

/** El video de la confirmación del evento, o null (sin configurar o roto). Nunca lanza. */
export const getFreeEventConfirmation = async (eventId: string): Promise<FreeEventConfirmation | null> => {
  try {
    return parseConfirmation(await getSiteSetting(confirmationSettingKey(eventId)));
  } catch (err) {
    console.error("[evento confirmación] no se pudo leer", err);
    return null;
  }
};

/** Para el MCP: lanza si la base falla (el agente tiene que saberlo). */
export const getFreeEventConfirmationRaw = async (eventId: string): Promise<FreeEventConfirmation | null> =>
  parseConfirmation(await getSiteSetting(confirmationSettingKey(eventId)));

export const setFreeEventConfirmation = (eventId: string, confirmation: FreeEventConfirmation) =>
  setSiteSetting(confirmationSettingKey(eventId), JSON.stringify(confirmationSchema.parse(confirmation)));

export const clearFreeEventConfirmation = (eventId: string) => deleteSiteSetting(confirmationSettingKey(eventId));
