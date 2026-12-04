import { defineTool, always } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { auditAgentWrite, requireWriteStaff } from "@/lib/crm-tools/guard";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { confirmationInputSchema, confirmationSettingKey, toConfirmation } from "@/lib/free-event-confirmation/rules";
import { clearFreeEventConfirmation, setFreeEventConfirmation } from "@/lib/free-event-confirmation/store";

export default defineTool({
  description:
    "Set (or remove) the OPTIONAL video of a free event's confirmation page (shown at the top right after someone signs up, plays inline). `video: { videoUrl, title? }`: videoUrl must be a YouTube video (youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…; only its id is stored), title optional (≤70, no links or prices; default «Un mensaje de Dayana para ti»). Invalid → nothing saved and `errors` says why. `remove: true` deletes it (the page shows Dayana's photo instead). Without eventId uses the open event.",
  inputSchema: z.object({
    eventId: z.string().optional(),
    video: z.record(z.string(), z.unknown()).optional(),
    remove: z.boolean().optional(),
  }),
  approval: always(),
  async execute({ eventId, video, remove }, ctx) {
    requireWriteStaff(ctx);
    const id = eventId ?? (await getOpenFreeEvent())?.id ?? null;
    if (!id) return { ok: false as const, error: "no_event", message: "No hay un evento gratuito abierto: pasa eventId." };
    if (remove) {
      await clearFreeEventConfirmation(id);
      await auditAgentWrite(ctx, { action: "DELETE", entityType: "SiteSetting", entityId: confirmationSettingKey(id), changes: {} });
      return { ok: true as const, eventId: id, video: null };
    }
    const parsed = confirmationInputSchema.safeParse(video);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return {
        ok: false as const,
        error: "invalid",
        errors,
        message: `No se guardó nada. Corrige: ${errors.map((e) => `${e.path || "(raíz)"}: ${e.message}`).join("; ")}`,
      };
    }
    const saved = toConfirmation(parsed.data);
    await setFreeEventConfirmation(id, saved);
    await auditAgentWrite(ctx, {
      action: "UPDATE",
      entityType: "SiteSetting",
      entityId: confirmationSettingKey(id),
      changes: saved,
    });
    return { ok: true as const, eventId: id, video: saved };
  },
});
