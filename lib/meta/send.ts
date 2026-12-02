import { whatsAppRecipient } from "@/lib/whatsapp-contact";
import { Conversation, Prisma } from "@prisma/client";
// Imported directly (not via `lib/storage/blob.ts`, which this whole module
// tree is reachable from through `lib/crm-tools/tools/*` →
// `lib/crm/conversations.ts` → here): that file pulls in `next/server` for its
// route-response helper, and the tools also run outside Next (stdio MCP,
// scripts). `get()` alone has no such dependency.
import { get } from "@vercel/blob";
import { prisma } from "@/lib/db";
import { isHumanSend } from "@/lib/crm/whatsapp-attention-rules";
import { urlButtonsFor } from "@/lib/crm/whatsapp-template-buttons";
import { noteHumanReply } from "@/lib/crm/whatsapp-agent/attention";
import { resolveDryRun } from "@/lib/notifications/platform/resolve";
import { resolveWhatsAppCredentials } from "./whatsapp-provider";
import { attachPendingStatuses } from "./status";
import {
  graphPost,
  graphPostForm,
  MetaApiError,
  type MetaCredentials,
} from "./client";
import {
  CREDENTIAL_EXPIRED_MESSAGE,
  reportPageCredentialFailure,
  resolvePageCredentials,
} from "./credentials";
import { resolveWindow, type WindowState } from "./window";
import { fitsInteractive, MAX_REPLY_BUTTONS, templateButtons, type MessageButton } from "./message-buttons";
import {
  buildMediaPayload,
  buildTemplatePayload,
  type WhatsAppImageRef,
  type WhatsAppTemplateInput,
} from "./whatsapp-payload";

export type { WhatsAppImageRef } from "./whatsapp-payload";

/**
 * Envío saliente unificado para WhatsApp, Messenger e Instagram.
 *
 * Instagram y Messenger salen por el **mismo** endpoint de la Página: al estar
 * la cuenta de IG vinculada a la Página, un solo token y una sola llamada
 * cubren los dos canales. Solo cambia el id del destinatario.
 */

export type SendAttachment = {
  /** URL del store privado de Blob — nunca se le pasa a Meta directamente
   * (no la alcanzaría). El envío baja los bytes con nuestro propio token y
   * se los sube a Meta él mismo. */
  url: string;
  mimeType: string;
  filename: string;
  /** Un sticker se envía como sticker (sin pie), no como imagen. */
  kind?: "sticker";
};

