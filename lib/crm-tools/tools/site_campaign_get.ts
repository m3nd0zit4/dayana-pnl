import { defineTool } from "@/lib/crm-tools/define-tool";
import { z } from "zod";
import { requireStaff } from "@/lib/crm-tools/guard";
import { siteUrl } from "@/lib/notifications/config";
import { buildWhatsAppUrl } from "@/lib/contact";
import { getCampaignConfig, getCampaignEvent } from "@/lib/site-campaign/store";
import { CAMPAIGN_AGENT_RULES, CAMPAIGN_IMAGES, CAMPAIGN_STYLE_OPTIONS, resolveCampaign } from "@/lib/site-campaign/rules";

export default defineTool({
  description:
    "Read the public campaign pages: the home page (/) and the links page (/enlaces). Returns the full editable config (mode auto|normal|navidad|apagado, the Christmas season window MM-DD in Bogotá, the content of each design, the scroll announcement of each design, and the LOOK of each design under `style`: palette, heading font, hero layout, button shape, motion, snow, garland, section order — choose only from `styleOptions`), what visitors see RIGHT NOW (`now`: design, why, the button's action and link — the free call books on /llamada, Dayana's real agenda —, the green WhatsApp button's link, countdown target), the open free event if any, the images you may use, preview URLs and the RULES you must follow when editing (`rules`). Call this before site_campaign_update.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    requireStaff(ctx);
    const [config, event] = await Promise.all([getCampaignConfig(), getCampaignEvent()]);
    const now = resolveCampaign(config, new Date(), event, buildWhatsAppUrl);
    const base = siteUrl();
    return {
      rules: CAMPAIGN_AGENT_RULES,
      now: now
        ? {
            design: now.design,
            reason: now.reason,
            action: now.action,
            actionFellBack: now.actionFellBack,
            href: now.href.startsWith("/") ? `${base}${now.href}` : now.href,
            // El botón verde «Escríbeme por WhatsApp» (la alternativa a agendar en la página).
            whatsappHref: now.callHref,
            countdownTo: now.countdownTo,
            announcement: now.announcement
              ? { title: now.announcement.title, where: now.announcement.where, scrollPercent: now.announcement.scrollPercent, href: now.announcement.href }
              : null,
          }
        : { design: "apagado", reason: "Apagado: se ve el inicio de siempre." },
      openFreeEvent: event ? { ...event, url: `${base}${event.publicPath}` } : null,
      config,
      images: CAMPAIGN_IMAGES,
      styleOptions: CAMPAIGN_STYLE_OPTIONS,
      previewUrls: {
        inicioNavidad: `${base}/?vista=navidad`,
        inicioNormal: `${base}/?vista=normal`,
        enlacesNavidad: `${base}/enlaces?vista=navidad`,
        enlacesNormal: `${base}/enlaces?vista=normal`,
        llamadaNavidad: `${base}/llamada?vista=navidad`,
        llamadaNormal: `${base}/llamada?vista=normal`,
      },
    };
  },
});
