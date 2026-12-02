import type {
  ConversationChannel,
  MessageDeliveryStatus,
} from "@prisma/client";

import { isWhatsAppUserId } from "@/lib/whatsapp-contact";

/**
 * Normalización de los webhooks de Meta.
 *
 * WhatsApp, Messenger e Instagram llegan al mismo endpoint con tres formas
 * distintas. Todo lo que sabe de esas diferencias vive aquí: el resto del
 * sistema solo ve `NormalizedEvent`, así que añadir un canal no toca ni la
 * persistencia ni la interfaz.
 *
 * Este módulo es puro — sin Prisma, sin red — para poder probarlo con payloads
 * de ejemplo del panel de Meta.
 */

export type NormalizedAttachment = {
  kind: "image" | "video" | "audio" | "document" | "sticker" | "unknown";
  /** WhatsApp entrega un id que hay que resolver; Messenger/IG dan la URL. */
  mediaId?: string;
  url?: string;
  mimeType?: string;
  caption?: string;
};

export type NormalizedMessage = {
  kind: "message";
  channel: ConversationChannel;
  /** Cuenta que recibió el mensaje: phone_number_id, page id o ig id. */
  metaAccountId: string;
  /** Identidad de la persona: teléfono, PSID o IGSID. Clave del hilo. */
  threadId: string;
  /**
   * Otros ids de la misma persona en este mensaje (WhatsApp: el id de usuario
   * cuando vino el teléfono, o al revés). Si ya hay un chat con uno de ellos,
   * el mensaje va a ese chat y no se abre otro.
   */
  altThreadIds?: string[];
  externalMessageId: string;
  /** Un eco (enviado desde la app de Meta) se guarda como saliente. */
  isEcho: boolean;
  body: string | null;
  attachments: NormalizedAttachment[];
  replyToExternalId: string | null;
  sentAt: Date;
  participantName: string | null;
  /**
   * WhatsApp: el nombre de usuario («@saracon_S», 2026) que trae `contacts[].profile.username`.
   * Quien escribe sin número visible solo se reconoce por él (dueña, 2-dic: «en caso de que
   * no tenga el teléfono, que se guarde ese arroba de usuario»).
   */
  participantHandle?: string | null;
  /**
   * Mensaje antiguo que llega en la sincronización del historial de la app
   * (coexistencia). Se guarda para que la IA aprenda y para que el hilo tenga
   * contexto, pero no avisa, no saluda y no dispara la respuesta automática:
   * es pasado, no alguien esperando.
   */
  isHistory?: boolean;
  /**
   * Aviso de sistema, no algo que la persona escribió: una reacción, una
   * encuesta, un «ver una vez», un mensaje editado… Se guarda como aviso gris:
   * no despierta a la IA, no suma no leídos y no abre la ventana de 24 h.
   */
  system?: boolean;
  /**
   * No es un mensaje nuevo sino un cambio sobre otro: una reacción (emoji
   * vacío = la quitó), una edición o un «eliminar para todos». Se aplica al
   * mensaje original; si todavía no está guardado, queda como aviso gris.
   */
  action?:
    | { type: "reaction"; targetId: string; emoji: string }
    | { type: "edit"; targetId: string; body: string | null }
    | { type: "revoke"; targetId: string };
};

/** Un contacto de la libreta de la app de WhatsApp Business (coexistencia). */
export type NormalizedContactSync = {
  kind: "contact";
  /** Teléfono en dígitos, sin `+`, igual que el id del hilo de WhatsApp. */
  phone: string;
  name: string | null;
  action: "add" | "remove";
};

export type NormalizedStatus = {
  kind: "status";
  externalMessageId: string;
  status: MessageDeliveryStatus;
  at: Date;
  failedReason: string | null;
  /** Código de error de WhatsApp (131047, 131051…), si falló. */
  failedCode?: number | null;
};