export type SendInput = {
  conversationId: string;
  body: string;
  staffUserId?: string | null;
  /**
   * Plantilla aprobada, obligatoria en WhatsApp fuera de la ventana de 24 h.
   * `headerImage` solo con plantillas aprobadas con cabecera IMAGE.
   */
  template?: WhatsAppTemplateInput | null;
  /**
   * Imagen ya subida a WhatsApp (o enlace público) para enviar dentro de la
   * ventana de 24 h, con `body` como pie. A diferencia de `attachment` no se
   * sube en cada mensaje: un envío masivo la sube una vez y la reutiliza.
   * Solo WhatsApp; fuera de la ventana va como cabecera de la plantilla.
   */
  image?: WhatsAppImageRef | null;
  /** Tipo de `image`: el envío masivo también puede llevar un video o un PDF. Por defecto imagen. */
  imageKind?: "image" | "video" | "document";
  /**
   * Solo para el hilo del CRM: la copia en Blob de `image` o de la cabecera
   * de la plantilla, para que el chat muestre la foto que salió. A Meta no se
   * le manda (ya tiene el id).
   */
  imageCopy?: { url: string; mimeType: string } | null;
  /**
   * Botón que abre un enlace, bajo el texto (solo WhatsApp y dentro de la
   * ventana de 24 h). Un botón se toca; un enlace suelto en el texto hay que
   * leerlo, reconocerlo y decidir tocarlo.
   */
  ctaUrl?: { label: string; url: string } | null;
  attachment?: SendAttachment | null;
  /** De dónde sale: `crm:<pantalla>`, `bulk:<envío>`, `approval`… */
  source?: string | null;
  /** Lo escribió la IA (se guarda en la misma fila, no en un segundo paso). */
  isAutoReply?: boolean;
  /**
   * Clave del envío: el mismo envío repetido (doble clic, reintento de red)
   * devuelve el mensaje ya creado en vez de mandarlo otra vez.
   */
  clientKey?: string | null;
  /**
   * `wamid` del mensaje al que responde (la cita de WhatsApp). Sale como
   * `context.message_id` y se guarda en la fila para pintar la cita.
   */
  replyToExternalId?: string | null;
  /**
   * Solo el aviso de bloqueo por contenido sexual: sale aunque el número ya
   * esté anotado como bloqueado (se anota antes, para que nada más le salga).
   */
  allowBlocked?: boolean;
  /**
   * La plantilla también dentro de las 24 h (campaña con la plantilla que eligió la dueña).
   * Sin esto, con la ventana abierta salía el texto de la plantilla sin su cabecera ni botones.
   */
  forceTemplate?: boolean;
  /**
   * Dentro de las 24 h, el texto sale como mensaje interactivo con estos botones de respuesta
   * (los de su plantilla, ya cortados a 20: `replyTitles`). Sin adjunto ni imagen.
   */
  replyButtons?: string[] | null;
  /** Botones de la plantilla cuando el código no los conoce (plantillas del Hub), solo para el chat. */
  shownButtons?: MessageButton[] | null;
};


/** Los botones de respuesta del mensaje interactivo, si este envío los lleva (solo texto). */
const interactiveReplies = (input: SendInput): string[] | null =>
  input.replyButtons?.length && !input.attachment && !input.image && !input.ctaUrl && fitsInteractive(input.body)
    ? input.replyButtons.slice(0, MAX_REPLY_BUTTONS)
    : null;

type MediaKind = "image" | "video" | "audio" | "document";

const mediaKindFor = (mimeType: string): MediaKind => {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
};

export type SendResult = {
  messageId: string;
  externalMessageId: string | null;
  dryRun: boolean;
};

export class MetaSendError extends Error {}

/** Un número bloqueado no recibe nada: ni texto, ni plantillas, ni reacciones. */
export class BlockedRecipientError extends MetaSendError {
  constructor() {
    super("Este número está bloqueado en WhatsApp: no se le puede escribir.");
    this.name = "BlockedRecipientError";
  }
}

const assertNotBlocked = async (channel: string, threadId: string): Promise<void> => {
  if (channel !== "WHATSAPP") return;
  const { isBlockedNumber } = await import("@/lib/crm/whatsapp-blocked-numbers");
  // Estricto: si no se pudo mirar, no sale (un error no puede escribirle a un bloqueado).
  if (await isBlockedNumber(threadId, { strict: true })) throw new BlockedRecipientError();
};
export class MetaWindowError extends MetaSendError {
  readonly window: WindowState;
  constructor(message: string, window: WindowState) {
    super(message);
    this.name = "MetaWindowError";
    this.window = window;
  }
}

const digitsOnly = (value: string): string => value.replace(/\D/g, "");

type GraphMessageResponse = {
  messages?: { id?: string }[];
  message_id?: string;
};

const readMessageId = (res: GraphMessageResponse): string | null =>
  res.messages?.[0]?.id ?? res.message_id ?? null;

/** Baja del store privado los bytes de un adjunto saliente ya subido por
 * `POST /api/admin/inbox/upload` — la contraparte de `rehostAttachment`
 * (que baja de Meta y sube a Blob) en sentido inverso. */
const fetchAttachmentBytes = async (attachment: SendAttachment): Promise<ArrayBuffer> => {
  const result = await get(attachment.url, { access: "private" });
  if (!result || result.stream === null) {
    throw new MetaSendError("No se pudo leer el adjunto para enviarlo.");
  }
  return new Response(result.stream).arrayBuffer();
};

