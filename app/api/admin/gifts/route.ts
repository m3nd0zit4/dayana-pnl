import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, readJson, withStaff } from "@/lib/api/handler";
import { listGiftAudienceOptions } from "@/lib/crm/gifts/audience";
import { isSafeGiftUrl } from "@/lib/crm/gifts/message";
import { createGift, listGifts, previewGift } from "@/lib/crm/gifts/send";
import {
  CAMPAIGN_TEMPLATE_KEY,
  GIFT_ALLOWED_MIME,
  GIFT_CHANNELS,
  GIFT_FILE_MAX_BYTES,
  GIFT_SOURCES,
  GIFT_TEMPLATE_KEY,
} from "@/lib/crm/gifts/types";
import { canBroadcastNotifications } from "@/lib/crm/staff-permissions";
import { approvedTemplateFor, getWhatsAppTemplateStatus, listWhatsAppTemplates, remoteTemplateHeaderFormat, templateShapes } from "@/lib/crm/whatsapp-templates";
import { headerImageProblem } from "@/lib/crm/whatsapp-outbound-plan";
import type { CampaignTemplateOption } from "@/lib/crm/gifts/types";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const filterSchema = z.object({
  sources: z
    .array(z.object({ source: z.enum(GIFT_SOURCES), ids: z.array(z.string().min(1).max(64)).max(200).optional() }))
    .min(1)
    .max(GIFT_SOURCES.length),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  excludeOriginId: z.string().min(1).max(64).optional(),
});

const channelsSchema = z.array(z.enum(GIFT_CHANNELS)).min(1).max(GIFT_CHANNELS.length);
const modeSchema = z.enum(["first", "all"]);

const fileSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(["image", "video", "audio", "document"]),
  filename: z.string().min(1).max(200),
  mimeType: z.string().refine((m) => GIFT_ALLOWED_MIME.has(m)),
  size: z.number().int().min(1).max(GIFT_FILE_MAX_BYTES),
  // Solo archivos que subió el panel a su carpeta de regalos.
  blobUrl: z
    .string()
    .url()
    .refine((u) => {
      try {
        const url = new URL(u);
        return url.protocol === "https:" && url.hostname.endsWith(".blob.vercel-storage.com") && url.pathname.startsWith("/gifts/");
      } catch {
        return false;
      }
    }),
});

const contentSchema = z.object({
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(3000),
  links: z
    .array(z.object({ label: z.string().trim().min(1).max(60), url: z.string().trim().max(1000).refine(isSafeGiftUrl) }))
    .max(10),
  files: z.array(fileSchema).max(10),
  // Campaña (30-nov): de venta, solo WhatsApp, imagen + texto; la IA atiende las respuestas.
  kind: z.enum(["regalo", "campana"]).default("regalo"),
  offer: z.string().trim().max(600).nullish(),
  endsAt: z.string().datetime({ offset: true }).nullish(),
  image: z
    .object({
      id: z.string().min(1).max(200),
      url: z.string().url().max(1000).nullable(),
      mimeType: z.enum(["image/jpeg", "image/png", "video/mp4", "application/pdf"]).nullable(),
      at: z.string().datetime({ offset: true }),
    })
    .nullish(),
  // Campaña: la plantilla aprobada que eligió la dueña (sale siempre como plantilla).
  templateKey: z.string().trim().min(1).max(120).nullish(),
});

const count = z.number().int().min(0).max(1_000_000);

/**
 * Las plantillas que se pueden elegir para una campaña: aprobadas y de Marketing (las de
 * Utilidad no admiten promociones). Las del Hub aparecen tras «Traer plantillas».
 */
/**
 * Las plantillas que sirven para una campaña: aprobadas, de Marketing, con su forma (qué llevan
 * arriba y sus botones) para que el panel las muestre como se verán en WhatsApp. Primero las de
 * campaña, después las que tienen archivo arriba.
 */
const campaignTemplates = async (): Promise<CampaignTemplateOption[]> => {
  const [rows, shapes] = await Promise.all([listWhatsAppTemplates(), templateShapes()]);
  const list = rows
    .filter((t) => (t.metaApprovalStatus ?? "").toUpperCase() === "APPROVED" && (t.metaCategory ?? "").toUpperCase() === "MARKETING")
    .map((t) => {
      const shape = shapes.get(t.metaTemplateName ?? "") ?? { header: null, buttons: [] };
      return { key: t.key, title: t.title, body: t.body || t.metaBody || "", category: t.metaCategory, ...shape };
    });
  const rank = (t: CampaignTemplateOption) => (t.key.startsWith("campana_") ? 0 : t.key.startsWith("wa_") ? 1 : t.header ? 2 : 3);
  return list.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, "es"));
};
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    filter: filterSchema,
    channels: channelsSchema,
    mode: modeSchema,
    message: z.string().max(3000).default(""),
    kind: z.enum(["regalo", "campana"]).default("regalo"),
    templateKey: z.string().trim().min(1).max(120).nullish(),
  }),
  z.object({
    action: z.literal("create"),
    content: contentSchema,
    filter: filterSchema,
    channels: channelsSchema,
    mode: modeSchema,
    originId: z.string().min(1).max(64).nullish(),
    // Lo que la confirmación mostró: si al crear no cuadra, no se crea.
    expect: z.object({
      people: count,
      byChannel: z.object({ whatsapp: count, email: count, sms: count }),
    }),
  }),
  z.object({ action: z.literal("submit_template") }),
  // Prueba de la campaña a un número (solo la dueña): la misma imagen y plantilla, con sus botones.
  z.object({
    action: z.literal("test"),
    content: contentSchema,
    phone: z.string().trim().min(8).max(20),
  }),
]);