/**
 * Meta revisó una plantilla (aprobada, rechazada, pausada…) o le cambió la
 * categoría. Llega por el mismo webhook: el CRM se entera al instante.
 */
export type NormalizedTemplateUpdate = {
  kind: "template";
  name: string;
  language: string | null;
  /** APPROVED | REJECTED | PAUSED | DISABLED | PENDING… (null si solo cambió la categoría) */
  status: string | null;
  reason: string | null;
  newCategory: string | null;
};

export type NormalizedEvent =
  NormalizedMessage | NormalizedStatus | NormalizedContactSync | NormalizedTemplateUpdate;

// ── Utilidades ─────────────────────────────────────────────────────────────

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * WhatsApp manda epoch en **segundos** como string; Messenger manda epoch en
 * milisegundos como number. Confundirlos coloca los mensajes en 1970 o en el
 * año 57000, y el hilo se ordena mal sin que nada falle ruidosamente.
 */
const secondsToDate = (value: unknown): Date => {
  const n = Number(value);
  return Number.isFinite(n) ? new Date(n * 1000) : new Date();
};

const millisToDate = (value: unknown): Date => {
  const n = Number(value);
  return Number.isFinite(n) ? new Date(n) : new Date();
};

const ATTACHMENT_KINDS = new Set([
  "image",
  "video",
  "audio",
  "document",
  "sticker",
]);

const toAttachmentKind = (raw: string | null): NormalizedAttachment["kind"] =>
  raw && ATTACHMENT_KINDS.has(raw)
    ? (raw as NormalizedAttachment["kind"])
    : "unknown";

// ── WhatsApp Cloud API ─────────────────────────────────────────────────────

const WHATSAPP_STATUS: Record<string, MessageDeliveryStatus> = {
  sent: "SENT",
  delivered: "DELIVERED",
  read: "READ",
  failed: "FAILED",
};

/**
 * Mensajes de WhatsApp que no son texto ni archivo. Devuelve el texto que los
 * representa, `null` si no hay nada que guardar, o `undefined` si el tipo no
 * es de estos (texto o archivo, que se tratan aparte).
 */