/** Sube los bytes al endpoint de medios de WhatsApp y devuelve el `media_id`
 * que reemplaza a `link` en el mensaje — el store de Blob es privado, así
 * que un `link` público nunca fue una opción real aquí. Exportada para el
 * envío masivo con imagen, que la sube una vez y reutiliza el id. */
export const uploadWhatsAppMedia = async (
  buffer: ArrayBuffer,
  mimeType: string,
  credentials: MetaCredentials
): Promise<string> => {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("file", new Blob([buffer], { type: mimeType }));
  const res = await graphPostForm<{ id?: string }>(`${credentials.accountId}/media`, form, credentials);
  if (!res.id) throw new MetaSendError("WhatsApp no devolvió un id de medio.");
  return res.id;
};

const sendWhatsApp = async (
  conversation: Conversation,
  input: SendInput,
  window: WindowState,
  credentials: MetaCredentials
): Promise<string | null> => {
  // Quien escribe con nombre de usuario (sin número) llega con un id tipo
  // «PE.2290…»: se le responde con `recipient`. Quitarle las letras lo volvía
  // un número inexistente y WhatsApp devolvía «Message undeliverable».
  const target = whatsAppRecipient(conversation.externalThreadId, digitsOnly);
  // Citar un mensaje: WhatsApp lo muestra encima de la respuesta.
  const context = input.replyToExternalId ? { context: { message_id: input.replyToExternalId } } : {};

  // Fuera de ventana WhatsApp rechaza el texto libre. Antes esto se enviaba
  // igual y fallaba en silencio; ahora se exige plantilla de forma explícita.
  if (!window.isOpen || (input.forceTemplate && input.template)) {
    if (!input.template) {
      throw new MetaWindowError(
        "Fuera de la ventana de 24 h de WhatsApp: hace falta una plantilla aprobada.",
        window
      );
    }

    const res = await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...target,
        type: "template",
        // Una plantilla con botón de enlace dinámico sin su parámetro la rechaza Meta: si quien
        // llama no lo puso (la bandeja), el botón lleva a la página de inicio.
        template: buildTemplatePayload({
          ...input.template,
          urlButtons: input.template.urlButtons ?? urlButtonsFor(input.template.name, {}),
        }),
      },
      credentials
    );
    return readMessageId(res);
  }

  // Imagen ya subida (envío masivo): la misma forma que un adjunto de imagen,
  // con el texto de pie, pero sin bajarla ni subirla otra vez.
  if (input.image && !input.attachment) {
    const res = await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...target,
        ...context,
        type: input.imageKind ?? "image",
        [input.imageKind ?? "image"]: buildMediaPayload({
          kind: input.imageKind ?? "image",
          media: input.image,
          caption: input.body || null,
        }),
      },
      credentials
    );
    return readMessageId(res);
  }

  if (input.attachment) {
    const kind =
      input.attachment.kind === "sticker" ? "sticker" : mediaKindFor(input.attachment.mimeType);
    // WhatsApp audio messages reject a `caption` field outright — the only
    // media type of the four that doesn't support one. The text isn't
    // dropped, just delivered as its own follow-up message below. Stickers
    // don't take one either.
    const caption =
      kind !== "audio" && kind !== "sticker" && input.body ? input.body : undefined;
    const bytes = await fetchAttachmentBytes(input.attachment);
    const mediaId = await uploadWhatsAppMedia(bytes, input.attachment.mimeType, credentials);
    const res = await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...target,
        ...context,
        type: kind,
        [kind]: buildMediaPayload({
          kind,
          media: { id: mediaId },
          caption,
          filename: input.attachment.filename,
        }),
      },
      credentials
    );
    const messageId = readMessageId(res);

    if (kind === "audio" && input.body) {
      // Best-effort: the audio already delivered, so a caption failure
      // shouldn't turn the whole reply into a failed row.
      await graphPost<GraphMessageResponse>(
        `${credentials.accountId}/messages`,
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...target,
          type: "text",
          text: { preview_url: true, body: input.body },
        },
        credentials
      ).catch((e) => console.warn("[meta] caption follow-up failed", e));
    }

    return messageId;
  }

  const replies = interactiveReplies(input);
  if (replies) {
    // Botones de respuesta (los mismos de su plantilla): tocar uno llega como texto.
    const res = await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...target,
        ...context,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: input.body },
          action: { buttons: replies.map((title, i) => ({ type: "reply", reply: { id: `b${i + 1}`, title } })) },
        },
      },
      credentials
    );
    return readMessageId(res);
  }

  if (input.ctaUrl) {
    // `cta_url` es un mensaje interactivo: WhatsApp lo pinta como botón. La
    // etiqueta la corta a 20 caracteres, así que se recorta aquí antes de que
    // Meta rechace el envío entero por eso.
    const res = await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...target,
        ...context,
        type: "interactive",
        interactive: {
          type: "cta_url",
          body: { text: input.body },
          action: {
            name: "cta_url",
            parameters: {
              display_text: input.ctaUrl.label.slice(0, 20),
              url: input.ctaUrl.url,
            },
          },
        },
      },
      credentials
    );
    return readMessageId(res);
  }

  const res = await graphPost<GraphMessageResponse>(
    `${credentials.accountId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...target,
      ...context,
      type: "text",
      text: { preview_url: true, body: input.body },
    },
    credentials
  );
  return readMessageId(res);
};

/**
 * Reacciona (👍 ❤️ …) a un mensaje de WhatsApp. Un emoji vacío quita la
 * reacción, como en la app. WhatsApp solo acepta reacciones dentro de la
 * ventana de 24 h: fuera de ella se corta aquí con `MetaWindowError` en vez de
 * dejar que Meta la rechace. En modo prueba no sale nada (igual que los envíos).
 */
export const sendWhatsAppReaction = async (
  conversation: Pick<Conversation, "channel" | "externalThreadId" | "lastInboundAt">,
  wamid: string,
  emoji: string
): Promise<{ dryRun: boolean }> => {
  if (conversation.channel !== "WHATSAPP") {
    throw new MetaSendError("Solo se puede reaccionar en chats de WhatsApp.");
  }
  const window = resolveWindow(conversation.channel, conversation.lastInboundAt);
  if (!window.isOpen) {
    throw new MetaWindowError(
      "Pasaron más de 24 h desde su último mensaje: WhatsApp no deja reaccionar.",
      window
    );
  }
  await assertNotBlocked(conversation.channel, conversation.externalThreadId);
  if (await resolveDryRun()) return { dryRun: true };
  const credentials = await resolveWhatsAppCredentials();
  if (!credentials) {
    throw new MetaSendError("WhatsApp no está configurado: elige el proveedor y su clave en Ajustes → Canales.");
  }
  try {
    await graphPost<GraphMessageResponse>(
      `${credentials.accountId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...whatsAppRecipient(conversation.externalThreadId, digitsOnly),
        type: "reaction",
        reaction: { message_id: wamid, emoji },
      },
      credentials
    );
  } catch (e) {
    throw new MetaSendError(
      e instanceof MetaApiError
        ? `${e.message}${e.code ? ` (código ${e.code})` : ""}`
        : e instanceof Error
          ? e.message
          : "Error desconocido"
    );
  }
  return { dryRun: false };
};

