/**
 * Una entrega de regalo por un canal (ver `docs/regalos.md`). Cada función
 * devuelve un `ChannelOutcome` y nunca lanza: lo que falla queda como FAILED
 * con su motivo, para que el lote siga con las demás.
 *
 * Nada de aquí importa `next/server`: también corre en el e2e.
 */
import { get } from "@vercel/blob";

import { sendMetaMessage, type SendAttachment } from "@/lib/meta/send";
import { dispatchAndRecord } from "@/lib/notifications/dispatch";
import type { EmailAttachment } from "@/lib/notifications/channels/email";
import { classifyEmailError } from "@/lib/notifications/email-errors";
import { emailButton, escapeHtml, wrapEmailHtml } from "@/lib/notifications/templates/email-layout";

import { approvedTemplateFor, type WaTemplate } from "../whatsapp-templates";
import { recipientFromContact, sendWhatsAppToRecipient } from "../whatsapp-outbound";
import { personFirstName } from "@/lib/person-name";
import { giftSmsText, renderGiftMessage } from "./message";
import {
  CAMPAIGN_IMAGE_MAX_AGE_MS,
  CAMPAIGN_TEMPLATE_KEY,
  GIFT_EMAIL_ATTACH_MAX_BYTES,
  GIFT_TEMPLATE_KEY,
  type GiftChannel,
  type GiftContent,
  type GiftFile,
} from "./types";

export type ChannelOutcome = {
  status: "SENT" | "SKIPPED" | "FAILED";
  /** SKIPPED/FAILED: no_phone, opted_out, needs_template, no_email, quota… */
  reason?: string;
  /** WhatsApp: text | template. */
  mode?: "text" | "template";
  recipient?: string;
  providerId?: string;
  error?: string;
  /** Correo: la cuota de Resend se agotó; la entrega vuelve a PENDING. */
  quota?: boolean;
};

/** Se pueden reemplazar en las pruebas: nunca se manda nada real. */
export type GiftChannelDeps = {
  sendWhatsApp?: typeof sendWhatsAppToRecipient;
  sendMeta?: typeof sendMetaMessage;
  dispatch?: typeof dispatchAndRecord;
  readBlob?: (url: string) => Promise<ArrayBuffer>;
  template?: WaTemplate | null;
};

export type GiftDeliveryInput = {
  sendId: string;
  deliveryId: string;
  contactId: string;
  /** Nombre seguro o null. */
  name: string | null;
  content: GiftContent;
  /** La página del regalo de esta persona. */
  pageUrl: string;
  staffId: string | null;
};

const readPrivateBlob = async (url: string): Promise<ArrayBuffer> => {
  const result = await get(url, { access: "private" });
  if (!result || !("stream" in result) || !result.stream) throw new Error("No se pudo leer el archivo del regalo.");
  return new Response(result.stream).arrayBuffer();
};

/** «Enlace: url» por cada enlace, para el texto de WhatsApp y del correo plano. */
const linkLines = (content: GiftContent): string[] =>
  content.links.map((l) => `${l.label}: ${l.url}`);

/** El texto de WhatsApp dentro de la ventana: mensaje, enlaces y la página. */
export const whatsappGiftText = (content: GiftContent, name: string | null, pageUrl: string): string =>
  [
    renderGiftMessage(content.message, name).trim(),
    ...(content.links.length ? ["", ...linkLines(content)] : []),
    "",
    `Tu regalo, con todo junto: ${pageUrl}`,
  ].join("\n");

/**
 * Una variable de plantilla no admite saltos de línea ni tabulaciones (Meta la rechaza):
 * el mensaje de la campaña va en una sola línea.
 */
export const templateLine = (text: string): string =>
  text
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\t/g, " ")
    .replace(/ {4,}/g, " ")
    .trim()
    .slice(0, 900);

/** «Hola Ana, la promoción…» → «la promoción…» (para la plantilla, que ya saluda). */
export const withoutGreeting = (text: string): string => text.replace(/^\s*(hola|buen[oa]s? (dias|días|tardes|noches))\b[^,.!?\n]{0,40}[,.!]?\s*/i, "").trim() || text;

/**
 * Campaña (30-nov): imagen + texto. Dentro de las 24 h, la imagen con el texto de pie; fuera,
 * la plantilla `campana_imagen` (cabecera de imagen, {{nombre}}, {{mensaje}} y sus botones).
 * Marca `campana:<envío>`: la IA sabe que la respuesta es a esta campaña.
 */