const describeSpecialMessage = (
  type: string | null,
  message: Record<string, unknown>
): string | null | undefined => {
  switch (type) {
    case "reaction": {
      const emoji = asString(asRecord(message.reaction)?.emoji);
      // Quitar una reacción llega como reacción vacía: no es un mensaje.
      return emoji ? `Reaccionó ${emoji}` : null;
    }
    case "location": {
      const loc = asRecord(message.location);
      const lat = loc?.latitude;
      const lng = loc?.longitude;
      const label = [asString(loc?.name), asString(loc?.address)].filter(Boolean).join(" · ");
      return `📍 Ubicación${label ? `: ${label}` : ""}${
        lat != null && lng != null ? `
https://maps.google.com/?q=${lat},${lng}` : ""
      }`;
    }
    case "contacts": {
      const names = asArray(message.contacts)
        .map((c) => {
          const rec = asRecord(c);
          const name = asString(asRecord(rec?.name)?.formatted_name);
          const phone = asString(asRecord(asArray(rec?.phones)[0])?.phone);
          return [name, phone].filter(Boolean).join(" ");
        })
        .filter(Boolean);
      return `👤 Contacto compartido: ${names.join(", ") || "sin datos"}`;
    }
    case "interactive": {
      const i = asRecord(message.interactive);
      const reply = asRecord(i?.button_reply) ?? asRecord(i?.list_reply);
      return asString(reply?.title) ?? "(respuesta a un botón)";
    }
    case "button":
      return asString(asRecord(message.button)?.text) ?? "(respuesta a un botón)";
    case "request_welcome":
      return "👋 Abrió el chat";
    case "order": {
      const items = asArray(asRecord(message.order)?.product_items).length;
      return `🛒 Pedido${items ? ` (${items} producto${items === 1 ? "" : "s"})` : ""}`;
    }
    case "ephemeral":
      return "(Mensaje temporal: ábrelo en el celular)";
    case "unsupported":
    case "unknown":
      return "(Mensaje que WhatsApp no deja ver aquí: ábrelo en el celular)";
    case "system":
      return null;
    default:
      return undefined;
  }
};

/**
 * Un mensaje de WhatsApp en formato Cloud API. El mismo objeto llega en
 * `messages` (entrante), en `message_echoes` (lo que Dayana escribe desde la
 * app del celular) y dentro de `history` (el pasado); solo cambia de quién es
 * el hilo y hacia dónde va.
 */
/**
 * Lo que WhatsApp manda como `unsupported` (o con `errors[]`) en coexistencia.
 * - `null`: no es un mensaje (marcadores internos): no se guarda nada.
 * - texto: se guarda como aviso gris de sistema.
 */
const UNSUPPORTED_LABEL: Record<string, string | null> = {
  media_placeholder: null,
  keep_in_chat: null,
  pin: null,
  edit: "✏️ Editó un mensaje (el cambio solo se ve en el celular)",
  poll_creation: "📊 Envió una encuesta: ábrela en el celular",
  poll_update: "📊 Votó en una encuesta",
  group_invite: "👥 Compartió una invitación a un grupo",
  gif: "GIF: ábrelo en el celular",
  view_once: "👁️ Foto o video de «ver una vez»: ábrelo en el celular",
  reaction: null,
};

export const classifyUnsupported = (
  message: Record<string, unknown>
): { skip: true } | { skip: false; body: string } => {
  const sub = asString(asRecord(message.unsupported)?.type);
  if (sub && sub in UNSUPPORTED_LABEL) {
    const label = UNSUPPORTED_LABEL[sub];
    return label === null ? { skip: true } : { skip: false, body: label };
  }
  const err = asRecord(asArray(message.errors)[0]);
  const code = typeof err?.code === "number" ? err.code : null;
  return {
    skip: false,
    body:
      code === 131060
        ? "Mensaje que WhatsApp aún no deja ver aquí: ábrelo en el celular"
        : `Mensaje que WhatsApp no deja ver aquí${sub ? ` (${sub})` : ""}${code ? ` · código ${code}` : ""}: ábrelo en el celular`,
  };
};

const parseWhatsAppMessage = (
  message: Record<string, unknown>,
  ctx: {
    metaAccountId: string;
    threadId: string;
    altThreadIds?: (string | null)[];
    isEcho: boolean;
    participantName: string | null;
    participantHandle?: string | null;
    isHistory?: boolean;
  }
): NormalizedMessage | null => {
  const id = asString(message.id);
  if (!id) return null;

  const type = asString(message.type);
  // En el historial, los medios llegan primero como marcador vacío. Un
  // marcador no dice nada: se omite.
  if (type === "media_placeholder") return null;

  const attachments: NormalizedAttachment[] = [];
  let body = asString(asRecord(message.text)?.body);
  let system = false;

  // Reacciones, ediciones y «eliminar para todos»: cambios sobre otro mensaje.
  let action: NormalizedMessage["action"];
  if (type === "reaction") {
    const r = asRecord(message.reaction);
    const targetId = asString(r?.message_id);
    const emoji = asString(r?.emoji) ?? "";
    if (targetId) {
      action = { type: "reaction", targetId, emoji };
      body = emoji ? `Reaccionó ${emoji}` : "Quitó una reacción";
      system = true;
    }
  } else if (type === "revoke") {
    const targetId = asString(asRecord(message.revoke)?.original_message_id);
    if (targetId) {
      action = { type: "revoke", targetId };
      body = "🚫 Eliminó un mensaje";
      system = true;
    }
  } else if (type === "edit") {
    const e = asRecord(message.edit);
    const targetId = asString(e?.original_message_id);
    const newBody = asString(asRecord(asRecord(e?.message)?.text)?.body) ?? asString(asRecord(e?.text)?.body);
    if (targetId) {
      action = { type: "edit", targetId, body: newBody };
      body = "✏️ Editó un mensaje";
      system = true;
    }
  }

  // Tipos que WhatsApp no pasa a la API en coexistencia: marcadores internos
  // (no son mensajes: antes aparecían como si la persona hubiera mandado un
  // archivo) y cosas que solo se ven en el celular (aviso gris).
  if (type === "unsupported" || (type === "unknown" && asArray(message.errors).length > 0)) {
    const c = classifyUnsupported(message);
    if (c.skip) return null;
    body = c.body;
    system = true;
  }

  // Lo que no es texto ni archivo se convierte en texto legible: si no, en el
  // CRM salía como «unknown» y la IA no sabía qué le habían mandado.
  const special = system || action ? undefined : describeSpecialMessage(type, message);
  if (system) {
    // ya clasificado arriba
  } else if (special !== undefined) {
    if (special === null) return null;
    body = special;
    // Una reacción no es un mensaje nuevo: no despierta a la IA.
    if (type === "reaction") system = true;
  } else if (type && type !== "text") {
    const media = asRecord(message[type]);
    if (!media || (!ATTACHMENT_KINDS.has(type) && !asString(media.id))) {
      // Un tipo nuevo de WhatsApp sin archivo que bajar (encuesta, «ver una
      // vez», etc.): se dice qué es en vez de un adjunto vacío que «no carga».
      console.warn(`[whatsapp] tipo de mensaje sin soporte: ${type} (${Object.keys(message).join(",")})`);
      body = body ?? `(Mensaje de WhatsApp tipo «${type}» que no se puede ver aquí: ábrelo en el celular)`;
      system = true;
    } else {
      const caption = asString(media.caption);
      const mime = asString(media.mime_type);
      attachments.push({
        // Tipo por lo que el archivo ES: un video mandado «como archivo» se ve como video.
        kind: ATTACHMENT_KINDS.has(type) && type !== "document"
          ? toAttachmentKind(type)
          : mime?.startsWith("video/")
            ? "video"
            : mime?.startsWith("audio/")
              ? "audio"
              : mime?.startsWith("image/")
                ? "image"
                : toAttachmentKind(type),
        mediaId: asString(media.id) ?? undefined,
        mimeType: asString(media.mime_type) ?? undefined,
        caption: caption ?? undefined,
      });
      // El pie de foto es el texto del mensaje para quien lo lee.
      if (!body && caption) body = caption;
    }
  }

  const referral = asRecord(message.referral);
  if (referral) {
    const ad = asString(referral.headline) ?? asString(referral.body) ?? asString(referral.source_url);
    body = `${body ?? ""}${body ? "\n" : ""}(Llegó desde un anuncio${ad ? `: ${ad}` : ""})`;
  }

  return {
    kind: "message",
    channel: "WHATSAPP",
    metaAccountId: ctx.metaAccountId,
    threadId: ctx.threadId,
    ...altIds(ctx.threadId, ctx.altThreadIds),
    externalMessageId: id,
    isEcho: ctx.isEcho,
    body,
    attachments,
    replyToExternalId: asString(asRecord(message.context)?.id),
    sentAt: secondsToDate(message.timestamp),
    participantName: ctx.participantName,
    ...(ctx.participantHandle ? { participantHandle: ctx.participantHandle } : {}),
    ...(ctx.isHistory ? { isHistory: true } : {}),
    ...(system ? { system: true } : {}),
    ...(action ? { action } : {}),
  };
};

const digits = (value: string | null): string | null =>
  value ? value.replace(/\D/g, "") || null : null;

/**
 * Id de una persona en WhatsApp: el teléfono en dígitos, o el id de usuario
 * (BSUID, «PE.2290…») tal cual. Pasarlo por `digits` lo volvía un número que
 * no existe y abría un chat fantasma.
 */
const whatsAppId = (value: string | null): string | null =>
  value && isWhatsAppUserId(value.trim()) ? value.trim() : digits(value);

/** «saracon_S» / «@saracon_S» → «@saracon_S»; vacío o raro → null. */
export const whatsAppHandle = (username: string | null | undefined): string | null => {
  const u = username?.trim().replace(/^@+/, "");
  return u && /^[\p{L}\p{N}._-]{1,60}$/u.test(u) ? `@${u}` : null;
};

/** Los ids alternos, sin repetir el principal ni vacíos. */
const altIds = (threadId: string, alts: (string | null)[] | undefined): { altThreadIds?: string[] } => {
  const out = [...new Set((alts ?? []).map((a) => whatsAppId(a)).filter((a): a is string => Boolean(a) && a !== threadId))];
  return out.length ? { altThreadIds: out } : {};
};

/**
 * Lo que Dayana escribe desde la app del celular (coexistencia). Va al hilo
 * del destinatario (`to`), como saliente.
 */
const normalizeWhatsAppEchoes = (
  value: Record<string, unknown>
): NormalizedEvent[] => {
  const metaAccountId =
    asString(asRecord(value.metadata)?.phone_number_id) ?? "unknown";
  const events: NormalizedEvent[] = [];
  for (const entry of asArray(value.message_echoes)) {
    const message = asRecord(entry);
    const toUser = asString(message?.to_user_id);
    const to = whatsAppId(asString(message?.to) ?? toUser);
    if (!message || !to) continue;
    const parsed = parseWhatsAppMessage(message, {
      metaAccountId,
      threadId: to,
      altThreadIds: [toUser],
      isEcho: true,
      participantName: null,
    });
    if (parsed) events.push(parsed);
  }
  return events;
};

/**
 * El historial de la app (hasta 6 meses), que Meta manda una sola vez al
 * conectar el número en coexistencia. Cada hilo trae su id (el teléfono de la
 * persona) y sus mensajes; los que no salen de la persona son de Dayana.
 */
const normalizeWhatsAppHistory = (
  value: Record<string, unknown>
): NormalizedEvent[] => {
  const metaAccountId =
    asString(asRecord(value.metadata)?.phone_number_id) ?? "unknown";
  const events: NormalizedEvent[] = [];

  for (const rawChunk of asArray(value.history)) {
    const chunk = asRecord(rawChunk);
    for (const rawThread of asArray(chunk?.threads)) {
      const thread = asRecord(rawThread);
      const threadId = whatsAppId(asString(thread?.id));
      if (!thread || !threadId) continue;

      for (const rawMessage of asArray(thread.messages)) {
        const message = asRecord(rawMessage);
        if (!message) continue;
        const from = whatsAppId(asString(message.from));
        const parsed = parseWhatsAppMessage(message, {
          metaAccountId,
          threadId,
          isEcho: from !== null && from !== threadId,
          participantName: null,
          isHistory: true,
        });
        if (parsed) events.push(parsed);
      }
    }
  }
  return events;
};

/** La libreta de contactos de la app (coexistencia). */
const normalizeWhatsAppStateSync = (
  value: Record<string, unknown>
): NormalizedEvent[] => {
  const events: NormalizedEvent[] = [];
  for (const raw of asArray(value.state_sync)) {
    const item = asRecord(raw);
    if (asString(item?.type) !== "contact") continue;
    const contact = asRecord(item?.contact);
    const phone = digits(asString(contact?.phone_number));
    if (!phone) continue;
    events.push({
      kind: "contact",
      phone,
      name: asString(contact?.full_name) ?? asString(contact?.first_name),
      action: asString(item?.action) === "remove" ? "remove" : "add",
    });
  }
  return events;
};

const normalizeWhatsAppValue = (
  value: Record<string, unknown>
): NormalizedEvent[] => {
  const events: NormalizedEvent[] = [];

  const metaAccountId =
    asString(asRecord(value.metadata)?.phone_number_id) ?? "unknown";

  // `contacts` trae el nombre de perfil y el nombre de usuario, indexados por wa_id / user_id,
  // no por mensaje. Se resuelven a mapas antes de recorrer los mensajes.
  const profileNames = new Map<string, string>();
  const usernames = new Map<string, string>();
  const contacts = asArray(value.contacts).map(asRecord).filter(Boolean) as Record<string, unknown>[];
  for (const contact of contacts) {
    const name = asString(asRecord(contact.profile)?.name);
    const handle = whatsAppHandle(asString(asRecord(contact.profile)?.username));
    for (const key of [asString(contact.wa_id), asString(contact.user_id)]) {
      if (key && name) profileNames.set(key, name);
      if (key && handle) usernames.set(key, handle);
    }
  }

  for (const entry of asArray(value.messages)) {
    const message = asRecord(entry);
    if (!message) continue;
    // Los ids alternos solo del contacto que es ESTA persona (por su teléfono o
    // su id de usuario). Un aviso puede traer mensajes de varias personas:
    // tomar el primer contacto mezclaría los chats.
    const fromPhone = asString(message.from);
    const fromUser = asString(message.from_user_id);
    const own =
      contacts.find((c) => {
        const waId = asString(c.wa_id);
        const userId = asString(c.user_id);
        return (waId !== null && waId === fromPhone) || (userId !== null && userId === fromUser);
      }) ?? (contacts.length === 1 && !fromPhone ? contacts[0] : undefined);
    // Con los nombres de usuario de WhatsApp (2026) un mensaje puede llegar sin
    // `from` (el teléfono), solo con el id de usuario. Antes esos mensajes se
    // descartaban en silencio: nunca aparecían en el CRM. El hilo es el teléfono
    // si viene —en el mensaje o en su contacto (`wa_id`: Sara, 2-dic, llegaba con
    // número y el chat quedó sin él)—, si no el id de usuario.
    const from =
      fromPhone ??
      asString(own?.wa_id) ??
      fromUser ??
      asString(contacts[0]?.wa_id) ??
      asString(contacts[0]?.user_id);
    if (!from) continue;
    const parsed = parseWhatsAppMessage(message, {
      metaAccountId,
      threadId: from,
      altThreadIds: [fromUser, asString(own?.user_id), asString(own?.wa_id)],
      isEcho: false,
      participantName:
        profileNames.get(from) ??
        profileNames.get(fromUser ?? "") ??
        asString(asRecord(contacts[0]?.profile)?.name) ??
        null,
      participantHandle: usernames.get(from) ?? usernames.get(fromUser ?? "") ?? null,
    });
    if (parsed) events.push(parsed);
  }

  for (const entry of asArray(value.statuses)) {
    const status = asRecord(entry);
    if (!status) continue;

    const id = asString(status.id);
    const mapped = WHATSAPP_STATUS[asString(status.status) ?? ""];
    if (!id || !mapped) continue;

    const firstError = asRecord(asArray(status.errors)[0]);

    events.push({
      kind: "status",
      externalMessageId: id,
      status: mapped,
      at: secondsToDate(status.timestamp),
      failedReason:
        asString(firstError?.title) ?? asString(firstError?.message) ?? null,
      failedCode: typeof firstError?.code === "number" ? firstError.code : null,
    });
  }

  return events;
};

// ── Messenger e Instagram ──────────────────────────────────────────────────

/**
 * Messenger e Instagram comparten formato: la diferencia es solo el `object`.
 *
 * En un eco, `sender` es la Página y `recipient` es la persona, así que la
 * clave del hilo se toma del lado contrario. Leerla siempre de `sender` crearía
 * un hilo falso con la propia Página en cuanto Dayana respondiera desde el móvil.
 */
const normalizeMessagingEntry = (
  entry: Record<string, unknown>,
  channel: ConversationChannel
): NormalizedEvent[] => {
  const events: NormalizedEvent[] = [];
  const pageId = asString(entry.id) ?? "unknown";

  for (const raw of asArray(entry.messaging)) {
    const item = asRecord(raw);
    const message = asRecord(item?.message);
    if (!item || !message) continue;

    const mid = asString(message.mid);
    if (!mid) continue;

    const isEcho = message.is_echo === true;
    const senderId = asString(asRecord(item.sender)?.id);
    const recipientId = asString(asRecord(item.recipient)?.id);
    const threadId = isEcho ? recipientId : senderId;
    if (!threadId) continue;

    const attachments: NormalizedAttachment[] = [];
    for (const rawAttachment of asArray(message.attachments)) {
      const attachment = asRecord(rawAttachment);
      if (!attachment) continue;
      attachments.push({
        kind: toAttachmentKind(asString(attachment.type)),
        url: asString(asRecord(attachment.payload)?.url) ?? undefined,
      });
    }

    events.push({
      kind: "message",
      channel,
      metaAccountId: pageId,
      threadId,
      externalMessageId: mid,
      isEcho,
      body: asString(message.text),
      attachments,
      replyToExternalId: asString(asRecord(message.reply_to)?.mid),
      sentAt: millisToDate(item.timestamp),
      participantName: null,
    });
  }

  return events;
};

// ── Entrada pública ────────────────────────────────────────────────────────

export const META_OBJECTS = [
  "whatsapp_business_account",
  "page",
  "instagram",
] as const;

export type MetaObject = (typeof META_OBJECTS)[number];

export const isMetaObject = (value: unknown): value is MetaObject =>
  typeof value === "string" &&
  (META_OBJECTS as readonly string[]).includes(value);

/**
 * Convierte un payload crudo de Meta en eventos normalizados.
 *
 * Nunca lanza: un webhook con una forma inesperada devuelve una lista vacía. Un
 * 500 aquí solo consigue que Meta reintente el mismo payload roto en bucle.
 */
export const normalizeMetaPayload = (payload: unknown): NormalizedEvent[] => {
  const body = asRecord(payload);
  const object = asString(body?.object);
  if (!body || !isMetaObject(object)) return [];

  const events: NormalizedEvent[] = [];

  for (const rawEntry of asArray(body.entry)) {
    const entry = asRecord(rawEntry);
    if (!entry) continue;

    if (object === "whatsapp_business_account") {
      for (const rawChange of asArray(entry.changes)) {
        const change = asRecord(rawChange);
        const value = asRecord(change?.value);
        if (!value) continue;
        switch (asString(change?.field)) {
          case "messages":
            events.push(...normalizeWhatsAppValue(value));
            break;
          case "smb_message_echoes":
            events.push(...normalizeWhatsAppEchoes(value));
            break;
          case "history":
            events.push(...normalizeWhatsAppHistory(value));
            break;
          case "smb_app_state_sync":
            events.push(...normalizeWhatsAppStateSync(value));
            break;
          case "message_template_status_update":
          case "template_category_update": {
            const name = asString(value.message_template_name);
            if (!name) break;
            const reason = asString(value.reason);
            events.push({
              kind: "template",
              name,
              language: asString(value.message_template_language),
              status: asString(value.event)?.toUpperCase() ?? null,
              reason: reason && reason !== "NONE" ? reason : null,
              newCategory: asString(value.new_category)?.toUpperCase() ?? null,
            });
            break;
          }
        }
      }
      continue;
    }

    events.push(
      ...normalizeMessagingEntry(
        entry,
        object === "instagram" ? "INSTAGRAM" : "MESSENGER"
      )
    );
  }

  return events;
};

/**
 * Historial y libreta de la app (coexistencia): llegan de golpe, una sola vez
 * y sin nadie esperando. No pasan por la cola; se procesan en serie en
 * `processHistoryEvents`.
 */
export const isBulkSyncEvent = (event: NormalizedEvent): boolean =>
  (event.kind === "message" && event.isHistory === true) ||
  event.kind === "contact";
