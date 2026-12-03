import { Prisma, type ConversationChannel } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isPending } from "@/lib/crm/whatsapp-attention-rules";
import { noteHumanReply } from "@/lib/crm/whatsapp-agent/attention";
import { confirmReceiptFromChat } from "@/lib/crm/whatsapp-agent/receipts";
import { fireNotification } from "@/lib/notifications/platform/emit";
import { resolveWhatsAppCredentials } from "./whatsapp-provider";
import { resolvePageCredentials } from "./credentials";
import type { NormalizedEvent, NormalizedMessage } from "./inbound";
import { rehostAttachment, type StoredAttachment } from "./media";
import {
  explicitSexualText,
  sexualHint,
  textVerdictBlocks,
  type SexualSignal,
} from "@/lib/crm/whatsapp-agent/sexual-content-rules";
import { applyStatus } from "./status";
import { resolveWhatsAppThreadId } from "./whatsapp-thread";

/**
 * Persistencia de los eventos entrantes de Meta.
 *
 * Todo lo de aquí debe ser idempotente: Meta reintenta, la cola de entrada
 * (`lib/meta/inbox.ts`) reintenta, y el mismo mensaje puede llegar varias
 * veces. La barrera es el índice único de `ConversationMessage.externalMessageId`:
 * un mensaje cuenta como procesado solo cuando YA está guardado en su chat
 * (antes se marcaba «visto» primero y, si algo fallaba después, se perdía).
 */

const UNIQUE_VIOLATION = "P2002";

const isUniqueViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === UNIQUE_VIOLATION;

const credentialsFor = async (channel: ConversationChannel) =>
  channel === "WHATSAPP"
    ? resolveWhatsAppCredentials()
    : resolvePageCredentials();

/**
 * Reserva el id del mensaje. Devuelve false si ya se había procesado.
 *
 * Se dedupea por id de **mensaje** y no por entrega porque Meta reenvía el
 * mismo mensaje dentro de envoltorios distintos; la entrega no es estable.
 */
export const claimMetaEvent = async (
  object: string,
  eventId: string,
  payload: Prisma.InputJsonValue | undefined
): Promise<boolean> => {
  try {
    await prisma.metaWebhookEvent.create({
      data: { object, eventId, payload },
    });
    return true;
  } catch (e) {
    if (isUniqueViolation(e)) return false;
    throw e;
  }
};

/**
 * Resuelve el contacto del CRM para un hilo.
 *
 * WhatsApp entrega el teléfono, así que se empareja solo. Messenger e Instagram
 * entregan un PSID/IGSID opaco: solo hay contacto si alguien vinculó ese hilo
 * antes a mano, y quedarse en null es un estado normal, no un fallo.
 */
const resolveContactId = async (
  channel: ConversationChannel,
  threadId: string,
  altThreadIds: string[] = []
): Promise<string | null> => {
  const identity = await prisma.contactChannelIdentity.findUnique({
    where: { channel_externalId: { channel, externalId: threadId } },
    select: { contactId: true },
  });
  if (identity) return identity.contactId;

  if (channel !== "WHATSAPP") return null;

  // WhatsApp entrega el número sin `+`; los contactos se guardan en E.164.
  // México llega como 521… y Argentina como 549…, pero el contacto puede
  // estar guardado como +52… / +54…: se prueban las dos formas.
  // Un id de usuario no trae teléfono; si el mensaje trajo el número como
  // alterno, el contacto se encuentra por él.
  const phones = [threadId, ...altThreadIds].flatMap((id) => contactPhoneCandidates(id));
  if (phones.length === 0) return null;
  const contact = await prisma.contact.findFirst({
    where: { phoneE164: { in: phones } },
    select: { id: true },
  });
  return contact?.id ?? null;
};

export { contactPhoneCandidates } from "@/lib/whatsapp-contact";
import { contactPhoneCandidates } from "@/lib/whatsapp-contact";

