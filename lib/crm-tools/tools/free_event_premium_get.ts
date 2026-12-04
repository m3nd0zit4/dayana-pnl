import { defineTool } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { requireStaff } from "@/lib/crm-tools/guard";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { FREE_TIER_ITEMS } from "@/lib/free-event-premium/rules";
import { getFreeEventPremiumRaw } from "@/lib/free-event-premium/store";

export default defineTool({
  description:
    "Read the PREMIUM spot of a free event (like a VIP ticket): after someone registers for free, the confirmation page shows two cards — «Gratis» (what they already have) and «Premium» (the same + extras, paid through the site's own checkout /pagar/…). Returns the saved premium config (or null), what the free card shows, and the event. Without eventId uses the event that is open now. Edit with free_event_premium_set.",
  inputSchema: z.object({
    eventId: z.string().optional().describe("Free event id; default: the open one."),
  }),
  async execute({ eventId }, ctx) {
    requireStaff(ctx);
    const open = eventId ? null : await getOpenFreeEvent();
    const id = eventId ?? open?.id ?? null;
    if (!id) return { ok: false as const, error: "no_event", message: "No hay un evento gratuito abierto: pasa eventId." };
    return {
      ok: true as const,
      eventId: id,
      event: open ? { headline: open.headline, publicPath: open.publicPath } : null,
      freeTier: FREE_TIER_ITEMS,
      premium: await getFreeEventPremiumRaw(id),
      rules: [
        "La inscripción siempre es gratis primero; el premium se ofrece DESPUÉS, en la página de confirmación.",
        "El pago va sólo por el checkout del sitio: crea antes el enlace de pago o el producto en el CRM y usa su ruta /pagar/<enlace> o /pagar/p/<producto>.",
        "Extras concretos y verdaderos (grabación, material, sesión de preguntas…). Nada de urgencia falsa.",
      ],
    };
  },
});
