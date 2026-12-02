import { Prisma, type WhatsAppAiMode } from "@prisma/client";

import { prisma } from "@/lib/db";
import { isWhatsAppAutoReplyEnabled } from "../whatsapp-autoreply";
import { getWhatsAppAiConfig } from "../whatsapp-ai-config";
import { quoteFollowUpFor } from "./quote-follow-up-view";
import { nextFollowUp, quoteHowText, quoteStateText } from "./quote-follow-up-rules";
import { getWhatsAppProviderSummary } from "@/lib/meta/whatsapp-provider";
import { isPushConfigured } from "@/lib/notifications/channels/push";
import { windowStateOf } from "../whatsapp-outbound-plan";
import { isManualPause, replyStateOf, type ReplyState } from "../whatsapp-attention-rules";
import { phoneUrlFor, resolveApprovalDelivery, type Proposal } from "./approvals";
import { attentionWhere, seguimientoWhere } from "./attention";
import { isClassifyEnabled } from "../chat-category";
import { listReceipts, type ReceiptView } from "./payment-info";
import { decideRoute } from "./route";
import { salesMetrics } from "./metrics";
import { freeCallService } from "./free-call";
import { findCallToMark, findDecidedCall } from "./call-outcome";
import { callWhenLabel } from "./call-outcome-rules";
import { getOperationalTimezone } from "../operational-timezone";
import { SEGMENTS, type Segment } from "./segment";
import { bookNameMap, chatNames } from "./display-name";
import { COMMUNITY_REPLY, communityLink } from "./community";
import {
  attentionSurvivesSilence,
  chatCategoryWhere,
  isStaleAiLabel,
  silencesNow,
  type CategoryLabelState,
  type ChatCategoryFilter,
} from "../whatsapp-category-filter";

/**
 * Lo que lee la sección de WhatsApp del CRM: chats con su estado de IA en
 * vivo, el detalle de un chat, y el tablero de estado.
 *
 * Vive aparte de la bandeja general (`/admin/inbox`) porque aquí todo gira
 * alrededor de la IA: quién atiende cada chat, qué está haciendo el asistente
 * ahora mismo y qué le toca a Dayana.
 */

export type RunView = {
  id: string;
  status: string;
  reason: string | null;
  category: string | null;
  severity: string | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  latencyMs: number | null;
  /**
   * Lo que dijo WhatsApp del mensaje que salió en esta vuelta (enviado,
   * entregado, leído o fallido). La línea de estado y la burbuja del mensaje
   * salen de aquí las dos, para que nunca digan cosas distintas.
   */
  delivery?: { status: string; error: string | null } | null;
};

type DeliveryMessage = {
  id: string;
  direction: string;
  status: string | null;
  failedReason?: string | null;
  isAutoReply: boolean;
  sentAt: Date;
};

/**
 * El mensaje que salió en una vuelta de la IA: el aprobado (su id queda en la
 * propuesta) o el que la IA mandó sola mientras corría.
 */
export const deliveryOf = (
  run: { status: string; startedAt: Date | null; finishedAt: Date | null; proposal?: unknown },
  messages: DeliveryMessage[]
): RunView["delivery"] => {
  const pick = (m: DeliveryMessage | undefined) =>
    m ? { status: m.status ?? "SENT", error: m.status === "FAILED" ? (m.failedReason ?? null) : null } : null;
  if (run.status === "APPROVED") {
    const id = (run.proposal as { sentMessageId?: string } | null)?.sentMessageId;
    return id ? pick(messages.find((m) => m.id === id)) : null;
  }
  if (run.status === "REPLIED" && run.startedAt) {
    const from = run.startedAt.getTime();
    const to = (run.finishedAt ?? run.startedAt).getTime() + 15_000;
    const sent = messages.filter(
      (m) => m.direction === "OUTBOUND" && m.isAutoReply && m.sentAt.getTime() >= from && m.sentAt.getTime() <= to
    );
    return pick(sent.find((m) => m.status === "FAILED") ?? sent[sent.length - 1]);
  }
  return null;
};

/**
 * «Te toca» (lo que necesita a Dayana), «Seguimiento» (interesadas que no
 * agendaron ni pagaron) y «Todos», que se puede filtrar por modo: `mine`
 * (modo Yo o ⭐) e `ai` (los lleva la IA).
 */
export type ChatQueue = "attention" | "seguimiento" | "mine" | "ai" | "all";

/** Por qué le toca a Dayana y desde cuándo. */
export type AttentionView = {
  /** unanswered | payment | booking | clinical | unknown | complaint | reschedule | other | error */
  reason: string;
  /** El mensaje que lo abrió. */
  since: string;
  urgent: boolean;
  /** Lo que explicó la IA al pasárselo. */
  detail: string | null;
};

/**
 * La insignia y la barra de «Te toca». Un chat que su categoría calla no la
 * lleva por «sin responder» (no está en la cola ni en los números); una
 * escalada, sí (`attentionSurvivesSilence`).
 */