/** El cuerpo de un mensaje con la transcripción de su nota de voz (si la hay). */
export const withTranscript = (body: string | null | undefined, transcript: string | null | undefined): string | null | undefined => {
  if (!transcript?.trim()) return body;
  return body?.trim() ? `${body}\n🎤 ${transcript}` : `🎤 ${transcript}`;
};

const storeAttachments = async (
  message: NormalizedMessage,
  options: { screen?: boolean } = {}
): Promise<StoredAttachment[]> => {
  if (message.attachments.length === 0) return [];

  const credentials = await credentialsFor(message.channel);
  if (!credentials) {
    return message.attachments.map((attachment) => ({
      kind: attachment.kind,
      url: null,
      mimeType: attachment.mimeType ?? null,
      caption: attachment.caption ?? null,
      unavailableReason: "credentials_missing",
    }));
  }

  return Promise.all(
    message.attachments.map((attachment) =>
      rehostAttachment(attachment, credentials, options)
    )
  );
};

/**
 * Aplica una reacción / edición / eliminación sobre el mensaje original.
 * Devuelve null si el original no está guardado.
 */
const applyMessageAction = async (message: NormalizedMessage): Promise<IngestResult | null> => {
  const action = message.action!;
  const target = await prisma.conversationMessage.findUnique({
    where: { externalMessageId: action.targetId },
    select: { id: true, conversationId: true, body: true, originalBody: true },
  });
  if (!target) return null;
  const actor = message.isEcho ? "business" : "contact";
  if (action.type === "reaction") {
    if (action.emoji) {
      await prisma.messageReaction.upsert({
        where: { messageId_actor: { messageId: target.id, actor } },
        create: { messageId: target.id, actor, emoji: action.emoji },
        update: { emoji: action.emoji },
      });
    } else {
      await prisma.messageReaction.deleteMany({ where: { messageId: target.id, actor } });
    }
    // Para que la pantalla se entere del cambio.
    await prisma.conversationMessage.update({ where: { id: target.id }, data: { updatedAt: new Date() } });
  } else if (action.type === "edit") {
    await prisma.conversationMessage.update({
      where: { id: target.id },
      data: {
        editedAt: message.sentAt,
        originalBody: target.originalBody ?? target.body,
        ...(action.body ? { body: action.body } : {}),
      },
    });
  } else {
    await prisma.conversationMessage.update({ where: { id: target.id }, data: { revokedAt: message.sentAt } });
  }
  return { outcome: "stored", conversationId: target.conversationId, isInbound: false };
};

export type IngestResult =
  | {
      outcome: "stored";
      conversationId: string;
      isInbound: boolean;
      /** Contenido sexual detectado al guardar (foto/sticker/video revisado o texto inequívoco). */
      sexual?: SexualSignal;
    }
  | { outcome: "contact_synced" }
  | { outcome: "duplicate" }
  | { outcome: "ignored"; reason: string };

/** Interruptor (sitio): `whatsapp.safety.sexualContent` = "off" lo apaga. Encendido por defecto (owner, 8-nov). */
const sexualGuardOn = async (): Promise<boolean> => {
  const { getSiteSetting } = await import("@/lib/crm/site-settings");
  const v = await getSiteSetting("whatsapp.safety.sexualContent").catch(() => null);
  return (v ?? "").trim().toLowerCase() !== "off";
};

/**
 * Un texto que solo «suena» sexual (`sexualHint`): lo decide el modelo con los
 * mensajes anteriores de contexto, y solo bloquea con confianza alta
 * (`textVerdictBlocks`). Terapia, salud o abuso contado nunca.
 */