/**
 * Regalos (`lib/crm/gifts/`, `docs/regalos.md`).
 * GET: los envíos; con `?options=1`, las opciones de audiencia (talleres,
 * eventos, productos…) y el estado de la plantilla.
 */
export const GET = withStaff("read", async ({ req, staff }) => {
  if (req.nextUrl.searchParams.get("options") === "1") {
    const [options, templateStatus, campaignTemplateStatus, templates] = await Promise.all([
      listGiftAudienceOptions(),
      getWhatsAppTemplateStatus(GIFT_TEMPLATE_KEY).catch(() => null),
      getWhatsAppTemplateStatus(CAMPAIGN_TEMPLATE_KEY).catch(() => null),
      campaignTemplates().catch(() => []),
    ]);
    return NextResponse.json({
      options,
      templateStatus,
      campaignTemplateStatus,
      campaignTemplates: templates,
      canSend: canBroadcastNotifications(staff.role),
    });
  }
  return NextResponse.json({ gifts: await listGifts(), canSend: canBroadcastNotifications(staff.role) });
});

/**
 * POST:
 * - `preview` (cualquiera con escritura): a cuántas llega, por qué canal y
 *   por qué a las demás no. No envía nada.
 * - `create` (solo la dueña): crea el envío con lo confirmado; la página pide
 *   las tandas en `/api/admin/gifts/<id>`.
 * - `submit_template` (solo la dueña): manda a aprobar la plantilla para
 *   quien está fuera de las 24 h.
 */
export const POST = withStaff("write", async ({ req, staff }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError("invalid_body", 400, { issues: parsed.error.issues.slice(0, 5) });
  const body = parsed.data;

  if (body.action === "preview") {
    const preview = await previewGift({
      filter: body.filter,
      channels: body.channels,
      mode: body.mode,
      message: body.message,
      kind: body.kind,
      templateKey: body.kind === "campana" ? body.templateKey : null,
    });
    return NextResponse.json({ ...preview, canSend: canBroadcastNotifications(staff.role) });
  }

  if (!canBroadcastNotifications(staff.role)) {
    return apiError("forbidden", 403, { message: "Solo la dueña puede enviar regalos a muchas personas a la vez." });
  }

  if (body.action === "submit_template") {
    const { submitGiftTemplate } = await import("@/lib/crm/gifts/template");
    const result = await submitGiftTemplate();
    if (result.status === "failed") return apiError("template_failed", 502, { message: `Meta no recibió la plantilla: ${result.error}` });
    return NextResponse.json(result);
  }

  if (body.action === "test") {
    if (body.content.kind !== "campana" || !body.content.image) {
      return apiError("missing_image", 400, { message: "La prueba es de una campaña con su imagen." });
    }
    const parsedPhone = normalizePhone(body.phone);
    if (!parsedPhone) return apiError("invalid_phone", 400, { message: "Escribe el número con su indicativo, por ejemplo +57 312 301 9711." });
    const contact = await prisma.contact.findFirst({
      where: { phoneE164: parsedPhone.phoneE164 },
      select: { id: true, firstName: true, lastName: true },
    });
    const { sendCampaignTest } = await import("@/lib/crm/gifts/channels");
    const result = await sendCampaignTest({
      content: body.content,
      phoneE164: parsedPhone.phoneE164,
      name: contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") || null : null,
      contactId: contact?.id ?? null,
      staffId: staff.id,
    });
    if (!result.ok) return apiError("test_failed", 502, { message: result.error });
    return NextResponse.json(result);
  }

  if (body.content.kind === "campana") {
    if (!body.content.image) return apiError("missing_image", 400, { message: "La campaña necesita su imagen." });
    if (!body.content.offer?.trim()) {
      return apiError("missing_offer", 400, { message: "Escribe qué ofrece la campaña: es lo único que la asistente puede decir de ella." });
    }
    const chosen = body.content.templateKey ? await approvedTemplateFor(body.content.templateKey) : null;
    if (body.content.templateKey && !chosen) {
      return apiError("template_not_approved", 400, { message: "Esa plantilla no está aprobada en WhatsApp. Trae las plantillas otra vez o elige otra." });
    }
    // La cabecera aprobada (imagen, video o documento) tiene que ser del tipo del archivo subido.
    if (chosen?.metaTemplateName) {
      const headerFormat = await remoteTemplateHeaderFormat(chosen.metaTemplateName, chosen.metaTemplateLang ?? "es").catch(() => undefined);
      const problem = headerImageProblem({
        hasImage: true,
        templateTitle: chosen.title,
        headerFormat,
        mimeType: body.content.image.mimeType,
      });
      if (problem) return apiError("header_mismatch", 400, { message: problem });
    }
  }
  const result = await createGift({
    content: body.content,
    filter: body.filter,
    channels: body.channels,
    mode: body.mode,
    expect: body.expect,
    originId: body.originId ?? null,
    staffId: staff.id,
  });
  if (result.status === "changed") {
    return apiError("preview_changed", 409, {
      message: "La audiencia cambió desde la vista previa. Revisa los números y confirma otra vez.",
      preview: result.preview,
    });
  }
  if (result.status === "empty") return apiError("empty_audience", 400, { message: "No hay a quién enviarle el regalo." });
  return NextResponse.json(result);
});
