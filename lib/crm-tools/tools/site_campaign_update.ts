import { defineTool, always } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { auditAgentWrite, requireWriteStaff } from "@/lib/crm-tools/guard";
import { buildWhatsAppUrl } from "@/lib/contact";
import { getCampaignConfig, getCampaignEvent, setCampaignConfig } from "@/lib/site-campaign/store";
import { applyCampaignPatch, resolveCampaign } from "@/lib/site-campaign/rules";

export default defineTool({
  description:
    "Change the public home page (/) and links page (/enlaces): which design shows (mode: auto = Christmas inside navidadSeason, normal outside; or force normal|navidad; apagado = the old home), the Christmas dates (navidadSeason {enabled, from, to} as MM-DD, Bogotá), the content of each design (normal / navidad: action llamada|evento, eyebrow, headline, subheadline, ctaLabel, points[1-3] = «¿Te identificas?» lines (what the visitor feels, 2nd person), image, imageWide, imageAlt), the scroll announcement of each design (announcement.normal / announcement.navidad: enabled, scrollPercent 5-90, everyHours, where inicio|sitio, eyebrow, title, body, ctaLabel, image), the LOOK of each design (style.normal / style.navidad: palette, headingFont, heroLayout, buttonShape, motion ninguna|suave|viva, snow no|poca|mucha, garland true|false, sections = ordered list of puntos|historias|preguntas|cierre; values only from site_campaign_get.styleOptions — instant, no code, no deploy) and the message of the green «Escríbeme por WhatsApp» button (call.whatsappMessage — the alternative; the «llamada» button always opens /llamada, where the visitor answers the questions and books the free call on Dayana's real agenda). Send ONLY the fields to change, nested like the config from site_campaign_get. The whole change is validated against the rules: no prices, no links inside text, only site images from site_campaign_get.images, no unknown fields — if anything fails NOTHING is saved and `errors` says what to fix. Visible to the public on the next visit.",
  inputSchema: z.object({
    patch: z
      .record(z.string(), z.unknown())
      .describe('Partial config, e.g. {"navidad":{"headline":"…","action":"evento"}} or {"style":{"navidad":{"palette":"granate-oro","snow":"poca","sections":["historias","puntos","cierre"]}}}'),
  }),
  approval: always(),
  async execute({ patch }, ctx) {
    requireWriteStaff(ctx);
    const current = await getCampaignConfig();
    const result = applyCampaignPatch(current, patch);
    if (!result.ok) {
      return {
        ok: false as const,
        error: "invalid",
        errors: result.errors,
        message: `No se guardó nada. Corrige: ${result.errors.map((e) => `${e.path || "(raíz)"}: ${e.message}`).join("; ")}`,
      };
    }
    await setCampaignConfig(result.config);
    await auditAgentWrite(ctx, {
      action: "UPDATE",
      entityType: "SiteSetting",
      entityId: "site.campaign",
      changes: patch,
    });
    const now = resolveCampaign(result.config, new Date(), await getCampaignEvent(), buildWhatsAppUrl);
    return {
      ok: true as const,
      now: now
        ? { design: now.design, reason: now.reason, action: now.action, actionFellBack: now.actionFellBack, countdownTo: now.countdownTo }
        : { design: "apagado" },
      note: now?.actionFellBack
        ? "El diseño pide `evento` pero no hay un evento gratuito publicado: el botón agenda la llamada hasta que publiques uno."
        : undefined,
    };
  },
});