const attentionView = (
  c: CategoryLabelState & {
    attentionAt: Date | null;
    attentionReason: string | null;
    aiPausedReason: string | null;
    escalationSeverity: string | null;
    escalationReason: string | null;
  },
  classifyEnabled: boolean
): AttentionView | null =>
  c.attentionAt && (attentionSurvivesSilence(c.attentionReason) || !silencesNow(c, classifyEnabled))
    ? {
        reason: c.attentionReason ?? "other",
        since: c.attentionAt.toISOString(),
        urgent: c.aiPausedReason === "escalation" && c.escalationSeverity === "urgent",
        detail: c.aiPausedReason === "escalation" ? c.escalationReason : null,
      }
    : null;

export type ChatListItem = {
  id: string;
  phone: string;
  name: string;
  contactId: string | null;
  lastMessageAt: string;
  lastMessage: string | null;
  lastDirection: "INBOUND" | "OUTBOUND" | null;
  lastIsAutoReply: boolean;
  /** Lo que dijo WhatsApp del último mensaje (el mismo estado que en el chat). */
  lastStatus: string | null;
  lastFailedReason: string | null;
  unreadCount: number;
  aiMode: WhatsAppAiMode;
  paused: boolean;
  pausedReason: string | null;
  escalation: { category: string | null; severity: string | null; reason: string | null } | null;
  priority: boolean;
  hasDraft: boolean;
  /** El borrador, recortado (como «Borrador: …» en WhatsApp). */
  draftPreview: string | null;
  /** Hay algo esperando la autorización de Dayana (borrador, cita, pago). */
  awaitingApproval: string | null;
  lastRun: RunView | null;
  /** «Te toca»: por qué y desde cuándo (nulo si no le toca). */
  attention: AttentionView | null;
  /** Quién contestó lo último (sin responder, tú, tú desde el celular, IA, automático). */
  replyState: ReplyState | null;
  /** Clasificación del chat (cliente, interesada…); nula sin clasificar. */
  category: string | null;
  /** rule | ai | manual. */
  categorySource: string | null;
  /** La etiqueta es dudosa: «revisar». */
  categoryReview: boolean;
};

export { chatCategoryWhere, isChatCategoryFilter, type ChatCategoryFilter } from "../whatsapp-category-filter";

const runView = (r: {
  id: string;
  status: string;
  reason: string | null;
  category: string | null;
  severity: string | null;
  queuedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  latencyMs: number | null;
}): RunView => ({
  id: r.id,
  status: r.status,
  reason: r.reason,
  category: r.category,
  severity: r.severity,
  queuedAt: r.queuedAt.toISOString(),
  startedAt: r.startedAt?.toISOString() ?? null,
  finishedAt: r.finishedAt?.toISOString() ?? null,
  latencyMs: r.latencyMs,
});

const RUN_SELECT = {
  id: true,
  status: true,
  reason: true,
  category: true,
  severity: true,
  queuedAt: true,
  startedAt: true,
  finishedAt: true,
  latencyMs: true,
} as const;

const PREVIEW_KIND: Record<string, string> = {
  image: "📷 Foto",
  sticker: "Sticker",
  audio: "🎤 Audio",
  video: "🎥 Video",
  document: "📄 Documento",
};

const queueWhere = async (queue: ChatQueue): Promise<Prisma.ConversationWhereInput> => {
  switch (queue) {
    case "attention":
      return attentionWhere();
    case "seguimiento":
      return seguimientoWhere();
    case "mine":
      return { OR: [{ aiMode: "MANUAL" }, { aiModeOverride: "MANUAL" }, { priorityAt: { not: null } }] };
    case "ai":
      return { aiMode: { in: ["AUTO", "COPILOT"] }, aiPausedAt: null, priorityAt: null };
    default:
      return {};
  }
};

/** Nombres de la libreta de Dayana (los vigentes) para estos números. */
const bookNames = async (phones: string[]): Promise<Map<string, string>> =>
  phones.length
    ? bookNameMap(
        await prisma.whatsAppKnownContact.findMany({
          where: { phone: { in: [...new Set(phones)] }, removedAt: null },
          select: { phone: true, name: true },
        })
      )
    : new Map();

