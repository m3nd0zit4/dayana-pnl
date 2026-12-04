import { defineTool } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { requireStaff } from "@/lib/crm-tools/guard";
import { getOpenFreeEvent } from "@/lib/crm/free-webinar";
import { DEFAULT_VIDEO_TITLE } from "@/lib/free-event-confirmation/rules";
import { getFreeEventConfirmationRaw } from "@/lib/free-event-confirmation/store";

export default defineTool({
  description:
    "Read the OPTIONAL video of a free event's confirmation page (/eventos-gratuitos/<slug>/gracias, what people see right after signing up): a short YouTube message from Dayana that plays inline at the top. Without a video the page shows Dayana's photo there. Returns the saved video (YouTube id, vertical = a Short, title) or null, and the event. Without eventId uses the event that is open now. Edit with free_event_confirmation_set.",
  inputSchema: z.object({
    eventId: z.string().optional().describe("Free event id; default: the open one."),
  }),
  async execute({ eventId }, ctx) {
    requireStaff(ctx);
    const open = eventId ? null : await getOpenFreeEvent();
    const id = eventId ?? open?.id ?? null;
    if (!id) return { ok: false as const, error: "no_event", message: "No hay un evento gratuito abierto: pasa eventId." };
    const video = await getFreeEventConfirmationRaw(id);
    return {
      ok: true as const,
      eventId: id,
      event: open ? { headline: open.headline, thanksPath: `${open.publicPath}/gracias` } : null,
      video: video ? { ...video, watchUrl: `https://www.youtube.com/watch?v=${video.youtubeId}` } : null,
      defaultTitle: DEFAULT_VIDEO_TITLE,
      rules: [
        "El video es opcional: sin video se ve la foto de Dayana.",
        "Sólo YouTube (youtube.com/watch?v=…, youtu.be/… o youtube.com/shorts/…). Se reproduce en la misma página.",
        "Título corto (≤70), sin enlaces ni precios.",
      ],
    };
  },
});