const deliverCampaign = async (input: GiftDeliveryInput, deps: GiftChannelDeps, now: Date): Promise<ChannelOutcome> => {
  const recipient = await recipientFromContact(input.contactId);
  if (!recipient?.phoneE164) return { status: "SKIPPED", reason: "no_phone" };
  if (recipient.optedOut) return { status: "SKIPPED", reason: "opted_out" };
  const image = input.content.image ?? null;
  if (image && now.getTime() - new Date(image.at).getTime() > CAMPAIGN_IMAGE_MAX_AGE_MS) {
    return { status: "FAILED", reason: "image_expired", error: "La imagen de la campaña tiene más de 29 días en WhatsApp: súbela de nuevo." };
  }
  // La plantilla que eligió la dueña (30-nov) sale siempre como plantilla; si no, `campana_imagen`.
  const chosen = input.content.templateKey?.trim() || null;
  const templateKey = chosen ?? CAMPAIGN_TEMPLATE_KEY;
  const template = deps.template !== undefined ? deps.template : await approvedTemplateFor(templateKey);
  if (chosen && !template) {
    return { status: "FAILED", reason: "template_not_approved", error: "La plantilla de la campaña ya no está aprobada en WhatsApp." };
  }
  const send = deps.sendWhatsApp ?? sendWhatsAppToRecipient;
  const text = renderGiftMessage(input.content.message, input.name).trim();
  const first = personFirstName(input.name) ?? "";
  const result = await send({
    recipient: { ...recipient, name: input.name },
    text,
    templateKey,
    template,
    alwaysTemplate: Boolean(chosen),
    // Con la plantilla elegida, {{1}} es el nombre (sin nombre seguro, «😊»: WhatsApp no acepta
    // el parámetro vacío). Con `campana_imagen`, el saludo del mensaje no se repite.
    // Con la plantilla elegida, {{1}} es el nombre; una campaña v2 («Campaña con imagen (v2)»)
    // también lleva {{mensaje}}: sin él saldría «-».
    vars: chosen
      ? { var1: first || "😊", nombre: first, mensaje: templateLine(withoutGreeting(text)) }
      : { mensaje: templateLine(withoutGreeting(text)) },
    headerImage: image ? { id: image.id } : null,
    headerImageCopy: image?.url && image.mimeType ? { url: image.url, mimeType: image.mimeType } : null,
    headerImageScope: "all",
    source: `campana:${input.sendId}`,
    staffId: input.staffId,
    clientKey: `campana:${input.sendId}:${input.deliveryId}`,
  });
  if (result.status === "skipped") return { status: "SKIPPED", reason: result.reason, recipient: recipient.phoneE164 };
  if (result.status === "failed") {
    return { status: "FAILED", reason: "send_failed", error: result.error, recipient: recipient.phoneE164 };
  }
  return { status: "SENT", mode: result.mode, recipient: recipient.phoneE164, providerId: result.messageId };
};

/**
 * Prueba de una campaña (dueña, 30-nov: «primero me las envías a mí»): la misma imagen y la
 * misma plantilla a UN número, siempre como plantilla (con sus botones aunque esté dentro de
 * las 24 h). Marca `bulk:campana-prueba`: es un envío automático y la IA no lo toma como la
 * campaña. No crea la campaña ni cuenta en sus resultados.
 */
export const sendCampaignTest = async (
  input: { content: GiftContent; phoneE164: string; name: string | null; contactId: string | null; staffId: string | null },
  deps: GiftChannelDeps = {}
): Promise<{ ok: true; mode: "text" | "template" } | { ok: false; error: string }> => {
  const image = input.content.image ?? null;
  const templateKey = input.content.templateKey?.trim() || CAMPAIGN_TEMPLATE_KEY;
  const template = deps.template !== undefined ? deps.template : await approvedTemplateFor(templateKey);
  if (!template) return { ok: false, error: "La plantilla de la campaña no está aprobada en WhatsApp." };
  const text = renderGiftMessage(input.content.message, input.name).trim();
  const first = personFirstName(input.name) ?? "";
  const chosen = Boolean(input.content.templateKey?.trim());
  const result = await (deps.sendWhatsApp ?? sendWhatsAppToRecipient)({
    recipient: { contactId: input.contactId, phoneE164: input.phoneE164, name: input.name, optedOut: false },
    text,
    templateKey,
    template,
    alwaysTemplate: true,
    // Con la plantilla elegida, {{1}} es el nombre; una campaña v2 («Campaña con imagen (v2)»)
    // también lleva {{mensaje}}: sin él saldría «-».
    vars: chosen
      ? { var1: first || "😊", nombre: first, mensaje: templateLine(withoutGreeting(text)) }
      : { mensaje: templateLine(withoutGreeting(text)) },
    headerImage: image ? { id: image.id } : null,
    headerImageCopy: image?.url && image.mimeType ? { url: image.url, mimeType: image.mimeType } : null,
    headerImageScope: "all",
    source: "bulk:campana-prueba",
    staffId: input.staffId,
    clientKey: `campana-prueba:${input.phoneE164}:${Date.now()}`,
  });
  if (result.status === "sent") return { ok: true, mode: result.mode };
  if (result.status === "skipped") return { ok: false, error: `No salió (${result.reason}).` };
  return { ok: false, error: result.error };
};