export const listChats = async (input: {
  queue: ChatQueue;
  q?: string;
  take?: number;
  /** Solo en «Todos»: una categoría, sin clasificar o por revisar. */
  category?: ChatCategoryFilter | null;
}): Promise<ChatListItem[]> => {
  const q = input.q?.trim();
  // Buscar también por el nombre con el que Dayana guardó el número.
  const bookPhones = q
    ? (
        await prisma.whatsAppKnownContact.findMany({
          where: { name: { contains: q, mode: "insensitive" }, removedAt: null },
          select: { phone: true },
          take: 50,
        })
      ).map((k) => k.phone)
    : [];
  const rows = await prisma.conversation.findMany({
    where: {
      channel: "WHATSAPP",
      // Un número bloqueado no aparece ni buscándolo (`whatsapp-blocked-numbers.ts`).
      blockedAt: null,
      // Buscar busca en todos los chats, esté en la pestaña o el filtro que
      // esté (se abre en «Te toca»: buscar a alguien ahí casi nunca lo encontraría).
      AND: [
        q ? {} : await queueWhere(input.queue),
        q ? {} : chatCategoryWhere(input.category),
        q
          ? {
              OR: [
                { participantName: { contains: q, mode: "insensitive" } },
                { participantHandle: { contains: q.replace(/^@/, ""), mode: "insensitive" } },
                ...(bookPhones.length ? [{ externalThreadId: { in: bookPhones } }] : []),
                { externalThreadId: { contains: q.replace(/\D/g, "") || q } },
                { contact: { firstName: { contains: q, mode: "insensitive" } } },
                { contact: { lastName: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {},
      ],
    },
    orderBy:
      input.queue === "mine" && !q
        ? [{ priorityAt: { sort: "desc", nulls: "last" } }, { lastMessageAt: "desc" }]
        : input.queue === "seguimiento" && !q
          ? // Lo último que escribieron, arriba.
            [{ lastInboundAt: { sort: "desc", nulls: "last" } }, { lastMessageAt: "desc" }]
          : [{ lastMessageAt: "desc" }],
    take: input.take ?? 60,
    select: {
      id: true,
      externalThreadId: true,
      participantName: true,
      participantHandle: true,
      contactId: true,
      lastMessageAt: true,
      unreadCount: true,
      aiMode: true,
      aiModeOverride: true,
      aiAlwaysAt: true,
      dossier: { select: { segment: true } },
      aiPausedAt: true,
      aiPausedReason: true,
      escalationCategory: true,
      escalationSeverity: true,
      escalationReason: true,
      priorityAt: true,
      draftBody: true,
      attentionAt: true,
      attentionReason: true,
      lastInboundAt: true,
      category: true,
      categorySource: true,
      categoryConfidence: true,
      categoryReview: true,
      categorizedThroughAt: true,
      contact: { select: { firstName: true, lastName: true } },
      messages: {
        orderBy: { sentAt: "desc" },
        // Unos cuantos: para saber quién contestó se saltan los avisos grises
        // y lo que no se entregó.
        take: 6,
        select: {
          id: true,
          body: true,
          direction: true,
          isAutoReply: true,
          isEcho: true,
          source: true,
          kind: true,
          clientKey: true,
          attachments: true,
          status: true,
          failedReason: true,
          sentAt: true,
        },
      },
      aiRuns: { orderBy: { queuedAt: "desc" }, take: 1, select: { ...RUN_SELECT, proposal: true } },
    },
  });

  const [pending, classifyEnabled, aiConfig, book] = await Promise.all([
    prisma.whatsAppAiRun.findMany({
      where: { conversationId: { in: rows.map((r) => r.id) }, status: "AWAITING_APPROVAL" },
      select: { conversationId: true, proposal: true },
    }),
    isClassifyEnabled(),
    getWhatsAppAiConfig(),
    bookNames(rows.map((r) => r.externalThreadId)),
  ]);
  // El modo con el que de verdad trabaja cada chat (ya no se guarda en el chat).
  const modeOf = (c: (typeof rows)[number]) =>
    decideRoute({
      routerEnabled: aiConfig.router.enabled,
      generalMode: aiConfig.defaultMode,
      chatMode: c.aiMode,
      override: c.aiModeOverride,
      always: Boolean(c.aiAlwaysAt),
      segment:
        c.dossier?.segment && (SEGMENTS as readonly string[]).includes(c.dossier.segment)
          ? { segment: c.dossier.segment as Segment, confidence: 1, reason: "", review: false, source: "rules" }
          : null,
      modes: aiConfig.router.modes,
    }).mode;
  const pendingBy = new Map(
    pending.map((p) => [p.conversationId, (p.proposal as { kind?: string } | null)?.kind ?? "reply"])
  );

  const items = rows.map((c): ChatListItem => {
    const last = c.messages[0];
    const { name } = chatNames({
      book: book.get(c.externalThreadId),
      contact: [c.contact?.firstName, c.contact?.lastName].filter(Boolean).join(" "),
      profile: c.participantName,
      phone: c.externalThreadId,
      handle: c.participantHandle,
    });
    return {
      id: c.id,
      phone: c.externalThreadId,
      name,
      contactId: c.contactId,
      lastMessageAt: c.lastMessageAt.toISOString(),
      lastMessage: !last
        ? pendingBy.has(c.id)
          ? "Mensaje por aprobar"
          : "Aún no hay mensajes"
        : last.body ||
        (Array.isArray(last?.attachments) && last.attachments.length > 0
          ? PREVIEW_KIND[String((last.attachments[0] as { kind?: string }).kind)] ?? "📎 Archivo"
          : null),
      lastDirection: last?.direction ?? null,
      lastIsAutoReply: last?.isAutoReply ?? false,
      lastStatus: last?.status ?? null,
      lastFailedReason: last?.status === "FAILED" ? (last.failedReason ?? null) : null,
      unreadCount: c.unreadCount,
      aiMode: modeOf(c),
      paused: Boolean(c.aiPausedAt),
      pausedReason: c.aiPausedReason,
      escalation:
        c.aiPausedReason === "escalation"
          ? {
              category: c.escalationCategory,
              severity: c.escalationSeverity,
              reason: c.escalationReason,
            }
          : null,
      priority: Boolean(c.priorityAt),
      hasDraft: Boolean(c.draftBody),
      draftPreview: c.draftBody?.trim() ? c.draftBody.trim().replace(/\s+/g, " ").slice(0, 120) : null,
      awaitingApproval: pendingBy.get(c.id) ?? null,
      lastRun: c.aiRuns[0] ? { ...runView(c.aiRuns[0]), delivery: deliveryOf(c.aiRuns[0], c.messages) } : null,
      attention: attentionView(c, classifyEnabled),
      replyState: replyStateOf(c.messages),
      category: c.category,
      categorySource: c.categorySource,
      categoryReview: c.categoryReview && c.categorySource !== "manual",
    };
  });

  // En «Te toca», lo urgente arriba.
  if (input.queue === "attention" && !q) {
    items.sort(
      (a, b) =>
        Number(Boolean(b.attention?.urgent)) - Number(Boolean(a.attention?.urgent)) ||
        b.lastMessageAt.localeCompare(a.lastMessageAt)
    );
  }
  return items;
};

export type QueueCounts = { attention: number; seguimiento: number; mine: number; ai: number; unread: number };

/** Los números de las pestañas (y del menú, la portada y los pendientes del CRM). */
export const queueCounts = async (): Promise<QueueCounts> => {
  const base = { channel: "WHATSAPP" as const, blockedAt: null };
  const count = async (queue: ChatQueue) =>
    prisma.conversation.count({ where: { AND: [base, await queueWhere(queue)] } });
  const [attention, seguimiento, mine, ai, unread] = await Promise.all([
    count("attention"),
    count("seguimiento"),
    count("mine"),
    count("ai"),
    prisma.conversation.aggregate({
      where: { ...base, unreadCount: { gt: 0 } },
      _sum: { unreadCount: true },
    }),
  ]);
  return { attention, seguimiento, mine, ai, unread: unread._sum.unreadCount ?? 0 };
};

/** Cuántos chats le tocan a Dayana: el número del menú, la portada y los pendientes. */
export const attentionCount = async (): Promise<number> => prisma.conversation.count({ where: await attentionWhere() });

export type ChatMessageView = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  body: string | null;
  attachments: {
    kind: string;
    url: string | null;
    mimeType: string | null;
    caption: string | null;
    /** Id en WhatsApp: sin copia propia, el CRM lo pide por aquí (7 días). */
    mediaId?: string;
    unavailableReason?: string;
  }[];
  sentAt: string;
  status: string;
  isAutoReply: boolean;
  isEcho: boolean;
  staffName: string | null;
  /** Por qué WhatsApp no lo entregó (solo si falló). */
  failedReason: string | null;
  /** Quién lo originó («resend:<id>» = reenvío de un mensaje que falló). */
  source: string | null;
  /** message | system (aviso gris: reacción, encuesta, tipo no compatible…). */
  kind: string;
  /** Reacciones (❤️ 👍…) de la persona y de Dayana. */
  reactions: { actor: string; emoji: string }[];
  editedAt: string | null;
  /** El texto antes de editarlo. */
  originalBody: string | null;
  /** Lo eliminó para todos (el texto se conserva para el equipo). */
  revokedAt: string | null;
  /** `wamid` de este mensaje (para citarlo o reaccionar). */
  externalMessageId: string | null;
  /** `wamid` del mensaje que cita (respuesta a un mensaje concreto). */
  replyToExternalId: string | null;
  /** Botones con que salió (plantilla o mensaje con botones). */
  buttons: { text: string; kind: "reply" | "link" }[];
};

/** Cuántos mensajes trae un chat de entrada (y cada «Cargar anteriores»). */
export const CHAT_PAGE = 120;

const MESSAGE_SELECT = {
  id: true,
  direction: true,
  body: true,
  attachments: true,
  sentAt: true,
  status: true,
  isAutoReply: true,
  isEcho: true,
  failedReason: true,
  source: true,
  kind: true,
  editedAt: true,
  originalBody: true,
  revokedAt: true,
  externalMessageId: true,
  replyToExternalId: true,
  buttons: true,
  reactions: { select: { actor: true, emoji: true } },
  staffUser: { select: { displayName: true } },
} as const;

type MessageRow = Prisma.ConversationMessageGetPayload<{ select: typeof MESSAGE_SELECT }>;

const toMessageView = (m: MessageRow): ChatMessageView => ({
  id: m.id,
  direction: m.direction as ChatMessageView["direction"],
  body: m.body,
  attachments: Array.isArray(m.attachments) ? (m.attachments as ChatMessageView["attachments"]) : [],
  sentAt: m.sentAt.toISOString(),
  status: m.status,
  isAutoReply: m.isAutoReply,
  isEcho: m.isEcho,
  staffName: m.staffUser?.displayName ?? null,
  failedReason: m.status === "FAILED" ? (m.failedReason ?? null) : null,
  source: m.source ?? null,
  kind: m.kind,
  reactions: m.reactions,
  editedAt: m.editedAt?.toISOString() ?? null,
  originalBody: m.originalBody,
  revokedAt: m.revokedAt?.toISOString() ?? null,
  externalMessageId: m.externalMessageId,
  replyToExternalId: m.replyToExternalId,
  buttons: messageButtons(m.buttons),
});

/** Los botones guardados con el mensaje, solo los que tienen forma válida. */
const messageButtons = (raw: unknown): ChatMessageView["buttons"] =>
  Array.isArray(raw)
    ? raw.flatMap((b) => {
        const r = b as { text?: unknown; kind?: unknown };
        return typeof r?.text === "string" && r.text.trim()
          ? [{ text: r.text, kind: r.kind === "link" ? ("link" as const) : ("reply" as const) }]
          : [];
      })
    : [];

/** Mensajes anteriores a `before` («Cargar anteriores»), del más viejo al más nuevo. */
export const getOlderMessages = async (
  conversationId: string,
  before: Date,
  limit = CHAT_PAGE
): Promise<{ messages: ChatMessageView[]; hasMore: boolean }> => {
  const rows = await prisma.conversationMessage.findMany({
    where: { conversationId, sentAt: { lt: before } },
    orderBy: { sentAt: "desc" },
    take: limit + 1,
    select: MESSAGE_SELECT,
  });
  return { messages: rows.slice(0, limit).reverse().map(toMessageView), hasMore: rows.length > limit };
};

/**
 * Por qué una escalada sigue en pie: la pausó ella (`manual`), le toca
 * (`open`), se resolvió con un pago o una cita, ya contestó (`answered`; lo
 * delicado espera a «Listo»), o nada de eso (`waiting`).
 */
export type EscalationCause = "manual" | "open" | "payment" | "appointment" | "answered" | "waiting";

const escalationCause = (c: {
  escalationCategory: string | null;
  escalationReason: string | null;
  attentionAt: Date | null;
  aiPausedAt: Date | null;
  lastHumanReplyAt: Date | null;
  resolvedAt: Date | null;
  resolvedReason: string | null;
}): EscalationCause => {
  if (isManualPause({ category: c.escalationCategory, reason: c.escalationReason })) return "manual";
  if (c.attentionAt) return "open";
  const since = c.aiPausedAt?.getTime() ?? 0;
  if (
    (c.resolvedReason === "payment" || c.resolvedReason === "appointment") &&
    (c.resolvedAt?.getTime() ?? 0) >= since
  ) {
    return c.resolvedReason;
  }
  if ((c.lastHumanReplyAt?.getTime() ?? 0) >= since && c.lastHumanReplyAt) return "answered";
  return "waiting";
};

export const getChat = async (id: string) => {
  const c = await prisma.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      channel: true,
      externalThreadId: true,
      participantName: true,
      participantHandle: true,
      contactId: true,
      lastInboundAt: true,
      aiMode: true,
      aiModeOverride: true,
      aiAlwaysAt: true,
      aiPausedAt: true,
      aiPausedReason: true,
      escalationCategory: true,
      escalationSeverity: true,
      escalationReason: true,
      priorityAt: true,
      draftBody: true,
      draftSource: true,
      attentionAt: true,
      attentionReason: true,
      lastHumanReplyAt: true,
      resolvedAt: true,
      resolvedReason: true,
      category: true,
      categorySource: true,
      categoryConfidence: true,
      categoryReason: true,
      categoryReview: true,
      categorizedAt: true,
      categorizedThroughAt: true,
      dossier: {
        select: { segment: true, stage: true, segmentReason: true, segmentReview: true, segmentSource: true, clientEvidence: true, summary: true },
      },
      contact: { select: { firstName: true, lastName: true, email: true } },
      messages: {
        orderBy: { sentAt: "desc" },
        // Uno más de la página: si llega, hay mensajes anteriores por cargar.
        take: CHAT_PAGE + 1,
        select: MESSAGE_SELECT,
      },
      aiRuns: { orderBy: { queuedAt: "desc" }, take: 20, select: { ...RUN_SELECT, toolCalls: true, proposal: true } },
      aiBookings: {
        orderBy: { startsAt: "desc" },
        take: 10,
        select: { id: true, service: true, startsAt: true, meetUrl: true, eventUrl: true, status: true },
      },
    },
  });
  if (!c || c.channel !== "WHATSAPP") return null;

  const approvals = await prisma.whatsAppAiRun.findMany({
    where: { conversationId: id, status: "AWAITING_APPROVAL" },
    orderBy: { queuedAt: "desc" },
    select: { id: true, proposal: true, queuedAt: true },
  });
  const approvalViews = await Promise.all(
    approvals.map(async (a) => {
      const proposal = a.proposal as unknown as Proposal;
      return {
        runId: a.id,
        createdAt: a.queuedAt.toISOString(),
        proposal,
        delivery: await resolveApprovalDelivery({ lastInboundAt: c.lastInboundAt }, proposal),
        phoneUrl: phoneUrlFor(c.externalThreadId, proposal.message),
      };
    })
  );

  const now = new Date();
  const [memory, classifyEnabled, config, receipts, callToMark, callDecided, timezone] = await Promise.all([
    prisma.whatsAppMemory.findUnique({
      where: { phone: c.externalThreadId },
      select: { notes: true, updatedAt: true },
    }),
    isClassifyEnabled(),
    getWhatsAppAiConfig(),
    listReceipts(c.id).catch(() => [] as ReceiptView[]),
    findCallToMark(c.id, now).catch(() => null),
    findDecidedCall(c.id, now).catch(() => null),
    getOperationalTimezone(),
  ]);
  // En qué va su cierre después de que Dayana le mandó cómo pagar (solo «tuvo la llamada»).
  const quote =
    config.quoteFollowUp.enabled && c.dossier?.stage === "tuvo_llamada" ? await quoteFollowUpFor(c.id, config, now).catch(() => null) : null;
  const quoteNext = quote ? nextFollowUp(quote.situation, config.quoteFollowUp, quote.tz) : null;
  // El modo con el que de verdad trabaja (con el enrutador sale del segmento
  // y del tope general; ya no se guarda en el chat).
  const savedSegment = c.dossier?.segment;
  const route = decideRoute({
    routerEnabled: config.router.enabled,
    generalMode: config.defaultMode,
    chatMode: c.aiMode,
    override: c.aiModeOverride,
    always: Boolean(c.aiAlwaysAt),
    segment:
      savedSegment && (SEGMENTS as readonly string[]).includes(savedSegment)
        ? { segment: savedSegment as Segment, confidence: 1, reason: "", review: false, source: "rules" }
        : null,
    modes: config.router.modes,
  });

  const names = chatNames({
    book: (await bookNames([c.externalThreadId])).get(c.externalThreadId),
    contact: [c.contact?.firstName, c.contact?.lastName].filter(Boolean).join(" "),
    profile: c.participantName,
    phone: c.externalThreadId,
    handle: c.participantHandle,
  });

  return {
    id: c.id,
    phone: c.externalThreadId,
    /** «@usuario» de WhatsApp (quien escribe sin número visible). */
    handle: c.participantHandle ?? null,
    name: names.name,
    /** De dónde sale el nombre: la libreta de Dayana, el contacto, el perfil o el número. */
    nameSource: names.nameSource,
    /** Nombre de perfil de WhatsApp, si no es el que se muestra. */
    profileName: names.profileName,
    /** Nombre del contacto del CRM, si no es el que se muestra. */
    contactName: names.contactName,
    contactId: c.contactId,
    email: c.contact?.email ?? null,
    windowOpen: c.lastInboundAt
      ? Date.now() - c.lastInboundAt.getTime() < 24 * 3600_000
      : false,
    windowState: windowStateOf(c.lastInboundAt),
    aiMode: route.mode,
    /** Lo eligió Dayana para este chat (si no, lo decide el segmento). */
    aiModeOverride: c.aiModeOverride,
    /** «La IA responde siempre» aquí (aunque sea clienta, favorito o número personal). */
    aiAlways: Boolean(c.aiAlwaysAt),
    /** Mensaje rápido «Comunidad» (dueña, 30-nov): qué es + el enlace de Ajustes. Null sin enlace. */
    communityMessage: (() => {
      const link = communityLink(config);
      return link ? `${COMMUNITY_REPLY}\n\n${link}` : null;
    })(),
    paused: Boolean(c.aiPausedAt),
    pausedReason: c.aiPausedReason,
    escalation:
      c.aiPausedReason === "escalation"
        ? {
            category: c.escalationCategory,
            severity: c.escalationSeverity,
            reason: c.escalationReason,
            /** Por qué la IA sigue apartada (para decirlo en la cabecera). */
            cause: escalationCause(c),
          }
        : null,
    priority: Boolean(c.priorityAt),
    /** «Te toca»: sale al contestar (CRM o celular) o con «Listo». */
    attention: attentionView(c, classifyEnabled),
    /**
     * Clasificación: categoría, de dónde salió (regla, IA o a mano), por qué y
     * si hoy calla el chat (la IA no contesta y no cuenta en «Te toca»).
     */
    classification: {
      enabled: classifyEnabled,
      category: c.category,
      source: c.categorySource,
      confidence: c.categoryConfidence,
      reason: c.categoryReason,
      review: c.categoryReview && c.categorySource !== "manual",
      at: c.categorizedAt?.toISOString() ?? null,
      /** La persona escribió después de que la IA la mirara: no calla hasta volver a mirarla. */
      stale: isStaleAiLabel(c),
      silencing: silencesNow(c, classifyEnabled),
    },
    /**
     * Segmento (nueva, ya conversó, clienta…), estado (en qué punto está con
     * Dayana) y por qué. `review`: la IA la trata como clienta por duda; Dayana
     * confirma o descarta.
     */
    segment: c.dossier?.segment
      ? {
          segment: c.dossier.segment,
          stage: c.dossier.stage,
          reason: c.dossier.segmentReason,
          review: c.dossier.segmentReview,
          source: c.dossier.segmentSource,
          evidence: ((c.dossier.clientEvidence ?? []) as { who: string; quote: string; at: string }[]).slice(-3),
        }
      : null,
    /**
     * El seguimiento del cierre (`quote-follow-up-rules.ts`): en qué va después
     * de que Dayana le mandó cómo pagar, lo que dijo y cuándo le escribe la
     * asistente (`next`: «domingo, 1 de noviembre», en la zona de Dayana).
     */
    quoteFollowUp: quote
      ? {
          state: quoteStateText(quote.situation, quote.tz),
          said: quote.situation.said,
          /** Cómo le cotizó: «Datos del banco: Western Union · paquete de 3 sesiones · 175 USD». */
          how: quoteHowText(quote.situation.how),
          quoteAt: quote.situation.quoteAt.toISOString(),
          sent: quote.situation.sent,
          max: config.quoteFollowUp.max,
          next: quoteNext
            ? new Intl.DateTimeFormat("es-CO", { timeZone: timezone, weekday: "long", day: "numeric", month: "long" }).format(quoteNext.at)
            : null,
        }
      : null,
    /** Último mensaje de la persona: «Listo» solo cubre hasta aquí. */
    lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
    draft: c.draftBody ? { body: c.draftBody, source: c.draftSource } : null,
    messages: [...c.messages.slice(0, CHAT_PAGE)].reverse().map(toMessageView),
    /** Hay mensajes más antiguos que los que se ven (botón «Cargar anteriores»). */
    hasMore: c.messages.length > CHAT_PAGE,
    runs: c.aiRuns.map((r) => ({ ...runView(r), toolCalls: r.toolCalls, delivery: deliveryOf(r, c.messages) })),
    bookings: c.aiBookings.map((b) => ({
      id: b.id,
      service: b.service,
      startsAt: b.startsAt.toISOString(),
      meetUrl: b.meetUrl,
      eventUrl: b.eventUrl,
      status: b.status,
    })),
    memory: memory ? { notes: memory.notes, updatedAt: memory.updatedAt.toISOString() } : null,
    approvals: approvalViews,
    /** Comprobantes de pago que Dayana aún no confirma, o confirmados con el pago sin registrar en el CRM. */
    receipts: receipts.filter((r) => r.status === "pending" || r.needsPayment),
    /**
     * La llamada gratis que ya pasó y no se sabe cómo terminó (WhatsApp no avisa
     * de las llamadas del celular): la barra «¿Cómo terminó…?» con «Hablaron» /
     * «No contestó». `when`: «de hoy, 7:15 p. m.» en la zona de Dayana.
     * `asked`: la asistente ya le preguntó «¿Pudiste hablar con Dayana?».
     */
    callFollowUp: callToMark
      ? {
          appointmentId: callToMark.appointmentId,
          startsAt: callToMark.startsAt.toISOString(),
          when: callWhenLabel(callToMark.startsAt, now, timezone),
          asked: callToMark.asked,
        }
      : null,
    /**
     * La llamada gratis que se marcó en las últimas 24 h («Hablaron» / «No
     * contestó»): una línea encima de la caja de escribir con «Cambiar», para
     * corregir un toque equivocado. `source`: manual | chat | asked | timeout.
     */
    callDecided:
      callDecided && !callToMark
        ? {
            appointmentId: callDecided.appointmentId,
            when: callWhenLabel(callDecided.startsAt, now, timezone),
            outcome: callDecided.outcome,
            source: callDecided.source,
            rescheduleSent: callDecided.rescheduleSent,
          }
        : null,
  };
};

