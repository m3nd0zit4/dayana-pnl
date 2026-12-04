import { defineTool, always } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { auditAgentWrite, requireWriteStaff } from "@/lib/crm-tools/guard";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { premiumSchema } from "@/lib/free-event-premium/rules";
import { clearFreeEventPremium, setFreeEventPremium } from "@/lib/free-event-premium/store";

export default defineTool({
  description:
    "Set (or remove) the PREMIUM spot of a free event. It is OPTIONAL: `enabled: false` hides it (the page shows only the free spot) without losing the text; `remove: true` deletes it. Shown on the confirmation page after a free registration, next to the free card. Fields: enabled, title (≤40), pitch (≤160), priceLabel as shown («USD 37»), compareAtLabel (crossed-out reference price or null), extras[1-6] (what premium adds), ctaLabel, checkoutPath (ONLY the site checkout: /pagar/<payment-link> or /pagar/p/<product>, create it in the CRM first), ribbon (corner label or null). Send the WHOLE object; invalid → nothing saved and `errors` says why. `remove: true` deletes it. Without eventId uses the open event.",
  inputSchema: z.object({
    eventId: z.string().optional(),
    premium: z.record(z.string(), z.unknown()).optional(),
    remove: z.boolean().optional(),
  }),
  approval: always(),
  async execute({ eventId, premium, remove }, ctx) {
    requireWriteStaff(ctx);
    const id = eventId ?? (await getOpenFreeEvent())?.id ?? null;
    if (!id) return { ok: false as const, error: "no_event", message: "No hay un evento gratuito abierto: pasa eventId." };
    if (remove) {
      await clearFreeEventPremium(id);
      await auditAgentWrite(ctx, { action: "DELETE", entityType: "SiteSetting", entityId: `free_event.premium.${id}`, changes: {} });
      return { ok: true as const, eventId: id, premium: null };
    }
    const parsed = premiumSchema.safeParse(premium);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return {
        ok: false as const,
        error: "invalid",
        errors,
        message: `No se guardó nada. Corrige: ${errors.map((e) => `${e.path || "(raíz)"}: ${e.message}`).join("; ")}`,
      };
    }
    await setFreeEventPremium(id, parsed.data);
    await auditAgentWrite(ctx, {
      action: "UPDATE",
      entityType: "SiteSetting",
      entityId: `free_event.premium.${id}`,
      changes: parsed.data,
    });
    return { ok: true as const, eventId: id, premium: parsed.data };
  },
});