const sendViaPage = async (
  conversation: Conversation,
  input: SendInput,
  window: WindowState,
  credentials: MetaCredentials
): Promise<string | null> => {
  if (window.requirement === "closed") {
    throw new MetaWindowError(
      "Pasaron más de 7 días desde el último mensaje: Meta no permite responder.",
      window
    );
  }

  const messagingFields: { messaging_type: string; tag?: string } = {
    messaging_type:
      window.requirement === "human_agent" ? "MESSAGE_TAG" : "RESPONSE",
    // Amplía la ventana a 7 días; requiere la función Human Agent aprobada.
    ...(window.requirement === "human_agent" ? { tag: "HUMAN_AGENT" } : {}),
  };

  if (input.attachment) {
    const kind = mediaKindFor(input.attachment.mimeType);
    const bytes = await fetchAttachmentBytes(input.attachment);
    // Messenger/Instagram's attachment payload has no caption field — any
    // body text rides along as a second, separate message below. No public
    // URL either (private Blob store): the bytes travel as multipart
    // `filedata`, same as WhatsApp's `/media` upload above.
    const form = new FormData();
    form.append("recipient", JSON.stringify({ id: conversation.externalThreadId }));
    form.append(
      "message",
      JSON.stringify({
        attachment: { type: kind === "document" ? "file" : kind, payload: { is_reusable: true } },
      })
    );
    form.append("messaging_type", messagingFields.messaging_type);
    if (messagingFields.tag) form.append("tag", messagingFields.tag);
    form.append("filedata", new Blob([bytes], { type: input.attachment.mimeType }), input.attachment.filename);

    const res = await graphPostForm<GraphMessageResponse>(`${credentials.accountId}/messages`, form, credentials);
    const messageId = readMessageId(res);

    if (input.body) {
      // Best-effort: the attachment already delivered, so a caption failure
      // shouldn't turn the whole reply into a failed row.
      await graphPost<GraphMessageResponse>(
        `${credentials.accountId}/messages`,
        {
          recipient: { id: conversation.externalThreadId },
          message: { text: input.body },
          ...messagingFields,
        },
        credentials
      ).catch((e) => console.warn("[meta] caption follow-up failed", e));
    }

    return messageId;
  }

  const res = await graphPost<GraphMessageResponse>(
    `${credentials.accountId}/messages`,
    {
      recipient: { id: conversation.externalThreadId },
      message: { text: input.body },
      ...messagingFields,
    },
    credentials
  );
  return readMessageId(res);
};