export type ChatDetail = NonNullable<Awaited<ReturnType<typeof getChat>>>;

/** Para el stream: cambia cuando entra un mensaje o la IA avanza un paso. */
export const workspaceSnapshot = async (): Promise<{ unread: number; latestAt: number }> => {
  const [row] = await prisma.$queryRaw<{ unread: bigint | null; latest: Date | null }[]>(Prisma.sql`
    SELECT
      (SELECT COALESCE(SUM(unread_count), 0) FROM conversations WHERE channel = 'WHATSAPP') AS unread,
      GREATEST(
        (SELECT MAX(last_message_at) FROM conversations WHERE channel = 'WHATSAPP'),
        (SELECT MAX(GREATEST(queued_at, COALESCE(started_at, queued_at), COALESCE(finished_at, queued_at)))
           FROM whatsapp_ai_runs WHERE queued_at > now() - interval '1 day'),
        (SELECT MAX(updated_at) FROM conversations WHERE channel = 'WHATSAPP'),
        -- Un ✓✓, una reacción, una transcripción o un archivo recuperado
        -- cambian el mensaje, no el chat: también cuentan como novedad.
        (SELECT MAX(updated_at) FROM conversation_messages WHERE updated_at > now() - interval '1 day')
      ) AS latest`);
  return { unread: Number(row?.unread ?? 0), latestAt: row?.latest?.getTime() ?? 0 };
};