const doubtfulTextSignal = async (event: NormalizedMessage, conversationId: string): Promise<SexualSignal | undefined> => {
  if (event.isEcho || event.isHistory || event.system || !sexualHint(event.body)) return undefined;
  if (!(await sexualGuardOn())) return undefined;
  const previous = await prisma.conversationMessage.findMany({
    where: { conversationId, externalMessageId: { not: event.externalMessageId }, body: { not: null } },
    orderBy: { sentAt: "desc" },
    take: 4,
    select: { body: true, direction: true },
  });
  const { classifySexualText } = await import("@/lib/crm/whatsapp-agent/content-screen");
  const verdict = await classifySexualText(
    event.body!,
    previous.reverse().map((m) => `${m.direction === "INBOUND" ? "Persona" : "Nosotras"}: ${m.body}`)
  );
  return textVerdictBlocks(verdict) ? { source: "text", reason: `model:${verdict!.kind}` } : undefined;
};

/** Guarda un mensaje entrante (o un eco saliente) y actualiza su hilo. */
export const ingestMessage = async (
  input: NormalizedMessage
): Promise<IngestResult> => {
  // Si la persona ya tiene chat con otra forma de su número (o con su id de
  // usuario), el mensaje va a ese chat.
  const message =
    input.channel === "WHATSAPP"
      ? { ...input, threadId: await resolveWhatsAppThreadId(input.threadId, input.altThreadIds) }
      : input;
  const already = await prisma.conversationMessage.findUnique({
    where: { externalMessageId: message.externalMessageId },
    select: { id: true },
  });
  if (already) return { outcome: "duplicate" };

  // Un número bloqueado (por Dayana en su WhatsApp, por contenido sexual o
  // desde el CRM) no vuelve a entrar: ni mensajes, ni ecos, ni historial.
  if (message.channel === "WHATSAPP") {
    // Con su número y con su id de usuario (BSUID): no vuelve por el otro.
    const { isBlockedAny } = await import("@/lib/crm/whatsapp-blocked-numbers");
    if (await isBlockedAny([message.threadId, ...(message.altThreadIds ?? [])])) {
      return { outcome: "ignored", reason: "blocked_number" };
    }
  }

  // Una reacción, edición o eliminación se aplica al mensaje original.
  if (message.action) {
    const applied = await applyMessageAction(message);
    if (applied) return applied;
    // El original aún no está: queda como aviso gris (no se pierde).
  }

  // Lo que manda una persona (no Dayana, no el historial) se revisa antes de
  // guardarse: el contenido sexual nunca llega a Blob ni al CRM.
  const screen =
    message.channel === "WHATSAPP" && !message.isEcho && !message.isHistory && !message.system && (await sexualGuardOn());
  const attachments = await storeAttachments(message, { screen });
  const quarantined = attachments.find((a) => a.quarantined)?.quarantined;
  // También lo que dice una nota de voz.
  const transcript = attachments.find((a) => a.transcript)?.transcript;
  const explicitText = screen ? explicitSexualText([message.body, transcript].filter(Boolean).join("\n")) : null;
  const sexual: SexualSignal | undefined = quarantined
    ? { source: "vision", reason: quarantined }
    : explicitText
      ? { source: "text", reason: explicitText }
      : undefined;
  const contactId = await resolveContactId(message.channel, message.threadId, message.altThreadIds);

  const where = {
    channel_externalThreadId: {
      channel: message.channel,
      externalThreadId: message.threadId,
    },
  };

  // El historial es pasado: crea el hilo si no existe, pero no lo abre, no
  // suma no leídos y solo adelanta las fechas si de verdad son más nuevas.
  // Seis meses de chats no pueden aparecer de golpe como pendientes.
  // Un chat de WhatsApp nuevo nace en el modo general (IA, copiloto o manual).
  const aiMode =
    message.channel === "WHATSAPP"
      ? await import("@/lib/crm/whatsapp-ai-config")
          .then((m) => m.getWhatsAppAiConfig())
          .then((c) => c.defaultMode)
          .catch(() => undefined)
      : undefined;

  const stored = await prisma.$transaction(async (tx) => {
  const conversation = message.isHistory
    ? await tx.conversation.upsert({
        where,
        create: {
          channel: message.channel,
          externalThreadId: message.threadId,
          metaAccountId: message.metaAccountId,
          contactId,
          lastMessageAt: message.sentAt,
          lastInboundAt: message.isEcho ? null : message.sentAt,
          unreadCount: 0,
          status: "CLOSED",
          // El pasado nunca queda pendiente.
          resolvedAt: new Date(),
          resolvedReason: "import",
          ...(aiMode ? { aiMode } : {}),
        },
        update: contactId ? { contactId } : {},
        select: { id: true },
      })
    : await tx.conversation.upsert({
        where,
        create: {
          channel: message.channel,
          externalThreadId: message.threadId,
          metaAccountId: message.metaAccountId,
          contactId,
          participantName: message.participantName,
          ...(message.participantHandle ? { participantHandle: message.participantHandle } : {}),
          lastMessageAt: message.sentAt,
          lastInboundAt: message.isEcho || message.system ? null : message.sentAt,
          unreadCount: message.isEcho || message.system ? 0 : 1,
          status: "OPEN",
          ...(aiMode ? { aiMode } : {}),
        },
        update: {
          // Las fechas solo avanzan (abajo): dos mensajes casi a la vez pueden
          // guardarse en desorden y el más viejo dejaba la ventana de 24 h atrás.
          // Un eco no reabre la ventana de 24 h: la ventana la abre el cliente.
          // Un aviso de sistema (reacción, encuesta…) no suma no leídos ni
          // abre la ventana.
          ...(message.system
            ? {}
            : message.isEcho
            ? // Los no leídos los pone a 0 el paso siguiente (solo si el eco
              // no es más viejo que lo último que escribió la persona).
              { status: "PENDING" as const }
            : {
                unreadCount: { increment: 1 },
                status: "OPEN" as const,
                // Un mensaje nuevo reabre el pendiente, aunque Meta lo
                // feche un instante antes de que se resolviera.
                resolvedAt: null,
                resolvedReason: null,
                resolvedById: null,
              }),
          // Nunca sobreescribir un contacto ya vinculado a mano con un null.
          ...(contactId ? { contactId } : {}),
          ...(message.participantName
            ? { participantName: message.participantName }
            : {}),
          ...(message.participantHandle ? { participantHandle: message.participantHandle } : {}),
        },
        select: { id: true },
      });

    if (!message.isHistory) {
      await tx.conversation.updateMany({
        where: { id: conversation.id, lastMessageAt: { lt: message.sentAt } },
        data: { lastMessageAt: message.sentAt },
      });
      if (!message.isEcho && !message.system) {
        await tx.conversation.updateMany({
          where: { id: conversation.id, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: message.sentAt } }] },
          data: { lastInboundAt: message.sentAt },
        });
      }
    }

    // Dayana contestó desde el celular: lo que la persona escribió hasta ese
    // momento ya lo leyó allí. Los avisos pueden llegar en desorden: un eco más
    // viejo que el último mensaje de la persona no borra un no leído que ella
    // todavía no vio.
    if (!message.isHistory && message.isEcho && !message.system) {
      await tx.conversation.updateMany({
        where: {
          id: conversation.id,
          OR: [{ lastInboundAt: null }, { lastInboundAt: { lte: message.sentAt } }],
        },
        data: { unreadCount: 0 },
      });
    }

    await tx.conversationMessage.create({
      data: {
        conversationId: conversation.id,
        direction: message.isEcho ? "OUTBOUND" : "INBOUND",
        status: message.isEcho ? "SENT" : "RECEIVED",
        externalMessageId: message.externalMessageId,
        replyToExternalId: message.replyToExternalId,
        // La nota de voz en texto. Si ya trae texto (p. ej. «Llegó desde un
        // anuncio»), va debajo: antes el texto del audio se perdía.
        body: quarantined
          ? "🚫 Archivo no guardado: contenido sexual."
          : withTranscript(message.body, attachments.find((a) => a.transcript)?.transcript),
        attachments:
          attachments.length > 0
            ? (attachments as unknown as Prisma.InputJsonValue)
            : undefined,
        isEcho: message.isEcho,
        sentAt: message.sentAt,
        ...(message.system ? { kind: "system" } : {}),
      },
    });
    return conversation;
  }).catch((e: unknown) => {
    // Otro proceso lo guardó en el mismo instante: la transacción se deshace
    // entera (el contador de no leídos no se infla).
    if (isUniqueViolation(e)) return null;
    throw e;
  });
  if (!stored) return { outcome: "duplicate" };
  const conversation = stored;

  // Lo bloquearon mientras se guardaba (otro mensaje de la misma ráfaga): el
  // chat queda oculto y no sigue (el bloqueo en curso lo borra).
  if (message.channel === "WHATSAPP" && !sexual && !message.isHistory) {
    const { isBlockedAny, setNumberHidden } = await import("@/lib/crm/whatsapp-blocked-numbers");
    if (await isBlockedAny([message.threadId, ...(message.altThreadIds ?? [])])) {
      await setNumberHidden(message.threadId, new Date()).catch(() => undefined);
      return { outcome: "ignored", reason: "blocked_number" };
    }
  }

  if (message.isHistory) {
    await prisma.conversation.updateMany({
      where: { id: conversation.id, lastMessageAt: { lt: message.sentAt } },
      data: { lastMessageAt: message.sentAt },
    });
    if (!message.isEcho) {
      // Si el historial adelanta el último mensaje de la persona, el chat no
      // pasa a pendiente por eso: si no lo estaba, se da por atendido ahora.
      const before = await prisma.conversation.findUnique({
        where: { id: conversation.id },
        select: { lastInboundAt: true, resolvedAt: true, resolvedReason: true },
      });
      if (before && (!before.lastInboundAt || before.lastInboundAt < message.sentAt)) {
        const wasPending = isPending(before);
        await prisma.conversation.updateMany({
          where: {
            id: conversation.id,
            OR: [
              { lastInboundAt: null },
              { lastInboundAt: { lt: message.sentAt } },
            ],
          },
          data: {
            lastInboundAt: message.sentAt,
            ...(wasPending
              ? {}
              : { resolvedAt: new Date(), resolvedReason: before.resolvedReason ?? "import" }),
          },
        });
      }
    }
  }

  return {
    outcome: "stored",
    conversationId: conversation.id,
    isInbound: !message.isEcho,
    ...(sexual ? { sexual } : {}),
  };
};