/**
 * Envía un mensaje y lo registra en el hilo.
 *
 * La fila de `ConversationMessage` se escribe siempre — también cuando Meta
 * rechaza el envío — con estado FAILED y el motivo. Un mensaje que desaparece
 * sin rastro es peor que uno marcado como fallido.
 */
export const sendMetaMessage = async (
  input: SendInput
): Promise<SendResult> => {
  const conversation = await prisma.conversation.findUnique({
    where: { id: input.conversationId },
  });
  if (!conversation) throw new MetaSendError("La conversación no existe.");
  if (!input.allowBlocked) await assertNotBlocked(conversation.channel, conversation.externalThreadId);

  const window = resolveWindow(conversation.channel, conversation.lastInboundAt);

  const pageCredentialsUsed =
    conversation.channel === "WHATSAPP" ? null : await resolvePageCredentials();
  const credentials =
    conversation.channel === "WHATSAPP"
      ? await resolveWhatsAppCredentials()
      : pageCredentialsUsed;

  if (!credentials) {
    throw new MetaSendError(
      conversation.channel === "WHATSAPP"
        ? "WhatsApp no está configurado: elige el proveedor y su clave en Ajustes → Canales."
        : "La Página de Meta no está configurada (META_PAGE_ID y META_PAGE_ACCESS_TOKEN)."
    );
  }

  if (input.clientKey) {
    const existing = await prisma.conversationMessage.findUnique({
      where: { clientKey: input.clientKey },
      select: { id: true, externalMessageId: true, status: true, failedReason: true },
    });
    if (existing && existing.status !== "FAILED") {
      return { messageId: existing.id, externalMessageId: existing.externalMessageId, dryRun: false };
    }
    // Un intento que falló no bloquea el reintento: suelta la clave.
    if (existing) {
      await prisma.conversationMessage.update({ where: { id: existing.id }, data: { clientKey: null } });
    }
  }

  // Sale la plantilla: fuera de las 24 h, o siempre si la campaña lo pide.
  const sendsTemplate = Boolean(input.template) && (!window.isOpen || Boolean(input.forceTemplate));
  // Los botones con que sale, para verlos en el chat del CRM (dueña, 2-dic).
  const replies = conversation.channel === "WHATSAPP" && !sendsTemplate ? interactiveReplies(input) : null;
  const buttons: MessageButton[] | null =
    conversation.channel !== "WHATSAPP"
      ? null
      : sendsTemplate
        ? (templateButtons(input.template!.name) ?? input.shownButtons ?? null)
        : replies
          ? replies.map((text) => ({ text, kind: "reply" as const }))
          : input.ctaUrl
            ? [{ text: input.ctaUrl.label.slice(0, 20), kind: "link" }]
            : null;

  // Same `StoredAttachment` shape inbound attachments persist as (see
  // `lib/meta/media.ts`) — `MessageBubble` already renders that shape
  // regardless of direction, so an outbound one needs no UI-side changes.
  // La imagen ya subida que de verdad sale (la misma rama que `sendWhatsApp`):
  // dentro de la ventana, `image`; fuera, la cabecera de la plantilla. Queda
  // como adjunto de imagen para que el chat no muestre solo el texto: con la
  // copia en Blob se ve la foto; sin ella, el aviso de «📷 Foto».
  const sentImage =
    conversation.channel !== "WHATSAPP" || input.attachment
      ? null
      : window.isOpen && !sendsTemplate
        ? (input.image ?? null)
        : (input.template?.headerImage ?? null);
  const attachments = input.attachment
    ? [
        {
          kind:
            input.attachment.kind === "sticker"
              ? "sticker"
              : mediaKindFor(input.attachment.mimeType),
          url: input.attachment.url,
          mimeType: input.attachment.mimeType,
          caption: input.body || null,
        },
      ]
    : sentImage
      ? [
          {
            kind: input.imageCopy?.mimeType ? mediaKindFor(input.imageCopy.mimeType) : "image",
            url: input.imageCopy?.url ?? null,
            mimeType: input.imageCopy?.mimeType ?? null,
            caption: input.body || null,
          },
        ]
      : undefined;

  // Bandeja de salida: la fila se escribe ANTES de llamar a WhatsApp (en
  // cola). Así un acuse que llega rapidísimo encuentra su mensaje, y si la
  // función se corta a mitad de envío queda rastro (el barrido lo marca).
  const message = await prisma.conversationMessage
    .create({
    data: {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      status: "QUEUED",
      statusRank: 0,
      body: input.body,
      attachments: attachments as unknown as Prisma.InputJsonValue | undefined,
      buttons: buttons ? (buttons as unknown as Prisma.InputJsonValue) : undefined,
      staffUserId: input.staffUserId ?? null,
      source: input.source ?? null,
      isAutoReply: input.isAutoReply ?? false,
      clientKey: input.clientKey ?? null,
      replyToExternalId: input.replyToExternalId ?? null,
    },
    select: { id: true },
  })
    .catch((e: unknown) => {
      // Dos clics a la vez con la misma clave: el segundo no envía.
      if (input.clientKey && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return null;
      }
      throw e;
    });
  if (!message) {
    const existing = await prisma.conversationMessage.findUniqueOrThrow({
      where: { clientKey: input.clientKey! },
      select: { id: true, externalMessageId: true },
    });
    return { messageId: existing.id, externalMessageId: existing.externalMessageId, dryRun: false };
  }

  const dryRun = await resolveDryRun();
  let externalMessageId: string | null = null;
  let failedReason: string | null = null;
  let failedCode: number | null = null;

  if (!dryRun) {
    try {
      externalMessageId =
        conversation.channel === "WHATSAPP"
          ? await sendWhatsApp(conversation, input, window, credentials)
          : await sendViaPage(conversation, input, window, credentials);
    } catch (e) {
      // La ventana se valida antes de llegar a la red: es un error del operador,
      // no un fallo de envío, así que no deja una fila fallida en el hilo.
      if (e instanceof MetaWindowError) {
        await prisma.conversationMessage.delete({ where: { id: message.id } }).catch(() => undefined);
        throw e;
      }
      if (e instanceof MetaApiError && typeof e.code === "number") failedCode = e.code;

      // Token de Página muerto: se marca la conexión como caída para que la
      // pantalla de Conexiones ofrezca reconectar, y el motivo que queda en el
      // hilo dice qué hacer en vez de un "código 190" que nadie puede accionar.
      // Solo aplica al token de Página guardado en la base: el de WhatsApp vive
      // en el entorno y no hay nada que marcar como caído.
      const storedAccountId =
        conversation.channel !== "WHATSAPP" &&
        pageCredentialsUsed?.source === "db"
          ? pageCredentialsUsed.socialAccountId
          : null;

      if (e instanceof MetaApiError && e.isAuthError && storedAccountId) {
        await reportPageCredentialFailure(e, storedAccountId);
        failedReason = CREDENTIAL_EXPIRED_MESSAGE;
      } else {
        failedReason =
          e instanceof MetaApiError
            ? `${e.message}${e.code ? ` (código ${e.code})` : ""}`
            : e instanceof Error
              ? e.message
              : "Error desconocido";
      }
    }
  }

  if (failedReason) {
    await prisma.conversationMessage.update({
      where: { id: message.id },
      data: { status: "FAILED", statusRank: 4, failedReason, failedCode },
    });
  } else {
    await prisma.conversationMessage.update({
      where: { id: message.id },
      data: { externalMessageId, status: "SENT", statusRank: 1 },
    });
    // Acuses que llegaron antes de conocer el wamid.
    if (externalMessageId) await attachPendingStatuses(message.id, externalMessageId);
  }

  if (!failedReason) {
    // Solo una persona contestando desde el CRM (o aprobando una propuesta)
    // deja el chat leído, consume el borrador y lo saca de «Te toca». La IA,
    // el saludo, los recordatorios y los masivos no: nadie miró ese chat.
    const human = isHumanSend(input);
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: new Date(),
        status: "PENDING",
        ...(human
          ? {
              unreadCount: 0,
              // Responder consume el borrador: dejarlo puesto invita a enviarlo dos veces.
              draftBody: null,
              draftSource: null,
              draftUpdatedAt: null,
            }
          : {}),
      },
    });
    // La IA contestó sola: su sugerencia anterior ya no vale (lo que Dayana
    // estaba escribiendo sí se queda).
    if (!human && input.isAutoReply && !input.source) {
      await prisma.conversation.updateMany({
        where: { id: conversation.id, draftSource: "AI" },
        data: { draftBody: null, draftSource: null, draftUpdatedAt: null },
      });
    }
    // Su respuesta la saca de «Te toca» (una propuesta aprobada la anota
    // `approveProposal`, que sabe hasta dónde leyó la IA). Si WhatsApp ya
    // avisó que no llegó (un acuse que se adelantó), no cuenta.
    if (human && input.source !== "approval" && conversation.channel === "WHATSAPP") {
      const row = await prisma.conversationMessage.findUnique({
        where: { id: message.id },
        select: { sentAt: true, status: true },
      });
      if (row && row.status !== "FAILED") {
        await noteHumanReply(conversation.id, row.sentAt, "reply").catch((e: unknown) =>
          console.warn("[meta] no se pudo cerrar «Te toca»", e)
        );
      }
    }
  }

  if (failedReason) throw new MetaSendError(failedReason);

  return { messageId: message.id, externalMessageId, dryRun };
};