/** El tablero de «Estado»: qué hizo la IA hoy y si todo está conectado. */
export const getOverview = async () => {
  const startOfDay = new Date(Date.now() - 24 * 3600_000);
  const [enabled, config, provider, runs, byStatus, lastInbound, googleCalendar, pushDevices, avg] =
    await Promise.all([
      isWhatsAppAutoReplyEnabled(),
      getWhatsAppAiConfig(),
      getWhatsAppProviderSummary(),
      prisma.whatsAppAiRun.findMany({
        orderBy: { queuedAt: "desc" },
        take: 60,
        select: {
          ...RUN_SELECT,
          conversation: {
            select: { id: true, participantName: true, externalThreadId: true },
          },
        },
      }),
      prisma.whatsAppAiRun.groupBy({
        by: ["status"],
        where: { queuedAt: { gte: startOfDay } },
        _count: { _all: true },
      }),
      prisma.conversationMessage.findFirst({
        where: { direction: "INBOUND", conversation: { channel: "WHATSAPP" } },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
      prisma.googleAccount.count({ where: { isActive: true, services: { has: "CALENDAR" } } }),
      prisma.pushSubscription.count(),
      prisma.whatsAppAiRun.aggregate({
        where: { queuedAt: { gte: startOfDay }, status: { in: ["REPLIED", "DRAFTED"] } },
        _avg: { latencyMs: true },
      }),
    ]);

  const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const [bookingsToday, week, book] = await Promise.all([
    prisma.whatsAppBooking.count({ where: { createdAt: { gte: startOfDay } } }),
    salesMetrics(7, freeCallService(config).name).catch(() => null),
    bookNames(runs.map((r) => r.conversation.externalThreadId)),
  ]);

  return {
    enabled,
    kpis: {
      replied: count("REPLIED"),
      drafted: count("DRAFTED"),
      escalated: count("ESCALATED"),
      errors: count("ERROR"),
      skipped: count("SKIPPED"),
      bookings: bookingsToday,
      avgLatencyMs: avg._avg.latencyMs ? Math.round(avg._avg.latencyMs) : null,
    },
    /** Últimos 7 días del flujo de primera vez. */
    week,
    health: {
      provider: provider.provider,
      providerConnected:
        provider.provider === "dialog360" ? provider.hasApiKey : provider.metaEnvConfigured,
      webhookRegistered:
        provider.provider === "dialog360" ? provider.webhookRegistered : provider.metaEnvConfigured,
      lastInboundAt: lastInbound?.sentAt.toISOString() ?? null,
      modelKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      calendarAccounts: googleCalendar,
      bookingEnabled: config.booking.enabled,
      pushConfigured: isPushConfigured(),
      pushDevices,
    },
    runs: runs.map((r) => ({
      ...runView(r),
      conversationId: r.conversation.id,
      name: chatNames({
        book: book.get(r.conversation.externalThreadId),
        contact: null,
        profile: r.conversation.participantName,
        phone: r.conversation.externalThreadId,
      }).name,
    })),
  };
};

/**
 * ¿Se muestra la sección de WhatsApp? Con la bandeja general encendida, o con
 * WhatsApp conectado (360dialog con clave, o Meta con credenciales): la
 * sección no puede depender de un interruptor de entorno que nadie recuerda.
 */
export const isWhatsAppWorkspaceAvailable = async (): Promise<boolean> => {
  if (process.env.META_INBOX_ENABLED === "true") return true;
  const p = await getWhatsAppProviderSummary().catch(() => null);
  if (!p) return false;
  return p.provider === "dialog360" ? p.hasApiKey : p.metaEnvConfigured;
};

export type StickerView = {
  key: string;
  url: string;
  uses: number;
  lastUsedAt: string;
  /** Lo que Dayana escribió justo antes de mandarlo: dice para qué lo usa. */
  contexts: string[];
};

/**
 * Los stickers que usa Dayana: los que ha mandado (desde el celular o el CRM),
 * sin repetir y los más usados primero. El mismo sticker enviado varias veces
 * se reconoce por su huella (sha256).
 */
export const listDayanaStickers = async (limit = 60): Promise<StickerView[]> => {
  const rows = await prisma.$queryRaw<
    { attachments: unknown; sent_at: Date; before: string | null }[]
  >(Prisma.sql`
    SELECT m.attachments, m.sent_at,
      (SELECT p.body FROM conversation_messages p
        WHERE p.conversation_id = m.conversation_id
          AND p.direction = 'OUTBOUND' AND p.body IS NOT NULL AND p.body <> ''
          AND p.sent_at <= m.sent_at AND p.sent_at > m.sent_at - interval '3 minutes'
        ORDER BY p.sent_at DESC LIMIT 1) AS before
    FROM conversation_messages m
    WHERE m.direction = 'OUTBOUND'
      AND m.attachments @> '[{"kind":"sticker"}]'::jsonb
    ORDER BY m.sent_at DESC
    LIMIT 3000`);
  const byKey = new Map<string, StickerView>();
  for (const row of rows) {
    for (const a of (Array.isArray(row.attachments) ? row.attachments : []) as {
      kind?: string;
      url?: string | null;
      sha256?: string;
    }[]) {
      if (a.kind !== "sticker" || !a.url) continue;
      const key = a.sha256 ?? a.url;
      const current =
        byKey.get(key) ??
        { key, url: a.url, uses: 0, lastUsedAt: row.sent_at.toISOString(), contexts: [] };
      current.uses++;
      if (row.before && current.contexts.length < 3) current.contexts.push(row.before.slice(0, 120));
      byKey.set(key, current);
    }
  }
  return [...byKey.values()].sort((a, b) => b.uses - a.uses).slice(0, limit);
};