const deliverWhatsApp = async (input: GiftDeliveryInput, deps: GiftChannelDeps): Promise<ChannelOutcome> => {
  if (input.content.kind === "campana") return deliverCampaign(input, deps, new Date());
  const recipient = await recipientFromContact(input.contactId);
  if (!recipient?.phoneE164) return { status: "SKIPPED", reason: "no_phone" };
  if (recipient.optedOut) return { status: "SKIPPED", reason: "opted_out" };
  const template = deps.template !== undefined ? deps.template : await approvedTemplateFor(GIFT_TEMPLATE_KEY);
  const send = deps.sendWhatsApp ?? sendWhatsAppToRecipient;
  const clientKey = `regalo:${input.sendId}:${input.deliveryId}`;
  const source = `regalo:${input.sendId}`;

  const result = await send({
    recipient: { ...recipient, name: input.name },
    text: whatsappGiftText(input.content, input.name, input.pageUrl),
    templateKey: GIFT_TEMPLATE_KEY,
    template,
    vars: { regalo: input.content.title, enlace: input.pageUrl },
    source,
    staffId: input.staffId,
    clientKey,
  });
  if (result.status === "skipped") return { status: "SKIPPED", reason: result.reason, recipient: recipient.phoneE164 };
  if (result.status === "failed") {
    return { status: "FAILED", reason: "send_failed", error: result.error, recipient: recipient.phoneE164 };
  }

  // Dentro de la ventana, cada archivo va como su propio mensaje (imagen,
  // video, audio o documento). Fuera, la plantilla solo lleva el enlace a la
  // página, donde están todos.
  const fileErrors: string[] = [];
  if (result.mode === "text") {
    const sendMeta = deps.sendMeta ?? sendMetaMessage;
    for (const file of input.content.files) {
      const attachment: SendAttachment = { url: file.blobUrl, mimeType: file.mimeType, filename: file.filename };
      try {
        await sendMeta({
          conversationId: result.conversationId,
          body: "",
          attachment,
          staffUserId: input.staffId,
          source,
          clientKey: `${clientKey}:archivo:${file.id}`,
        });
      } catch (e) {
        fileErrors.push(`${file.filename}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return {
    status: "SENT",
    mode: result.mode,
    recipient: recipient.phoneE164,
    providerId: result.messageId,
    // El mensaje salió y la página tiene todo: un archivo que no salió no
    // convierte la entrega en fallo, pero queda anotado.
    error: fileErrors.length ? `Archivos que no salieron por WhatsApp (están en su página): ${fileErrors.join("; ")}` : undefined,
  };
};

const paragraphsHtml = (text: string): string =>
  text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

export const giftEmailSubject = (content: GiftContent): string => `Un regalo para ti: ${content.title}`;

export const giftEmailHtml = (content: GiftContent, name: string | null, pageUrl: string): string =>
  wrapEmailHtml({
    eyebrow: "Un regalo de Dayana",
    title: content.title,
    preheader: `Dayana te comparte ${content.title}`,
    bodyHtml:
      paragraphsHtml(renderGiftMessage(content.message, name)) +
      (content.links.length
        ? `<p style="margin:8px 0 0;">${content.links.map((l) => emailButton(l.url, l.label, "secondary")).join("")}</p>`
        : ""),
    ctaPrimary: { href: pageUrl, label: "Ver tu regalo" },
    footnote: `Guarda este correo: tu regalo queda aquí cuando quieras. Si el botón no abre, copia este enlace: ${pageUrl}`,
  });

export const giftEmailText = (content: GiftContent, name: string | null, pageUrl: string): string =>
  [
    renderGiftMessage(content.message, name).trim(),
    ...(content.links.length ? ["", ...linkLines(content)] : []),
    "",
    `Tu regalo: ${pageUrl}`,
  ].join("\n");

/** Los archivos van adjuntos solo si en total caben; si no, solo la página. */
export const filesToAttach = (files: GiftFile[]): GiftFile[] =>
  files.reduce((n, f) => n + f.size, 0) <= GIFT_EMAIL_ATTACH_MAX_BYTES ? files : [];

const deliverEmail = async (
  input: GiftDeliveryInput,
  deps: GiftChannelDeps,
  attachmentCache: Map<string, EmailAttachment>
): Promise<ChannelOutcome> => {
  let attachments: EmailAttachment[] | undefined;
  try {
    const files = filesToAttach(input.content.files);
    if (files.length) {
      const read = deps.readBlob ?? readPrivateBlob;
      attachments = [];
      for (const f of files) {
        let a = attachmentCache.get(f.id);
        if (!a) {
          a = { filename: f.filename, content: Buffer.from(await read(f.blobUrl)).toString("base64"), contentType: f.mimeType };
          attachmentCache.set(f.id, a);
        }
        attachments.push(a);
      }
    }
  } catch {
    // Sin los adjuntos el correo igual lleva la página con todo.
    attachments = undefined;
  }
  const dispatch = deps.dispatch ?? dispatchAndRecord;
  const { result } = await dispatch({
    contactId: input.contactId,
    channel: "EMAIL",
    // Sin `campaignId` a propósito: no es marketing, así que sin
    // List-Unsubscribe y a la bandeja principal (ver CLAUDE.md).
    templateKey: "regalo",
    subject: giftEmailSubject(input.content),
    body: giftEmailText(input.content, input.name, input.pageUrl),
    html: giftEmailHtml(input.content, input.name, input.pageUrl),
    text: giftEmailText(input.content, input.name, input.pageUrl),
    attachments,
  });
  return fromDispatch(result, "EMAIL");
};

const deliverSms = async (input: GiftDeliveryInput, deps: GiftChannelDeps): Promise<ChannelOutcome> => {
  const dispatch = deps.dispatch ?? dispatchAndRecord;
  const { result } = await dispatch({
    contactId: input.contactId,
    channel: "SMS",
    templateKey: "regalo",
    body: giftSmsText({ name: input.name, title: input.content.title, url: input.pageUrl }),
  });
  return fromDispatch(result, "SMS");
};

type DispatchResult = Awaited<ReturnType<typeof dispatchAndRecord>>["result"];

const fromDispatch = (result: DispatchResult, channel: "EMAIL" | "SMS"): ChannelOutcome => {
  if (result.status === "SENT") {
    return { status: "SENT", recipient: result.recipient, providerId: result.providerId };
  }
  if (result.status === "SKIPPED") {
    const msg = result.errorMessage ?? "";
    // El despachador no da un código: se distingue por su texto (dispatch.ts).
    const reason = /sin credenciales/i.test(msg)
      ? "channel_off"
      : /NOTIFICATIONS_ENABLED/.test(msg)
        ? "notifications_off"
        : channel === "EMAIL"
          ? "no_email"
          : "no_phone";
    return {
      status: "SKIPPED",
      reason,
      error: result.errorMessage,
      recipient: result.recipient,
    };
  }
  const quota = channel === "EMAIL" && classifyEmailError(result.errorMessage ?? "") === "quota";
  return {
    status: "FAILED",
    reason: quota ? "quota" : "send_failed",
    error: result.errorMessage,
    recipient: result.recipient,
    quota,
  };
};

export const deliverGift = (
  channel: GiftChannel,
  input: GiftDeliveryInput,
  deps: GiftChannelDeps = {},
  attachmentCache: Map<string, EmailAttachment> = new Map()
): Promise<ChannelOutcome> =>
  (channel === "whatsapp"
    ? deliverWhatsApp(input, deps)
    : channel === "email"
      ? deliverEmail(input, deps, attachmentCache)
      : deliverSms(input, deps)
  ).catch((e: unknown) => ({
    status: "FAILED" as const,
    reason: "send_failed",
    error: e instanceof Error ? e.message : String(e),
  }));
