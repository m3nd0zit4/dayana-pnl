import { defineTool, always } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import {
  createFreeEvent,
  ensureFreeWebinar,
  updateFreeWebinar,
  FREE_EVENT_LIFECYCLE_MESSAGE,
  FreeEventLifecycleError,
  FreeWebinarPublishError,
  PUBLISH_BLOCKER_LABELS,
} from "@/lib/crm/free-webinar";
import { siteUrl } from "@/lib/notifications/config";
import { auditAgentWrite, getCallerStaff, requireWriteStaff } from "@/lib/crm-tools/guard";

export default defineTool({
  description:
    "Create a NEW free event (masterclass / live workshop) as its own edition — never overwrites the current one. Starts as a draft; with publish: true it is published right away (needs headline, subheadline, date and ≥1 learn item) and that closes registrations of any other published event. By default it copies the page (texts, FAQ, video) of the current event; pass copyFromCurrent: false for a blank page. Date/time are in the CRM operational timezone. Returns the new event id: edit it later with update_free_webinar { eventId }. To put it on the home page and /enlaces, set action \"evento\" with site_campaign_update.",
  inputSchema: z.object({
    headline: z.string().min(1).max(300),
    startsAtDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD, CRM operational timezone"),
    startsAtTime: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe("HH:mm; without it there is no countdown"),
    subheadline: z.string().max(1000).optional(),
    body: z.string().max(2000).optional(),
    learnItems: z.array(z.string().min(1).max(400)).max(12).optional(),
    ctaLabel: z.string().min(1).max(80).optional(),
    copyFromCurrent: z.boolean().optional(),
    publish: z.boolean().optional(),
  }),
  approval: always(),
  async execute(input, ctx) {
    requireWriteStaff(ctx);
    const actor = { staffUserId: getCallerStaff(ctx).staffId };
    const source = input.copyFromCurrent === false ? null : await ensureFreeWebinar().catch(() => null);

    const created = await createFreeEvent(
      {
        headline: input.headline,
        startsAtLocal: { date: input.startsAtDate, time: input.startsAtTime ?? null },
        copyFromId: source?.id ?? null,
      },
      actor
    );

    const content = {
      ...(input.subheadline !== undefined ? { subheadline: input.subheadline } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.learnItems !== undefined ? { learnItems: input.learnItems } : {}),
      ...(input.ctaLabel !== undefined ? { ctaLabel: input.ctaLabel } : {}),
    };
    if (Object.keys(content).length > 0) await updateFreeWebinar(content, created.id, actor);

    await auditAgentWrite(ctx, { action: "CREATE", entityType: "FreeWebinar", entityId: created.id, changes: input });

    let published = false;
    let publishError: { error: string; message: string; blockers?: string[] } | null = null;
    if (input.publish) {
      try {
        await updateFreeWebinar({ isActive: true }, created.id, actor);
        published = true;
      } catch (e) {
        if (e instanceof FreeWebinarPublishError) {
          const blockers = e.blockers.map((b) => PUBLISH_BLOCKER_LABELS[b]);
          publishError = { error: "not_publishable", blockers, message: `Quedó en borrador. Falta: ${blockers.join(", ")}` };
        } else if (e instanceof FreeEventLifecycleError) {
          publishError = { error: e.reason, message: FREE_EVENT_LIFECYCLE_MESSAGE[e.reason] };
        } else throw e;
      }
    }

    return {
      ok: true as const,
      event: { id: created.id, slug: created.slug, headline: created.headline, status: published ? "OPEN" : "DRAFT" },
      published,
      publishError,
      eventPage: `${siteUrl()}${created.publicPath}`,
      crm: `${siteUrl()}/admin/eventos/${created.id}`,
    };
  },
});
