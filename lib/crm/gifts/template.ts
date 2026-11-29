import {
  createWhatsAppTemplate,
  getWhatsAppTemplateStatus,
  STARTER_TEMPLATES,
} from "../whatsapp-templates";
import { GIFT_TEMPLATE_KEY } from "./types";

/** Se puede mandar a aprobar si nunca se mandó o Meta la rechazó. */
export const giftTemplateSubmittable = (status: string | null): boolean =>
  !status || status.toUpperCase().startsWith("REJECTED");

/** Manda a Meta la plantilla del regalo (para quien está fuera de las 24 h). */
export const submitGiftTemplate = async (): Promise<
  { status: "submitted" | "already" } | { status: "failed"; error: string }
> => {
  const current = await getWhatsAppTemplateStatus(GIFT_TEMPLATE_KEY).catch(() => null);
  if (!giftTemplateSubmittable(current)) return { status: "already" };
  const starter = STARTER_TEMPLATES.find((t) => t.key === GIFT_TEMPLATE_KEY);
  if (!starter) return { status: "failed", error: "Falta la plantilla en el catálogo." };
  try {
    await createWhatsAppTemplate(starter);
    return { status: "submitted" };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
};