/**
 * Aplica un acuse de entrega. El estado solo avanza (`lib/meta/status.ts`) y
 * queda en el historial. Si el mensaje aún no está guardado, se informa y la
 * cola de entrada lo reintenta.
 */
export const ingestStatus = async (
  event: Extract<NormalizedEvent, { kind: "status" }>
): Promise<IngestResult> => {
  const { messageId } = await applyStatus({
    wamid: event.externalMessageId,
    status: event.status,
    at: event.at,
    failedReason: event.failedReason,
    failedCode: event.failedCode ?? null,
  });
  if (!messageId) return { outcome: "ignored", reason: "unknown_message" };
  const message = await prisma.conversationMessage.findUnique({
    where: { id: messageId },
    select: { conversationId: true },
  });
  return { outcome: "stored", conversationId: message?.conversationId ?? "", isInbound: false };
};

const CHANNEL_LABEL: Record<ConversationChannel, string> = {
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  INSTAGRAM: "Instagram",
};

/** Avisa al staff de un mensaje nuevo, agrupado por hilo. */
export const notifyInboundMessage = (
  message: NormalizedMessage,
  conversationId: string
) => {
  // WhatsApp solo avisa lo importante (lo decide la IA: no sabe qué decir, un
  // pago, una cita por confirmar). Cada mensaje ya se ve como no leído en el chat.
  if (message.channel === "WHATSAPP") return;
  const who = message.participantName ?? message.threadId;
  fireNotification({
    eventType: "INBOX_MESSAGE_RECEIVED",
    title: `${CHANNEL_LABEL[message.channel]}: mensaje de ${who}`,
    body: message.body?.slice(0, 160) ?? "(adjunto)",
    href: `/admin/inbox/${conversationId}`,
    entityType: "Conversation",
    entityId: conversationId,
    staff: "ALL",
  });
};

/**
 * Procesa un evento ya normalizado, de principio a fin.
 *
 * Vive aquí y no dentro de la función de Inngest porque tiene dos llamantes: la
 * función de Inngest en el camino normal, y la propia ruta del webhook cuando
 * Inngest no está configurado. Un mensaje de un cliente no se puede perder solo
 * porque falte una variable de entorno.
 */
export type ProcessOptions = {
  /**
   * Si se pasa, la IA no corre aquí: se le avisa al llamante (la cola de
   * entrada) para que la lance al final, en paralelo, sin frenar los demás
   * mensajes que esperan.
   */
  deferAi?: (conversationId: string, triggerMessageId: string) => void;
};

export const processNormalizedEvent = async (
  object: string,
  event: NormalizedEvent,
  opts: ProcessOptions = {}
): Promise<IngestResult> => {
  if (event.kind === "status") {
    // Los acuses no se dedupean: son idempotentes por naturaleza (escriben un
    // estado final) y llegan varios por mensaje, con el mismo id de mensaje.
    return ingestStatus(event);
  }

  if (event.kind === "template") {
    // Meta aprobó / rechazó / pausó una plantilla o le cambió la categoría.
    const { count } = await prisma.messageTemplate.updateMany({
      where: { metaTemplateName: event.name, ...(event.language ? { metaTemplateLang: event.language } : {}) },
      data: {
        ...(event.status
          ? {
              metaApprovalStatus:
                event.status === "REJECTED" && event.reason
                  ? `REJECTED · ${event.reason}`.slice(0, 120)
                  : event.status,
            }
          : {}),
        ...(event.newCategory ? { metaCategory: event.newCategory } : {}),
      },
    });
    return count > 0 ? { outcome: "contact_synced" } : { outcome: "ignored", reason: "unknown_template" };
  }

  if (event.kind === "contact") {
    const { upsertKnownContact } = await import("@/lib/crm/whatsapp-learning");
    await upsertKnownContact(event);
    return { outcome: "contact_synced" };
  }

  const result = await ingestMessage(event);
  if (result.outcome !== "stored") return result;

  // El pasado no avisa, no saluda y no contesta. Se aprende de él en tanda,
  // al final de la sincronización (`processHistoryEvents`).
  if (event.isHistory) return result;

  // Un aviso de sistema (reacción, encuesta, mensaje editado…) no es una
  // respuesta: ni despierta a la IA, ni avisa, ni cuenta como que Dayana tomó
  // el chat si vino del celular.
  if (event.system) return result;

  // Dayana contestó desde la app del celular (coexistencia): el hilo es suyo
  // y lo que escribió es un ejemplo más de cómo responde.
  if (
    result.outcome === "stored" &&
    event.isEcho &&
    event.channel === "WHATSAPP"
  ) {
    // Contestó: sale de «Te toca» (si le tocaba desde antes de este mensaje;
    // un eco viejo que llega tarde no cierra lo que vino después).
    await noteHumanReply(result.conversationId, event.sentAt, "reply").catch((e: unknown) =>
      console.warn("[meta] no se pudo cerrar «Te toca»", e)
    );
    const { pauseAutoReply } = await import("@/lib/crm/whatsapp-autoreply");
    await pauseAutoReply(result.conversationId).catch(() => undefined);
    // Lo que la IA había propuesto ya no es la respuesta: Dayana contestó.
    const { supersedePending } = await import("@/lib/crm/whatsapp-agent/approvals");
    await supersedePending(result.conversationId, "Dayana respondió desde el celular.").catch(
      () => undefined
    );
    // «He recibido, muchas gracias» con un comprobante por confirmar: queda
    // confirmado (contacto y clienta) sin que tenga que hacerlo otra vez en el CRM.
    await confirmReceiptFromChat(result.conversationId, event.externalMessageId).catch((e: unknown) =>
      console.warn("[meta] no se pudo confirmar el comprobante desde el chat", e)
    );
    const { learnFromLatestReply } =
      await import("@/lib/crm/whatsapp-learning");
    await learnFromLatestReply(result.conversationId);
    const { learnIfCorrectingAutoReply } = await import(
      "@/lib/crm/whatsapp-agent/corrections"
    );
    await learnIfCorrectingAutoReply(result.conversationId).catch(
      () => undefined
    );
  }

  // Contenido sexual: aviso, bloqueo, chat borrado y aviso a Dayana. Ni
  // notificación del mensaje, ni IA (`sexual-content.ts`).
  if (result.isInbound && event.channel === "WHATSAPP") {
    const signal = result.sexual ?? (await doubtfulTextSignal(event, result.conversationId));
    if (signal) {
      const { enforceSexualContent } = await import("@/lib/crm/whatsapp-agent/sexual-content");
      const r = await enforceSexualContent({
        conversationId: result.conversationId,
        signal,
        altThreadIds: event.altThreadIds,
      }).catch((e: unknown) => {
        console.error("[contenido] no se pudo aplicar el bloqueo", e);
        return null;
      });
      console.warn(`[contenido] ${signal.source}:${signal.reason} → ${r?.status ?? "error"}`);
      // Aunque falle, la IA no le contesta a un mensaje sexual (la cola lo reintenta si lanzó antes de guardar).
      if (!r || r.status !== "spared") return result;
    }
  }

  if (result.outcome === "stored" && result.isInbound) {
    notifyInboundMessage(event, result.conversationId);
    // Respuesta automática de WhatsApp. Import perezoso: arrastra el modelo y
    // el catálogo del CRM, y la mayoría de los eventos de Meta (acuses, ecos,
    // Instagram) no lo necesitan. Nunca lanza hacia fuera.
    if (event.channel === "WHATSAPP") {
      // «Ya estoy en la sala», «no me deja entrar» a la hora de su sesión con
      // Meet: Dayana recibe el aviso ya (Google no avisa de quien pide entrar).
      if (event.body) {
        const { saysWaitingInRoom } = await import("@/lib/crm/whatsapp-agent/session-arrival-rules");
        if (saysWaitingInRoom(event.body)) {
          const { notifyWaitingFromChat } = await import("@/lib/crm/whatsapp-agent/session-arrival");
          await notifyWaitingFromChat({ conversationId: result.conversationId, text: event.body, sentAt: event.sentAt }).catch((e: unknown) =>
            console.warn("[meta] no se pudo avisar que la esperan en la sala", e)
          );
        }
      }
      // «Stop», «no me escribas más»: no vuelve a recibir envíos del CRM.
      const { isOptOutMessage } = await import("@/lib/crm/whatsapp-outbound-plan");
      if (isOptOutMessage(event.body)) {
        const conv = await prisma.conversation.findUnique({
          where: { id: result.conversationId },
          select: { contactId: true },
        });
        if (conv?.contactId) {
          await prisma.contact.update({ where: { id: conv.contactId }, data: { notifyWhatsapp: false } });
          const { fireAuditLog } = await import("@/lib/crm/audit");
          fireAuditLog({
            action: "WHATSAPP_OPT_OUT",
            entityType: "Contact",
            entityId: conv.contactId,
            changes: { message: event.body?.slice(0, 80) },
          });
        }
      }
      // Foto o PDF: ¿es un comprobante de pago? Se mira aparte de la IA, que en muchos chats no
      // corre (clienta, favorito, después de la llamada): la tarjeta «Confirmar pago» sale igual
      // (dueña, 3-dic; PayPal y Mercado Pago no: entran solos por la página).
      if (event.attachments.some((a) => a.kind === "image" || a.kind === "document")) {
        const { scanInboundReceipt } = await import("@/lib/crm/whatsapp-agent/receipt-scan");
        const r = await scanInboundReceipt({ conversationId: result.conversationId, externalMessageId: event.externalMessageId });
        if (r.status === "saved") console.log(`[comprobante] ${r.reason}: ${r.scan?.summary ?? ""}`);
      }
      // Saludo, IA y estados en vivo: todo pasa por el ejecutor, que espera a
      // que la persona termine de escribir y contesta la ráfaga entera una sola
      // vez. Nunca lanza hacia fuera.
      if (opts.deferAi) {
        opts.deferAi(result.conversationId, event.externalMessageId);
      } else {
        const { runWhatsAppAi } = await import("@/lib/crm/whatsapp-agent/run");
        await runWhatsAppAi({
          conversationId: result.conversationId,
          triggerMessageId: event.externalMessageId,
        });
      }
    }
  }

  return result;
};

/**
 * El historial de la app llega en trozos grandes (cientos de mensajes). Se
 * procesa aquí, en serie y sin la cola: mandar un evento por mensaje a Inngest
 * serían miles de eventos para algo que no tiene prisa ni a nadie esperando.
 * Al final se aprende de los hilos que cambiaron.
 */
export const processHistoryEvents = async (
  object: string,
  events: NormalizedEvent[]
): Promise<{ stored: number; conversations: number }> => {
  const touched = new Set<string>();
  let stored = 0;
  for (const event of events) {
    try {
      const result = await processNormalizedEvent(object, event);
      if (result.outcome === "stored") {
        stored++;
        touched.add(result.conversationId);
      }
    } catch (e) {
      console.error("[historial WhatsApp] no se pudo guardar un mensaje", e);
    }
  }

  await finishHistorySync(touched);
  return { stored, conversations: touched.size };
};

/**
 * Después de guardar historial: aprende de los chats que cambiaron y, si aún
 * no hay guía de estilo, la escribe. Lo usan la importación y la cola de entrada.
 */
export const finishHistorySync = async (touched: Set<string>): Promise<void> => {
  // Llegaron mensajes más viejos que lo que leyó la ficha: se vuelve a leer
  // el chat entero. Lo que ya decía (resumen, señales de pago, segmento, lo que
  // marcó Dayana) se conserva: la relectura lo recibe como «ficha anterior».
  if (touched.size > 0) {
    await prisma.whatsAppDossier
      .updateMany({
        where: { conversationId: { in: [...touched] } },
        data: { coveredThroughAt: null, coveredCount: 0 },
      })
      .catch((e: unknown) => console.warn("[historial WhatsApp] no se pudo reiniciar la ficha", e));
    // La clasificación (cliente, interesada, personal…) se vuelve a mirar con
    // el historial nuevo: lo importado es más viejo que el último mensaje y,
    // sin esto, el chat se daba por ya clasificado.
    const { markForReclassification } = await import("@/lib/crm/chat-category");
    for (const conversationId of touched) {
      await markForReclassification({ conversationId }).catch((e: unknown) =>
        console.warn("[historial WhatsApp] no se pudo marcar para clasificar", e)
      );
    }
  }
  const { learnFromConversation } = await import("@/lib/crm/whatsapp-learning");
  for (const conversationId of touched) {
    await learnFromConversation(conversationId).catch((e: unknown) =>
      console.warn("[historial WhatsApp] no se pudo aprender de un chat", e)
    );
  }

  // Con el historial ya aprendido, la guía de estilo se escribe sola si
  // todavía no hay una: así la IA habla como Dayana desde el primer mensaje.
  if (touched.size > 0) {
    try {
      const { getWhatsAppAiConfig, setWhatsAppAiConfig } = await import(
        "@/lib/crm/whatsapp-ai-config"
      );
      const config = await getWhatsAppAiConfig();
      if (!config.styleGuide.trim()) {
        const { draftStyleGuide } = await import("@/lib/crm/whatsapp-learning");
        const styleGuide = (await draftStyleGuide()).slice(0, 4000);
        if (styleGuide.trim()) await setWhatsAppAiConfig({ ...config, styleGuide });
      }
    } catch (e) {
      console.warn("[historial WhatsApp] sin guía de estilo todavía", e);
    }
  }
};
