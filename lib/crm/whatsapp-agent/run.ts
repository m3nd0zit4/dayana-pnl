import { mentionsPrice } from "./price-guard";
import { polishReply } from "./wording";
import { effectiveAiMode } from "./mode";
import { Prisma } from "@prisma/client";

import { loadImages, pickImages } from "./vision";
import { prisma } from "@/lib/db";
import { sendMetaMessage } from "@/lib/meta/send";
import { fireNotification } from "@/lib/notifications/platform/emit";
import { getOperationalTimezone } from "../operational-timezone";
import {
  getWhatsAppAiConfig,
  isWithinOwnerHours,
  type WhatsAppAiConfig,
} from "../whatsapp-ai-config";
import {
  isWhatsAppAutoReplyEnabled,
  liftPause,
  pauseAutoReply,
  resumeAutoReply,
} from "../whatsapp-autoreply";
import {
  burstState,
  isManualPause,
  lastInboundSeen,
  opensAttention,
  repliedSince,
  type AttentionReason,
} from "../whatsapp-attention-rules";
import { clientContext, guestFreeEvent, think, type TranscriptLine } from "./brain";
import { getChatInstructions } from "./chat-instructions";
import { getMemory, refreshMemory } from "./memory";
import { approvedMessageIds, proposeForApproval, supersedePending, type Proposal } from "./approvals";
import { closeAttention, openAttention, openAttentionIfNeedsReply, recentOffer } from "./attention";
import { categoryGate, type CategoryGate } from "./category-gate";
import { conversationSituation, situationText } from "./situation";
import { isIgnoredNumber } from "../whatsapp-ignored-numbers";
import { communityLink } from "./community";
import {
  campaignAnswer,
  campaignHandoffReply,
  campaignReplyTo,
  CAMPAIGN_HANDOFF_STAGES,
  CAMPAIGN_OPT_OUT_REPLY,
} from "./campaign-reply";
import { optOutOfCampaigns } from "./campaign-store";
import { asksForEventLink } from "./event-links";
import { eventLinkContext } from "./event-links-store";
import { quickIntentFor } from "./quick-intents";
import { HUMAN_ACTIVE_MIN, humanActive } from "./send-policy";
import { isBlockedNumber } from "../whatsapp-blocked-numbers";
import { dossierText, getDossier, updateDossier, type Dossier } from "./dossier";
import { olderSnippets } from "./context";
import { decideRoute, maxPerDayFor, strictest, type RouteDecision } from "./route";
import { segmentOrSafe } from "./segment-store";
import { isStage, NO_FREE_CALL_STAGES } from "./stage";
import { workshopFlowActive } from "./workshop-interest";
import { enrolledInWorkshop, openWorkshopForAi } from "../workshop-interests";
import { spendLimits } from "./spend";
import { configWithSpendLevel } from "./spend-store";
import { handleWaitingRoom } from "./waiting-room";
import { handleCallFollowUpReply } from "./call-outcome";
import { pauseHolds, saysSelfHarm } from "./pause-rules";
import { CANCELLED_BOOKING } from "./free-call-rules";
import { sendsReceipt } from "./payment-intent";
import { isHoldingLine, waitBeforeReplyMs } from "./reply-timing";
import { notifyReceipt, saveReceipt, withPaymentBlocks } from "./payment-info";
import { alreadySaid } from "./repeat-guard";
import { promisesHandoff, pseudoEscalation, withoutToolText, writesAccountNumber } from "./reply-guards";
import { BREACH_HOLDING, BREACH_REASON, confirmsCall, promiseBreach } from "./promise-guard";
import { chatNameInfo } from "./chat-name";
import { latestFreeCallOffer, offeredFreeCallSlots } from "./free-call";
import { bookingTurn } from "./booking-turn";
import { bookedLabelsFor } from "./slot-choice";
import { sureFirstName } from "@/lib/sure-name";
import { inferPersonZone, trustedContactTimezone } from "./booking-time";
import { getDateKeyInTz, getTimeLabelInTz } from "@/lib/datetime/zoned-time";
import { whatsAppIdVariants } from "@/lib/whatsapp-contact";
import { personFirstName } from "@/lib/person-name";
import { cleanName } from "./display-name";
import { isSiteRail } from "./receipt-scan-rules";

/**
 * El ejecutor de la IA de WhatsApp: decide si toca contestar, espera a que la
 * persona termine de escribir, contesta la ráfaga entera una vez y deja
 * rastro de cada paso en `WhatsAppAiRun`.
 *
 * Ese rastro es lo que el panel muestra en vivo («Pensando… 4 s», «Respondió
 * hace 2 min, tardó 6 s», «Te toca: pago») y lo que explica un silencio: cada
 * vez que la IA decide no contestar queda escrito por qué.
 *
 * Nunca lanza hacia fuera: corre detrás del webhook.
 */

/** Cuánto se espera a que la persona termine de escribir. */
// 20 s (antes 8): auditoría del 13-nov, el 21 % de las respuestas salía con la persona aún escribiendo.
const DEBOUNCE_MS = Number(process.env.WHATSAPP_AI_DEBOUNCE_MS ?? 20000);
/**
 * Lo que lee el modelo del hilo: todo lo de las últimas 2 semanas (hasta
 * HISTORY mensajes) y, si el chat estuvo quieto, al menos los últimos
 * HISTORY_MIN, para no perder el hilo.
 */
const HISTORY = 400;
const HISTORY_MIN = 40;
const HISTORY_DAYS = 14;
/** Otra ejecución en curso en el mismo chat se espera hasta esto. */
const BUSY_WAIT_MS = 60_000;
/**
 * Sin pausa por respuesta de Dayana: si ella escribió en el chat hace menos de
 * esto, la IA espera un poco más antes de contestar, por si Dayana está en
 * plena conversación y contesta ella.
 */
const HUMAN_LIVE_MS = 10 * 60_000;
const HUMAN_LIVE_WAIT_MS = Number(process.env.WHATSAPP_AI_HUMAN_LIVE_WAIT_MS ?? 45_000);
/** Lo que la IA le dice a la persona al pasarle algo a Dayana, si no escribió su propio aviso. */
const DEFAULT_HOLDING = "Déjame consultarlo con Dayana y te confirmo por aquí.";
/** El aviso que sale enseguida cuando lo que escribió la IA espera la aprobación de Dayana. */
const APPROVAL_HOLDING: Record<string, string> = {
  booking: "Déjame confirmar la hora con Dayana y te escribo por aquí en un momento.",
  slots: "Déjame revisar los horarios con Dayana y te escribo por aquí en un momento.",
  payment_link: "Déjame pedirle el enlace a Dayana y te lo mando por aquí.",
};

export type RunStatus =
  | "QUEUED"
  | "THINKING"
  | "SENDING"
  | "REPLIED"
  | "DRAFTED"
  | "ESCALATED"
  | "SKIPPED"
  | "ERROR"
  | "AWAITING_APPROVAL"
  | "APPROVED"
  | "CANCELLED"
  | "SUPERSEDED";

/**
 * Mensajes que no son «Dayana tomó el chat»: envíos masivos del CRM y
 * respuestas de la IA que ella aprobó. La IA no se aparta por ellos.
 */
const isSystemSource = (source: string | null | undefined) =>
  Boolean(
    source &&
      (source.startsWith("bulk:") || source.startsWith("regalo:") || source.startsWith("campana:") || source.startsWith("llamada-web:") || source === "approval" || source === "autoevaluacion")
  );

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const setStatus = (
  id: string,
  status: RunStatus,
  data: Prisma.WhatsAppAiRunUpdateInput = {}
) => prisma.whatsAppAiRun.update({ where: { id }, data: { status, ...data } });

const finish = async (
  id: string,
  status: RunStatus,
  data: Prisma.WhatsAppAiRunUpdateInput = {}
) => {
  const run = await prisma.whatsAppAiRun.findUnique({
    where: { id },
    select: { queuedAt: true },
  });
  const finishedAt = new Date();
  await setStatus(id, status, {
    finishedAt,
    latencyMs: run ? finishedAt.getTime() - run.queuedAt.getTime() : null,
    ...data,
  });
};

const ownerIds = async (): Promise<string[]> =>
  (
    await prisma.staffUser.findMany({
      where: { role: "OWNER", isActive: true },
      select: { id: true },
    })
  ).map((s) => s.id);

const attachmentLabel = (attachments: unknown): string | null => {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;
  const KIND: Record<string, string> = {
    image: "imagen",
    audio: "audio",
    video: "video",
    document: "documento",
    sticker: "sticker",
  };
  return attachments
    .map((a) => KIND[(a as { kind?: string }).kind ?? ""] ?? "adjunto")
    .join(", ");
};

const CATEGORY_LABEL: Record<string, string> = {
  payment: "pago",
  unknown: "no sabe qué responder",
  complaint: "queja",
  clinical: "tema delicado",
  reschedule: "cambio de cita",
  other: "revisar",
  error: "falló la IA",
  booking: "quiere agendar",
};

/**
 * ¿Hay que saludar en vez de contestar con la IA? (IA apagada o chat manual).
 * Nunca a un chat callado por su categoría (aquí sin preguntar a la IA).
 */
const greetIfNeeded = async (conversationId: string, silenced: CategoryGate) => {
  if (await silenced({ allowAi: false })) return;
  const { maybeSendWelcome } = await import("../whatsapp-welcome");
  await maybeSendWelcome(conversationId).catch(() => false);
};

/**
 * ¿Dayana contestó (CRM, propuesta aprobada o celular) después de `since`, el
 * último mensaje de la persona que esta vuelta atiende? Entonces la IA no hace
 * nada: ni escala, ni pide la cita, ni manda la espera, ni avisa, ni deja borrador.
 */
const answeredSince = async (conversationId: string, since: Date | null | undefined): Promise<boolean> => {
  if (!since) return false;
  const c = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { lastHumanReplyAt: true },
  });
  return repliedSince(c?.lastHumanReplyAt, since);
};

/**
 * La IA no contesta aquí: si lo que escribió importa, le toca a Dayana. Un
 * chat callado por su categoría (personal, negocio/app, equipo) no le toca.
 * No pregunta a la IA: usa lo que ya decidió la puerta en esta vuelta, si llegó.
 */
const handOffIfNeeded = async (conversationId: string, skipReason: string, silenced: CategoryGate) => {
  if (!opensAttention(skipReason)) return;
  if (await silenced({ allowAi: false })) return;
  await openAttentionIfNeedsReply(conversationId).catch((e: unknown) =>
    console.warn("[whatsapp-agent] no se pudo abrir «Te toca»", e)
  );
};

/**
 * El último mensaje de la persona en el chat. Meta da la hora al segundo: con
 * dos mensajes en el mismo segundo, el id (cuid, crece con el tiempo) desempata
 * igual para todas las ejecuciones, así que exactamente una se queda con la ráfaga.
 */
const latestInbound = (conversationId: string) =>
  prisma.conversationMessage.findFirst({
    where: { conversationId, direction: "INBOUND" },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: { externalMessageId: true, sentAt: true },
  });

/** ¿Llegó un mensaje de la persona después del que despertó esta vuelta? */
const newerThan = (
  latest: { externalMessageId: string | null } | null,
  triggerMessageId: string
): boolean => Boolean(latest?.externalMessageId && latest.externalMessageId !== triggerMessageId);

const ATTENTION_REASONS = new Set<string>([
  "payment",
  "unknown",
  "complaint",
  "clinical",
  "reschedule",
  "booking",
  "other",
  "error",
]);
const attentionReasonOf = (category: string): AttentionReason =>
  (ATTENTION_REASONS.has(category) ? category : "other") as AttentionReason;

export const runWhatsAppAi = async (input: {
  conversationId: string;
  triggerMessageId: string;
}): Promise<void> => {
  let runId: string | null = null;
  try {
    const conversationId = input.conversationId;
    // La categoría se mira como mucho una vez por vuelta (reglas y, si hace falta, la IA).
    const silenced = categoryGate(conversationId);
    const enabled = await isWhatsAppAutoReplyEnabled();
    const head = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        channel: true,
        aiMode: true,
        aiModeOverride: true,
        priorityAt: true,
        aiAlwaysAt: true,
        _count: { select: { messages: true } },
      },
    });
    if (!head || head.channel !== "WHATSAPP") return;
    // «La IA responde siempre» (Dayana lo encendió en este chat difícil): gana
    // al segmento, al modo, al favorito, a la categoría y al número personal.
    // Solo la paran el interruptor general y una crisis.
    const always = Boolean(head.aiAlwaysAt);

    // Quién atiende este chat. El modo general (Ajustes) es el tope: ningún
    // chat es más suelto que él. Ya no se guarda el modo más estricto en el
    // chat (se quedaba pegado): se calcula en cada vuelta. Con el enrutador,
    // el modo sale del segmento de la persona (nueva, clienta…) o de lo que
    // Dayana eligió para este chat.
    const routeConfig = await getWhatsAppAiConfig();
    // Pedidos simples que se contestan siempre, antes de cualquier otra regla (dueña, 21-nov:
    // «si piden unirse a la comunidad, el link independientemente del historial»). Naty y
    // Leidy pidieron entrar y no recibieron nada (callada tras la llamada), a «Huevos…» le
    // llegó «¿Pudiste hablar con Dayana?» y a Gimena la sala de espera. Solo lo paran: la IA
    // apagada, Dayana que tomó el chat o lo pausó, y un número personal.
    if (enabled && head.aiModeOverride !== "MANUAL" && (await answerQuickIntent(conversationId, input.triggerMessageId, routeConfig))) return;
    // El segmento y el estado: para el enrutador, y también con el flujo de
    // venta (aunque el enrutador esté apagado) para no ofrecerle la llamada
    // gratis a una clienta o a quien ya la tuvo.
    const segmentResult =
      (routeConfig.router.enabled || routeConfig.salesFlow.enabled) && (!head.priorityAt || always) ? await segmentOrSafe(conversationId) : null;
    let route: RouteDecision = decideRoute({
      routerEnabled: routeConfig.router.enabled,
      generalMode: routeConfig.defaultMode,
      chatMode: head.aiMode,
      override: head.aiModeOverride,
      segment: routeConfig.router.enabled ? segmentResult : null,
      modes: routeConfig.router.modes,
      always,
    });
    // Una clienta la atiende Dayana, salvo pagos: si pide los datos de pago o
    // el enlace, o manda un comprobante, la asistente se encarga (y le avisa a
    // Dayana). Nunca si Dayana tomó ese chat ni con el modo general en «Tú».
    let clientMode = false;
    if (
      enabled &&
      route.skip === "customer" &&
      head.aiModeOverride !== "MANUAL" &&
      routeConfig.defaultMode !== "MANUAL" &&
      !head.priorityAt
    ) {
      const recent = await prisma.conversationMessage.findMany({
        where: { conversationId },
        orderBy: [{ sentAt: "desc" }, { id: "desc" }],
        take: 12,
        select: { direction: true, body: true, attachments: true, kind: true },
      });
      // Dueña, 13-nov: con una clienta la IA solo recibe el comprobante (ni datos ni enlaces).
      if (sendsReceipt(recent.reverse())) {
        clientMode = true;
        route = { ...route, mode: routeConfig.defaultMode, skip: null };
      }
    }

    // Sala de espera de la llamada gratis: un aviso corto y a tiempo («Dayana
    // está terminando una reunión»), aunque el chat esté en copiloto o en
    // pausa. A la hora de su llamada, la IA no se pone a conversar.
    // Si Dayana tomó el chat, lo atiende ella.
    if (enabled && (head.aiModeOverride !== "MANUAL" || always)) {
      const waiting = await handleWaitingRoom({ config: routeConfig, conversationId, triggerMessageId: input.triggerMessageId });
      if (waiting.quiet) {
        if (!waiting.sent) {
          await prisma.whatsAppAiRun.create({
            data: {
              conversationId,
              status: "SKIPPED",
              reason: "free_call_now",
              triggerMessageId: input.triggerMessageId,
              finishedAt: new Date(),
              latencyMs: 0,
            },
          });
        }
        return;
      }
      // Después de su llamada gratis: «no me llamaron» o la respuesta a
      // «¿pudiste hablar?» deciden si se hizo; si no, se le manda para reagendar.
      const followUp = await handleCallFollowUpReply({ config: routeConfig, conversationId, triggerMessageId: input.triggerMessageId });
      if (followUp.handled) return;
    }

    // Favoritos (la estrella): chats importantes para Dayana. La IA no los
    // lee, no los contesta y no los saluda.
    if (enabled && head.priorityAt && !always) {
      await prisma.whatsAppAiRun.create({
        data: {
          conversationId,
          status: "SKIPPED",
          reason: "favorite",
          triggerMessageId: input.triggerMessageId,
          finishedAt: new Date(),
          latencyMs: 0,
        },
      });
      await handOffIfNeeded(conversationId, "favorite", silenced);
      return;
    }

    if (!enabled || route.mode === "MANUAL") {
      // Sin IA, el saludo de bienvenida (si está encendido) sigue funcionando.
      // A una clienta o a un número personal no se le saluda como nueva.
      if (route.skip !== "customer" && route.skip !== "after_call" && route.skip !== "ignored_segment") await greetIfNeeded(conversationId, silenced);
      const reason = enabled ? (route.skip ?? "manual") : "disabled";
      await prisma.whatsAppAiRun.create({
        data: {
          conversationId,
          status: "SKIPPED",
          reason,
          triggerMessageId: input.triggerMessageId,
          finishedAt: new Date(),
          latencyMs: 0,
        },
      });
      await handOffIfNeeded(conversationId, reason, silenced);
      return;
    }

    const run = await prisma.whatsAppAiRun.create({
      data: {
        conversationId,
        status: "QUEUED",
        triggerMessageId: input.triggerMessageId,
      },
      select: { id: true },
    });
    runId = run.id;

    // La persona suele mandar dos o tres mensajes seguidos. Se espera a que
    // termine y se contesta todo junto, como haría una persona (más si lo último
    // es un saludo solo o una frase cortada).
    const trigger = await prisma.conversationMessage
      .findFirst({ where: { conversationId, externalMessageId: input.triggerMessageId }, select: { body: true, sentAt: true } })
      .catch(() => null);
    const wait = waitBeforeReplyMs(trigger?.body, DEBOUNCE_MS);
    // Un mensaje que ya esperó (pendientes, el reloj) no espera otra vez: el tiempo de la
    // función es corto y la persona ya dejó de escribir (revisión 13-nov).
    const waited = trigger?.sentAt ? Date.now() - trigger.sentAt.getTime() : 0;
    if (waited < wait) await sleep(wait - waited);
    const latest = await latestInbound(conversationId);
    if (newerThan(latest, input.triggerMessageId)) {
      // Llegó otro mensaje después: esa ejecución contesta los dos.
      await prisma.whatsAppAiRun.delete({ where: { id: run.id } });
      runId = null;
      return;
    }

    // Otra vuelta ya atiende este mismo mensaje (el webhook y «Contestar
    // pendientes», o dos pasadas del reloj): se queda la primera.
    const mine = await prisma.whatsAppAiRun.findUnique({ where: { id: run.id }, select: { queuedAt: true } });
    const earlier = mine
      ? await prisma.whatsAppAiRun.count({
          where: {
            conversationId,
            triggerMessageId: input.triggerMessageId,
            id: { not: run.id },
            status: { in: ["QUEUED", "THINKING", "SENDING", "REPLIED", "DRAFTED", "AWAITING_APPROVAL"] },
            OR: [{ queuedAt: { lt: mine.queuedAt } }, { queuedAt: mine.queuedAt, id: { lt: run.id } }],
          },
        })
      : 0;
    if (earlier > 0) {
      await prisma.whatsAppAiRun.delete({ where: { id: run.id } });
      runId = null;
      return;
    }

    // Otra ejecución en curso en este chat (un reintento del webhook, dos
    // avisos casi a la vez): se espera a que termine.
    const waitUntil = Date.now() + BUSY_WAIT_MS;
    while (Date.now() < waitUntil) {
      const busy = await prisma.whatsAppAiRun.count({
        where: {
          conversationId,
          id: { not: run.id },
          status: { in: ["THINKING", "SENDING"] },
          startedAt: { gte: new Date(Date.now() - 3 * 60_000) },
        },
      });
      if (busy === 0) break;
      await sleep(2000);
    }

    // Sin pausa por respuesta de Dayana: si ella está en plena conversación
    // (escribió hace poco), la IA le da un margen para contestar ella.
    if (!routeConfig.pauses.onHumanReply) {
      const live = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { lastHumanReplyAt: true } });
      if (live?.lastHumanReplyAt && Date.now() - live.lastHumanReplyAt.getTime() < HUMAN_LIVE_MS) {
        await sleep(HUMAN_LIVE_WAIT_MS);
        if (newerThan(await latestInbound(conversationId), input.triggerMessageId)) {
          await prisma.whatsAppAiRun.delete({ where: { id: run.id } });
          runId = null;
          return;
        }
      }
    }

    // Lo último que escribió la persona es lo que esta vuelta contesta. Si
    // Dayana contestó después mientras la IA esperaba (desde el CRM o el
    // celular), ya está atendido: la IA no hace nada.
    const since = latest?.sentAt ?? null;
    if (await answeredSince(conversationId, since)) {
      await finish(run.id, "SKIPPED", { reason: "replied_meanwhile" });
      return;
    }

    // Con el nivel de gasto (y «Ahorro» si ya pasó el tope del día).
    const config = await configWithSpendLevel(await getWhatsAppAiConfig());
    const verdict = await gate(conversationId, config, silenced, route);
    if (verdict.skip) {
      if (verdict.escalate) {
        await escalate(
          conversationId,
          run.id,
          config,
          { category: "unknown", severity: "normal", reason: verdict.reason },
          null,
          {},
          "ESCALATED",
          since,
          { silent: true }
        );
      } else {
        await finish(run.id, "SKIPPED", { reason: verdict.reason });
        await handOffIfNeeded(conversationId, verdict.reason, silenced);
      }
      return;
    }

    const { conversation, history, messageCount, situation } = verdict;

    // ¿Lo que escribió pide respuesta? Un «gracias» nunca; un «ok», un 👍 o un
    // sticker solo si le habíamos preguntado algo (una pregunta, un enlace, una
    // invitación, un recordatorio, horas o una cita ofrecidas hace poco): ahí
    // es un «sí».
    const burst = burstState(conversation.messages, {
      recentOffer: await recentOffer(conversationId),
      coveredUntil: conversation.lastHumanReplyAt,
    });
    // En copiloto, a lo que no pide respuesta no se le propone nada: ni se
    // llama al modelo. (En modo IA sí puede salir un «Con gusto».)
    if (route.mode === "COPILOT" && !burst.needsReply) {
      await finish(run.id, "SKIPPED", { reason: "trivial" });
      return;
    }
    // En modo IA, a un «gracias» / «ok» / «amén» / emoji que no contesta una
    // pregunta nuestra, tampoco (13-nov: 143 «Con gusto 🙏» de relleno en 30 días;
    // antes solo si lo último nuestro ya era un cierre o si le hablaba a Dayana).
    if (!burst.needsReply) {
      await finish(run.id, "SKIPPED", { reason: "trivial" });
      return;
    }

    // La puerta pudo tardar (la IA volvió a mirar la categoría) y esta vuelta
    // sigue en cola: la espera de arriba no la ve. Si mientras tanto escribió
    // otra vez, la vuelta de ese mensaje contesta todo y esta se retira: una
    // sola respuesta.
    if (newerThan(await latestInbound(conversationId), input.triggerMessageId)) {
      await prisma.whatsAppAiRun.delete({ where: { id: run.id } });
      runId = null;
      return;
    }

    // Después de su llamada (dueña, 13-nov, caso Merylin: Dayana le mandó los enlaces de
    // pago a mano, contestó «Ok si sra» y la IA le volvió a mandar el del paquete de 24):
    // «el modelo no envía enlaces de pago ni continúa hablando, solo en el seguimiento».
    // La IA calla (Dayana lo ve en «Te toca») salvo hablando del taller, y solo recibe un
    // comprobante, sin mandar enlaces ni datos. Antes de gastar la ficha o la IA. Los
    // seguimientos del cierre salen aparte (`quote-follow-up.ts`).
    let afterCallReceiptOnly = false;
    const stageEarly = segmentResult
      ? segmentResult.review && segmentResult.segment !== "client"
        ? "por_revisar"
        : (segmentResult.stage ?? null)
      : ((await prisma.whatsAppDossier.findUnique({ where: { conversationId }, select: { stage: true } }).catch(() => null))?.stage ?? null);
    if (config.afterCall.quiet && stageEarly === "tuvo_llamada" && !clientMode && !always) {
      const openWs = await openWorkshopForAi().catch(() => null);
      const ws =
        openWs && !(conversation.contactId && (await enrolledInWorkshop(conversation.contactId, openWs.id).catch(() => false))) ? openWs : null;
      if (!(ws && workshopFlowActive(history, ws))) {
        const lastMsgs = (
          await prisma.conversationMessage.findMany({
            where: { conversationId },
            orderBy: [{ sentAt: "desc" }, { id: "desc" }],
            take: 12,
            select: { direction: true, body: true, attachments: true, kind: true },
          })
        ).reverse();
        if (sendsReceipt(lastMsgs)) {
          afterCallReceiptOnly = true;
          clientMode = true;
        } else {
          // Algo grave (quiere hacerse daño): la persona no recibe respuesta de la IA, pero
          // Dayana sí un aviso claro (no solo «Te toca»).
          let tailStart = lastMsgs.length;
          while (tailStart > 0 && lastMsgs[tailStart - 1]!.direction === "INBOUND") tailStart--;
          const said = lastMsgs.slice(tailStart).map((m) => m.body ?? "");
          if (saysSelfHarm(said)) {
            await alertSilently(
              conversationId,
              {
                category: "clinical",
                severity: "normal",
                reason: `Después de su llamada escribió algo delicado («${said.join(" ").slice(0, 160)}»). La IA no le contestó: te toca a ti.`,
              },
              conversation.contact?.firstName ?? conversation.participantName ?? null,
              config,
              null
            ).catch((e: unknown) => console.warn("[whatsapp-agent] no se pudo avisar a Dayana", e));
          } else if (said.some((t) => /\?|^\s*¿|^\s*(cu[aá]nto|c[oó]mo|cu[aá]ndo|d[oó]nde|hasta qu[eé]|me (puedes|podr[ií]as))\b/i.test(t))) {
            // Preguntó algo después de su llamada y la IA no contesta (Paola, 15-nov: «¿hasta qué
            // hora tengo plazo?», 16 h sin respuesta): Dayana recibe el aviso, no solo «Te toca».
            await alertSilently(
              conversationId,
              {
                category: "other",
                severity: "normal",
                reason: `Después de su llamada preguntó: «${said.join(" ").slice(0, 160)}». La IA no contesta tras la llamada: te toca a ti.`,
              },
              conversation.contact?.firstName ?? conversation.participantName ?? null,
              config,
              null
            ).catch((e: unknown) => console.warn("[whatsapp-agent] no se pudo avisar a Dayana", e));
          }
          await finish(run.id, "SKIPPED", { reason: "after_call" });
          await handOffIfNeeded(conversationId, "after_call", silenced);
          return;
        }
      }
    }

    await setStatus(run.id, "THINKING", { startedAt: new Date() });

    const timezone = await getOperationalTimezone();
    const phone = conversation.externalThreadId;
    // El que sea nombre de persona (el contacto puede llevar la frase del
    // perfil); si ninguno lo es, el del perfil, para que la IA sepa que no lo use.
    const candidates = [conversation.contact?.firstName?.trim(), conversation.participantName?.trim()];
    const name = candidates.find((n) => n && personFirstName(n)) || candidates.find(Boolean) || null;

    // Lo que la persona mandó en fotos o stickers, para que la IA lo vea.
    const images = await loadImages(pickImages([...conversation.messages].reverse())).catch(() => []);

    // La ficha (armada con todo el chat). Un chat con más historia de la que
    // la IA lee y sin ficha todavía (p. ej. recién importado) la arma ahora,
    // con tope de tiempo; lo demás lo pone al día el reloj.
    let dossier: Dossier = null;
    if (config.dossier.enabled) {
      dossier = await getDossier(conversationId).catch(() => null);
      if (!dossier && messageCount > history.length) {
        await updateDossier(conversationId, { deadline: Date.now() + 25_000 }).catch((e: unknown) =>
          console.warn("[whatsapp-agent] no se pudo armar la ficha", e)
        );
        dossier = await getDossier(conversationId).catch(() => null);
      }
    }
    // Lo viejo del mismo chat que toca lo que acaba de escribir.
    let tail = history.length;
    while (tail > 0 && history[tail - 1].direction === "INBOUND") tail--;
    const lastBurst = history
      .slice(tail)
      .map((m) => m.body ?? "")
      .join(" ");
    const older =
      config.context.v2 && spendLimits(config).snippets > 0 && history[0]?.sentAt
        ? await olderSnippets({
            conversationId,
            before: history[0].sentAt,
            query: lastBurst,
            limit: spendLimits(config).snippets,
          }).catch(() => [])
        : [];
    // Lo que leyó la IA, para poder comprobarlo después en el rastro.
    const context = {
      v2: config.context.v2,
      situation: situation ? (situation.startsWith("PERSONA NUEVA") ? "new" : "returning") : null,
      messages: messageCount,
      transcript: history.length,
      oldestAt: history[0]?.sentAt?.toISOString() ?? null,
      imported: history.filter((h) => h.imported).length,
      snippets: older.length,
      dossier: dossier ? { version: dossier.version, covered: dossier.coveredCount } : null,
    };

    // La zona de la persona: la que dijo en el chat (ficha) o la del contacto.
    const personTz =
      dossier?.timezone ??
      (config.salesFlow.enabled
        ? (await prisma.whatsAppDossier.findUnique({ where: { conversationId }, select: { timezone: true } }).catch(() => null))?.timezone
        : null) ??
      trustedContactTimezone(conversation.contact) ??
      // Lo que se deduce del chat o del número (Manuel, +58, 14-nov): sin esto la frase
      // «las 7 de Colombia son las … de tu hora» no tenía con qué comprobarse.
      inferPersonZone(phone, history)?.timezone ??
      null;

    // En qué punto está con Dayana: lo recién calculado (con el enrutador) o lo que dice la ficha.
    // Con una duda sobre si ya pagó (dice que transfirió, la clasificación
    // cree que es clienta), nada de ofrecerle la llamada gratis.
    const stage =
      segmentResult && segmentResult.review && segmentResult.segment !== "client"
        ? "por_revisar"
        : (segmentResult?.stage ?? (isStage(dossier?.stage) ? dossier.stage : null));
    // El taller abierto: quien preguntó por él (24 h) separa la llamada con
    // Dayana para inscribirse aunque ya haya tenido la suya o ya haya sido
    // clienta (dueña, 24-oct: «para inscribirse toca con llamada a Dayana»).
    // Quien ya pagó el taller no es interesada; la llamada, solo mientras habla de él.
    const openWorkshop = await openWorkshopForAi().catch(() => null);
    const workshop =
      openWorkshop &&
      !(conversation.contactId && (await enrolledInWorkshop(conversation.contactId, openWorkshop.id).catch(() => false)))
        ? openWorkshop
        : null;
    const workshopCall =
      Boolean(workshop) &&
      !clientMode &&
      (stage === "tuvo_llamada" || stage === "clienta_pasada") &&
      workshopFlowActive(history, workshop!);
    // La llamada gratis: agenda sola solo con el enrutador, a una persona que
    // aún no es clienta, en modo IA. La zona horaria: la que dijo en el chat.
    const autoBook =
      config.freeCall.autoBook &&
      route.routerEnabled &&
      route.mode === "AUTO" &&
      // Con la llamada ya agendada, solo para moverla a otra hora que se le ofreció.
      (route.segment === "new_lead" || route.segment === "returning_lead" || route.segment === "free_call_booked");
    // Quien ya tuvo su llamada solo vuelve a tener horas si pregunta por el taller
    // (el resto lo atiende Dayana: modo silencio tras la llamada, 13-nov), y nunca se
    // agenda sola (dueña, 12-nov: «la gente termina agendando de 15 en 15 sesiones
    // gratuitas y no pagan»): queda como pedido que Dayana aprueba o rechaza en el CRM.
    const nameInfo = await chatNameInfo(conversationId);
    const freeCallOn =
      config.salesFlow.enabled && config.booking.enabled && (!(stage && NO_FREE_CALL_STAGES.has(stage)) || workshopCall);
    // Contesta la lista de horas con una opción clara («2», «hoy a las 12:45»):
    // la agenda el código, sin el modelo (`booking-turn.ts`). Si no, el modelo.
    // Antes de agendar sin el modelo, que el chat siga siendo de la IA: Dayana
    // pudo contestar, tomarlo o pausarlo durante la espera (revisión 21-oct).
    const chatNow =
      freeCallOn && autoBook && config.freeCall.controller
        ? await prisma.conversation.findUnique({
            where: { id: conversationId },
            select: { aiPausedAt: true, priorityAt: true, aiModeOverride: true },
          })
        : null;
    const stillOurs =
      Boolean(chatNow) &&
      !chatNow!.aiPausedAt &&
      !chatNow!.priorityAt &&
      chatNow!.aiModeOverride !== "MANUAL" &&
      !(await answeredSince(conversationId, since));
    const agendaInput = {
      config,
      conversationId,
      contactId: conversation.contactId,
      phone,
      firstName: sureFirstName(nameInfo),
      name: sureFirstName(nameInfo) ?? name,
      personTz,
      dayanaTz: timezone,
      messages: conversation.messages,
    };
    const agendaTurn = stillOurs
      ? await bookingTurn(agendaInput).catch((e: unknown) => {
          console.warn("[whatsapp-agent] agenda sin el modelo", e);
          return null;
        })
      : null;
    const latestOffer = freeCallOn ? ((await latestFreeCallOffer(conversationId).catch(() => null))?.options ?? null) : null;
    // Inscrita a un evento gratuito, sin llamada ni compra: si no pidió nada
    // personal, la IA le da la bienvenida al evento (`webinar-guest.ts`).
    const freeEvent =
      freeCallOn && !clientMode && (!stage || stage === "nueva" || stage === "conversando")
        ? await guestFreeEvent(conversation.contactId, phone).catch(() => null)
        : null;

    const thought =
      agendaTurn ??
      (await think({
        config,
        transcript: history,
        name,
        // Solo un nombre seguro (lo dijo, Dayana le dice así o lo escribió en un formulario).
        nameInfo,
        phone,
        conversationId,
        contactId: conversation.contactId,
        client: await clientContext(conversation.contactId, conversation.externalThreadId, { messages: messageCount }),
        memory: await getMemory(phone),
        chatInstructions: await getChatInstructions(conversationId).catch(() => null),
        timezone,
        mode: "live",
        images,
        situation,
        stage,
        dossier: dossierText(dossier),
        olderSnippets: older,
        latestOffer,
        freeCall: { autoBook, personTimezone: personTz },
        clientMode,
        freeEvent,
        workshop,
      }));
    // Eligió una hora de la lista y el modelo se la confirmó sin agendarla: el freno la
    // cambiaba por «Déjame confirmarlo con Dayana» (Laura, 26-oct; dueña: «para una
    // sesión gratis el modelo no tiene que confirmarlo con Dayana, así que reagenda o
    // agenda»). Si lo que escribió y lo que confirmó el modelo son la misma opción, la
    // agenda (o la mueve) el código, con la confirmación de la reserva de verdad.
    const rescued =
      !agendaTurn &&
      stillOurs &&
      thought.outcome.kind === "reply" &&
      !thought.booking &&
      !thought.bookingNotice &&
      !thought.bookingRequest &&
      confirmsCall(thought.outcome.message)
        ? await bookingTurn({ ...agendaInput, claim: thought.outcome.message }).catch((e: unknown) => {
            console.warn("[whatsapp-agent] agenda de la hora que confirmó el modelo", e);
            return null;
          })
        : null;
    const result = rescued
      ? { ...rescued, model: thought.model, usage: thought.usage, toolCalls: [...thought.toolCalls, ...rescued.toolCalls] }
      : thought;

    const meta = {
      model: result.model,
      inputTokens: result.usage.inputTokens ?? null,
      outputTokens: result.usage.outputTokens ?? null,
      cachedTokens: result.usage.cachedTokens ?? null,
      toolCalls: result.toolCalls as unknown as Prisma.InputJsonValue,
      context: context as unknown as Prisma.InputJsonValue,
    };

    // El último mensaje de la persona que la IA leyó. Si Dayana contestó
    // después, lo que la IA pensó ya no hace falta.
    const seen = lastInboundSeen(history, since ?? new Date());

    // Algo delicado: la persona recibe la respuesta (apoyo o el paso del pago) y
    // Dayana el aviso ya, salga o no la respuesta (`serious-reply.ts`).
    if (result.silentEscalation) {
      await alertSilently(conversationId, result.silentEscalation, name, config, seen).catch((e: unknown) =>
        console.error("[whatsapp-agent] aviso a Dayana", e)
      );
    }

    // Llegó un comprobante (o dijo que pagó): queda «por confirmar» y Dayana
    // recibe el aviso, conteste lo que conteste la IA. PayPal y Mercado Pago no (dueña, 3-dic:
    // entran solos por la página; `receipt-scan-rules.ts`).
    if (result.receipt && !isSiteRail(result.receipt.method, result.receipt.summary)) {
      const receiptMessage = conversation.messages.find(
        (m) =>
          m.direction === "INBOUND" &&
          Array.isArray(m.attachments) &&
          (m.attachments as { kind?: string }[]).some((a) => a.kind === "image" || a.kind === "document") &&
          Date.now() - m.sentAt.getTime() < 60 * 60_000
      );
      const { alreadyPaid, ...receipt } = result.receipt;
      await saveReceipt({
        conversationId,
        contactId: conversation.contactId,
        messageId: receiptMessage?.id ?? null,
        ...receipt,
      })
        .then(async () => {
          // Ya entró por el enlace: igual queda por confirmar. Solo Dayana confirma pagos
          // (dueña, 15-nov, Ana Villalvazo); la tarjeta del chat le muestra que ese pago entró por la página.
          await notifyReceipt({
            conversationId,
            name: name ?? conversation.participantName ?? `+${phone}`,
            summary: alreadyPaid
              ? [result.receipt?.summary, "Parece el pago que ya entró por el enlace: revísalo y confírmalo tú"].filter(Boolean).join(" · ")
              : (result.receipt?.summary ?? null),
            problem: result.receipt?.problem ?? null,
            since: since ?? new Date(),
            staff: config.notify === "OWNERS" ? await ownerIds() : "ALL",
          });
        })
        .catch((e: unknown) => console.error("[whatsapp-agent] no se pudo guardar el comprobante", e));
    }

    // Le está respondiendo a Dayana y no hace falta contestar (la IA lo decidió
    // con no_reply). Si además mandó un comprobante, eso sí se contesta.
    if (
      result.noReply &&
      result.outcome.kind === "reply" &&
      !result.outcome.message.trim() &&
      !result.receipt &&
      !result.booking &&
      !result.paymentBlocks.details.length &&
      !result.paymentBlocks.link
    ) {
      await finish(run.id, "SKIPPED", { ...meta, reason: `no_reply: ${result.noReply}`.slice(0, 300) });
      // Si lo que escribió pide respuesta, a Dayana le toca (se lo decía a ella).
      await openAttentionIfNeedsReply(conversationId).catch(() => undefined);
      return;
    }

    // Con una clienta, lo que no es de pagos es de Dayana: la IA calla sin
    // avisar nada a la persona (como cualquier mensaje de una clienta). Solo
    // sale lo que comparte datos o el enlace, o recibe un comprobante.
    // Después de su llamada solo se recibe el comprobante: ni datos ni enlaces (13-nov).
    if (clientMode || (config.afterCall.quiet && stage === "tuvo_llamada" && !always)) {
      result.paymentBlocks = { details: [], link: null };
      result.linkBlocks = [];
    }
    const paymentAnswer = clientMode
      ? Boolean(result.receipt)
      : Boolean(result.receipt) || result.paymentBlocks.details.length > 0 || Boolean(result.paymentBlocks.link);
    if (clientMode && (result.outcome.kind === "escalate" || !paymentAnswer)) {
      const reason = afterCallReceiptOnly ? "after_call" : "customer";
      await finish(run.id, "SKIPPED", { ...meta, reason });
      await handOffIfNeeded(conversationId, reason, silenced);
      return;
    }

    // Lo que respalda horas y citas (la agenda de verdad, sus citas): para no
    // dejar salir promesas sin respaldo, ni en el aviso de espera.
    const backing = await promiseBacking({
      conversationId,
      contactId: conversation.contactId,
      phone,
      toolCalls: result.toolCalls,
      booking: result.booking,
      personTz: personTz ?? timezone,
      // La zona que se deduce del chat («España»): sin ficha ni contacto con
      // zona, las horas en su hora no estaban respaldadas (Raquel, 19-oct:
      // «7:00 p. m.» de Madrid se tomó por inventada y no le llegó la cita).
      inferredTz: inferPersonZone(phone, history)?.timezone ?? null,
      timezone,
    });

    if (result.outcome.kind === "escalate") {
      await setStatus(run.id, "SENDING", meta);
      // Agendó (o movió) y después escaló: la cita existe, la persona la sabe
      // igual, y Dayana recibe el aviso sin otro mensaje de espera (auditoría
      // 21-oct: «agendada pero nunca se le dijo»).
      const told = Boolean(result.bookingNotice) && !(await answeredSince(conversationId, seen));
      if (told) await sendAuto(conversationId, result.bookingNotice!.text).catch((e) => console.error("[whatsapp-agent] confirmación de la llamada", e));
      const holdingBreach = result.holdingReply ? promiseBreach({ text: result.holdingReply, ...backing }) : null;
      const escalated = await escalate(conversationId, run.id, config, result.outcome, name, meta, "ESCALATED", seen, {
        holdingReply: holdingBreach ? BREACH_HOLDING[holdingBreach.breach] : result.holdingReply,
        silent: told,
      });
      // Un pago que la persona dice haber hecho: Dayana lo verifica y, con un
      // toque, manda la respuesta que la IA dejó preparada.
      if (
        escalated &&
        result.outcome.category === "payment" &&
        result.suggestedReply &&
        !(await answeredSince(conversationId, seen))
      ) {
        await proposeForApproval({
          runId: run.id,
          conversationId,
          name,
          proposal: {
            kind: "payment_received",
            message: result.suggestedReply,
            reason: result.outcome.reason,
          },
        });
      }
      return;
    }

    // Como lo diría Dayana: sin frases hechas, sin apodos cariñosos ni
    // corazones. Los datos de pago y el enlace van debajo, tal cual (el
    // detector de precios mira solo lo que escribió la IA: un número de cuenta
    // no es un precio).
    // Una herramienta escrita como texto («Save_country(city=…)», Ruben, 19-oct) no sale.
    const toolText = withoutToolText(result.outcome.message);
    const written = polishReply(toolText.text);
    const body = withPaymentBlocks(written, { ...result.paymentBlocks, links: result.linkBlocks });
    // Una escalada escrita como texto («Escalate(category=other,holdingReply=…)»,
    // Natalia, 21-oct: le llegó tal cual) se hace de verdad, y cualquier otra
    // herramienta escrita como texto que deja el mensaje vacío también: Dayana
    // recibe el aviso y la persona el mensaje corto, no el silencio.
    const pseudo = pseudoEscalation(result.outcome.message, !body.trim());
    if (pseudo) {
      const pseudoBreach = promiseBreach({ text: pseudo.holdingReply, ...backing });
      await setStatus(run.id, "SENDING", meta);
      await escalate(
        conversationId,
        run.id,
        config,
        { category: pseudo.category, severity: pseudo.severity, reason: pseudo.reason },
        name,
        meta,
        "ESCALATED",
        seen,
        { holdingReply: pseudoBreach ? BREACH_HOLDING[pseudoBreach.breach] : pseudo.holdingReply }
      );
      return;
    }
    if (!body.trim()) {
      await finish(run.id, "SKIPPED", { ...meta, reason: toolText.had ? "tool_text" : "empty" });
      await openAttentionIfNeedsReply(conversationId).catch(() => undefined);
      return;
    }
    // Un número de cuenta escrito a mano (puede ser inventado) nunca sale: Dayana lo ve.
    if (writesAccountNumber(written)) {
      await setStatus(run.id, "SENDING", meta);
      await escalate(
        conversationId,
        run.id,
        config,
        { category: "payment", severity: "normal", reason: "La IA escribió un número de cuenta a mano (sin los datos de Ajustes): no se envió. Compártele tú los datos." },
        name,
        meta,
        "ESCALATED",
        seen,
        { holdingReply: "Déjame confirmarlo con Dayana y te escribo por aquí." }
      );
      return;
    }
    // Mientras pensaba (unos segundos) Dayana contestó: no se envía, no se
    // propone y no se pide la cita. Ya está atendido.
    if (await answeredSince(conversationId, seen)) {
      await finish(run.id, "SKIPPED", { ...meta, reason: "replied_meanwhile" });
      return;
    }
    // Lo mismo que ya le dijimos hace poco no sale otra vez (Carmen, 21-oct: la IA
    // le repitió «¿Pudiste hablar con Dayana…?» como respuesta a «Hola buenos días»).
    if (
      !result.paymentBlocks.details.length &&
      !result.paymentBlocks.link &&
      !result.linkBlocks.length &&
      !result.receipt &&
      !result.booking &&
      !result.bookingRequest &&
      !result.pendingBooking &&
      !result.pendingSlots &&
      !result.pendingPayment &&
      // Una lista de horas o lo delicado (apoyo, el paso del pago) salen aunque
      // se parezcan a lo de antes: nunca deja de responder (dueño, 21-oct).
      !result.slotOffer &&
      !result.serious
    ) {
      const recentOut = await prisma.conversationMessage.findMany({
        where: {
          conversationId,
          direction: "OUTBOUND",
          isAutoReply: true,
          status: { not: "FAILED" },
          kind: "message",
          sentAt: { gte: new Date(Date.now() - 24 * 3600_000) },
        },
        orderBy: { sentAt: "desc" },
        take: 3,
        select: { body: true },
      });
      if (alreadySaid(written, recentOut.map((m) => m.body))) {
        await finish(run.id, "SKIPPED", { ...meta, reason: "repeat" });
        await openAttentionIfNeedsReply(conversationId).catch(() => undefined);
        return;
      }
    }
    // El mismo comprobante otra vez («es lo de octubre, disculpa la tardanza»):
    // el comprobante se completa, pero un segundo «Ya le aviso a Dayana para
    // que lo revise» no sale si es lo último que le mandamos (Perlita, 15-oct).
    if (result.receipt && !result.paymentBlocks.details.length && !result.paymentBlocks.link && !result.linkBlocks.length) {
      const lastSent = await prisma.conversationMessage.findFirst({
        where: {
          conversationId,
          direction: "OUTBOUND",
          status: { not: "FAILED" },
          kind: "message",
          sentAt: { gte: new Date(Date.now() - 24 * 3600_000) },
        },
        orderBy: { sentAt: "desc" },
        select: { body: true },
      });
      if (alreadySaid(written, [lastSent?.body])) {
        await finish(run.id, "SKIPPED", { ...meta, reason: "repeat" });
        return;
      }
    }
    // O tomó el chat (modo Yo, ⭐, pausa) sin contestar todavía: la respuesta
    // queda como borrador para ella, no como propuesta.
    const now = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { aiMode: true, aiModeOverride: true, aiPausedAt: true, priorityAt: true, aiAlwaysAt: true },
    });
    // «La IA responde siempre» sigue encendido: sale sola. (Tomar el chat lo apaga.)
    const stillAlways = route.always && Boolean(now?.aiAlwaysAt);
    const recentSince = new Date(Date.now() - DEBOUNCE_MS - 5 * 60_000);
    const [recentHuman, recentApproved] = await Promise.all([
      prisma.conversationMessage.findMany({
        where: {
          conversationId,
          direction: "OUTBOUND",
          isAutoReply: false,
          status: { not: "FAILED" },
          // Una reacción u otro aviso desde el celular no es «Dayana contestó».
          kind: "message",
          sentAt: { gte: recentSince },
        },
        select: { id: true, source: true },
      }),
      approvedMessageIds(conversationId, recentSince),
    ]);
    const humanSince = recentHuman.filter(
      (m) => !recentApproved.has(m.id) && !isSystemSource(m.source)
    ).length;
    // Se vuelve a leer el modo general: pudo cambiar mientras la IA pensaba.
    const generalMode = (await getWhatsAppAiConfig()).defaultMode;
    // Con el enrutador, lo que Dayana eligió AHORA para el chat (p. ej. lo tomó)
    // pesa sobre el modo de la vuelta; sin él, como siempre.
    const modeNow = stillAlways
      ? "AUTO"
      : route.routerEnabled
        ? strictest(generalMode, route.mode, now?.aiModeOverride ?? "AUTO")
        : effectiveAiMode(now?.aiMode ?? conversation.aiMode, generalMode);
    const tookOver =
      !now ||
      // Apagó «responde siempre» mientras pensaba: queda de borrador (el modo de esta vuelta era el del interruptor).
      (route.always && !now.aiAlwaysAt) ||
      (!stillAlways &&
        (modeNow === "MANUAL" ||
          Boolean(now.aiPausedAt) ||
          Boolean(now.priorityAt) ||
          // Sin pausa por respuesta de Dayana, que ella haya escrito antes no
          // aparta a la IA (lo que ella ya contestó lo cubre `answeredSince`).
          (config.pauses.onHumanReply && humanSince > 0))) ||
      // Una crisis que se abrió mientras pensaba la calla aunque responda siempre.
      (stillAlways && Boolean(now.aiPausedAt));

    if (tookOver) {
      // Un borrador (lo que ella escribía no se pisa), no una propuesta: una
      // propuesta volvería a llenar «Te toca» con un chat que ya es suyo. Si lo
      // que escribió la persona importa, le toca igual que en un chat manual.
      await prisma.conversation.updateMany({
        where: { id: conversationId, OR: [{ draftBody: null }, { draftSource: "AI" }] },
        data: { draftBody: body, draftSource: "AI", draftUpdatedAt: new Date() },
      });
      await finish(run.id, "DRAFTED", { ...meta, reason: "Tomaste el chat mientras la IA pensaba: quedó de borrador." });
      await (result.bookingRequest
        ? openAttention(conversationId, "booking", seen)
        : openAttentionIfNeedsReply(conversationId)
      ).catch((e: unknown) => console.warn("[whatsapp-agent] no se pudo abrir «Te toca»", e));
      return;
    }

    // Agendar y mandar enlaces de pago siempre esperan la autorización de
    // Dayana; en copiloto, toda respuesta espera. Solo en modo IA una
    // respuesta simple sale sola. Los precios solo los da Dayana: si la
    // respuesta menciona un monto, nunca sale sola, queda como borrador para ella.
    const saysPrice = mentionsPrice(written);
    const copilot = modeNow === "COPILOT" || route.mode === "COPILOT";
    const needsApproval =
      saysPrice ||
      Boolean(result.pendingSlots) ||
      Boolean(result.pendingBooking) ||
      Boolean(result.pendingPayment) ||
      copilot;

    // Lo mismo después de pensar, por si el modo pasó a copiloto mientras la IA
    // pensaba. Lo que pide una cita, un pago o lleva un precio sigue esperando
    // su autorización.
    const plainReply =
      !saysPrice && !result.pendingSlots && !result.pendingBooking && !result.pendingPayment && !result.bookingRequest;
    if (copilot && plainReply && !burst.needsReply) {
      await finish(run.id, "SKIPPED", { ...meta, reason: "trivial" });
      return;
    }

    if (needsApproval) {
      const proposal: Proposal = {
        kind: result.pendingSlots
          ? "slots"
          : result.pendingBooking
            ? "booking"
            : result.pendingPayment
              ? "payment_link"
              : "reply",
        message: result.pendingSlots && !body.includes("{{HORARIOS}}") ? `${body}\n\n{{HORARIOS}}` : body,
        ...(result.pendingSlots ? { slots: result.pendingSlots } : {}),
        ...(result.pendingBooking ? { booking: result.pendingBooking } : {}),
        ...(result.pendingPayment ? { payment: result.pendingPayment } : {}),
        stickerUrl: result.stickerUrl,
        ...(saysPrice
          ? { reason: "La IA escribió un precio: los precios solo los das tú. Cámbialo o descártalo." }
          : result.pendingBooking && stage === "tuvo_llamada"
            ? { reason: "Ya tuvo su llamada gratis contigo y pide otra para inscribirse al taller. Apruébala solo si quieres darle otra llamada; si no, recházala." }
            : {}),
      };
      await proposeForApproval({ runId: run.id, conversationId, name, proposal, meta, important: saysPrice });
      // En modo IA la persona no se queda esperando la aprobación de Dayana
      // sin nada (Rosa, 2026-10-14: «Autoriza la cita» y nadie le contestó):
      // un aviso corto ya; lo aprobado sale cuando Dayana lo acepte.
      if (!copilot && !(await answeredSince(conversationId, seen))) {
        const holding = config.escalation.holdingMessage.trim() || APPROVAL_HOLDING[proposal.kind] || DEFAULT_HOLDING;
        await sendAuto(conversationId, holding).catch((e) =>
          console.error("[whatsapp-agent] aviso mientras Dayana aprueba", e)
        );
      }
    } else {
      // Lo que no puede prometer sin respaldo (16-oct: horas inventadas y una
      // cita «confirmada» que no existía a «💙💙💜🩷» y a Sophie; «hoy mismo» a
      // Valentina). Solo lo que sale solo: una propuesta la revisa Dayana. No
      // sale: la persona recibe un aviso corto y el chat pasa a Dayana. Con
      // request_booking, la hora que pidió la persona vale (se la pasa a Dayana).
      const requested = result.bookingRequest;
      // La confirmación del código sale de la reserva de verdad: no se frena.
      const breach =
        result.bookingNotice && result.outcome.message === result.bookingNotice.text
          ? null
          : promiseBreach({
              text: written,
              ...backing,
              backing: [...backing.backing, ...(requested?.when ? [requested.when] : [])],
            });
      if (breach) {
        const asked = requested ? ` Pidió: ${requested.service}${requested.when ? ` · ${requested.when}` : ""}.` : "";
        await setStatus(run.id, "SENDING", meta);
        await escalate(
          conversationId,
          run.id,
          config,
          {
            category: breach.breach === "recordings" ? "unknown" : "booking",
            severity: "normal",
            reason: `${BREACH_REASON[breach.breach]} («${breach.detail}»)${asked}`,
          },
          name,
          meta,
          "ESCALATED",
          seen,
          { holdingReply: BREACH_HOLDING[breach.breach] }
        );
        return;
      }
      await setStatus(run.id, "SENDING", meta);
      await sendAuto(conversationId, body);
      if (result.stickerUrl) {
        await sendAutoSticker(conversationId, result.stickerUrl).catch((e) =>
          console.warn("[whatsapp-agent] sticker", e)
        );
      }
      await finish(run.id, "REPLIED");
      // Le dijo «le paso tu mensaje a Dayana» sin escalar: Dayana se entera igual
      // (Ricky, 17-oct: nunca le llegó nada). Si no, se cierra el «sin responder».
      const alreadyTold = Boolean(result.receipt || result.urgentSession || result.bookingRequest);
      const openNow = alreadyTold
        ? null
        : await prisma.conversation.findUnique({ where: { id: conversationId }, select: { attentionAt: true } });
      if (!alreadyTold && promisesHandoff(written) && !openNow?.attentionAt) {
        await openAttention(conversationId, "other", seen).catch((e: unknown) =>
          console.warn("[whatsapp-agent] no se pudo abrir «Te toca»", e)
        );
        const said = history.filter((l) => l.direction === "INBOUND").slice(-2).map((l) => l.body ?? "").join(" · ");
        fireNotification({
          eventType: "WHATSAPP_AI_ESCALATED",
          title: `Le dije que te pasaba su mensaje: ${name ?? conversation.participantName ?? `+${phone}`}`,
          body: (said ? `«${said}»` : "Revisa el chat.").slice(0, 200),
          href: `/admin/whatsapp?conversation=${conversationId}`,
          entityType: "Conversation",
          entityId: conversationId,
          staff: config.notify === "OWNERS" ? await ownerIds() : "ALL",
        });
      } else if (!(promisesHandoff(written) && openNow?.attentionAt)) {
        await closeAttention(conversationId, { by: "ai" }).catch((e: unknown) =>
          console.warn("[whatsapp-agent] no se pudo cerrar «Te toca»", e)
        );
      }
      // Le mandó el enlace de la sesión urgente: Dayana la agenda en cuanto pague.
      if (result.urgentSession) {
        const u = result.urgentSession;
        fireNotification({
          eventType: "WHATSAPP_AI_ESCALATED",
          title: `Sesión urgente: ${name ?? conversation.participantName ?? `+${phone}`} quiere hablar contigo hoy`,
          body: [
            u.asks.length ? `Insistió: «${u.asks.join(" · ")}».` : u.reason,
            "Le mandé el enlace de pago de la sesión de 1 hora; cuando pague, agéndala para hoy o mañana.",
            u.note ? `La IA también anotó: ${u.note}` : "",
          ]
            .filter(Boolean)
            .join(" ")
            .slice(0, 300),
          href: `/admin/whatsapp?conversation=${conversationId}`,
          entityType: "Conversation",
          entityId: conversationId,
          staff: config.notify === "OWNERS" ? await ownerIds() : "ALL",
        });
      }
    }

    // Quiere agendar: Dayana recibe el aviso (suena) para que agende y
    // confirme. Con `pauses.onEscalation` apagado la IA sigue atendiendo el
    // chat (sin agendar ella). Si Dayana ya contestó mientras tanto, nada.
    if (result.bookingRequest && !(await answeredSince(conversationId, seen))) {
      const b = result.bookingRequest;
      await pauseAutoReply(conversationId, "escalation", {
        category: "booking",
        severity: "normal",
        reason: `Quiere agendar: ${b.service}${b.when ? ` · ${b.when}` : ""}`,
      });
      await openAttention(conversationId, "booking", seen);
      if (!(await answeredSince(conversationId, seen))) {
        fireNotification({
          eventType: "WHATSAPP_AI_ESCALATED",
          title: `Quiere agendar: ${name ?? conversation.participantName ?? `+${phone}`}`,
          body: [b.service, b.when ? `Le sirve: ${b.when}` : "Aún no dijo hora", b.note].filter(Boolean).join(" · ").slice(0, 200),
          href: `/admin/whatsapp?conversation=${conversationId}`,
          entityType: "Conversation",
          entityId: conversationId,
          staff: config.notify === "OWNERS" ? await ownerIds() : "ALL",
        });
      }
    }

    // Con la ficha (que lee TODO el chat), la IA ya no escribe la memoria
    // (que solo veía los últimos 12 mensajes y podía contradecirla): la
    // memoria queda para las notas que escriba Dayana.
    if (!config.dossier.enabled) {
      await refreshMemory({
        phone,
        contactId: conversation.contactId,
        transcript: [...history, { direction: "OUTBOUND", body }],
      }).catch((e) => console.error("[whatsapp-agent] memoria", e));
    }
    if (config.dossier.enabled) {
      await updateDossier(conversationId, { deadline: Date.now() + 30_000 }).catch((e: unknown) =>
        console.warn("[whatsapp-agent] no se pudo poner al día la ficha", e)
      );
    }
  } catch (e) {
    console.error("[whatsapp-agent] no se pudo responder", e);
    if (runId) {
      // Ante la duda, una persona: se le avisa (y, con las pausas encendidas,
      // se pausa el hilo). «Contestar pendientes» lo vuelve a intentar.
      const config = await getWhatsAppAiConfig().catch(() => null);
      await escalate(
        input.conversationId,
        runId,
        config,
        {
          category: "error",
          severity: "normal",
          reason: `La IA falló: ${e instanceof Error ? e.message.slice(0, 150) : "error"}`,
        },
        null,
        {},
        "ERROR",
        undefined,
        { silent: true }
      ).catch(() => undefined);
    }
  }
};

/**
 * Lo que respalda las horas y las citas de una respuesta (`promiseBreach`):
 * las horas que dio la agenda en esta vuelta o hace poco (quedan como
 * ofrecidas), las de sus citas activas y la que se agendó ahora, en su hora y
 * en la de Dayana.
 */
const promiseBacking = async (input: {
  conversationId: string;
  contactId: string | null;
  phone: string;
  toolCalls: { tool: string; input: unknown; output: unknown }[];
  booking: { startsAt: Date } | null;
  personTz: string;
  /** La zona que se deduce del chat, si la hay. */
  inferredTz?: string | null;
  timezone: string;
  now?: Date;
}): Promise<{ backing: string[]; bookedLabels: string[]; hasBooking: boolean; bookingToday: boolean }> => {
  const now = input.now ?? new Date();
  const labels: string[] = [];
  let bookedNow = Boolean(input.booking);
  for (const t of input.toolCalls) {
    const out = (t.output ?? {}) as { options?: { label?: unknown }[]; label?: unknown; booked?: unknown; alreadyBooked?: unknown };
    // Las horas que dio la agenda (la llamada gratis o, con «agendar sola», check_availability).
    if ((t.tool === "offer_free_call_slots" || t.tool === "check_availability") && Array.isArray(out.options)) {
      for (const o of out.options) if (typeof o.label === "string") labels.push(o.label);
    }
    if (typeof out.label === "string") labels.push(out.label);
    if (t.tool === "book_free_call" && (out.booked === true || out.alreadyBooked === true)) bookedNow = true;
    if ((t.tool === "book_appointment" || t.tool === "confirm_appointment") && (out as { ok?: unknown }).ok === true) bookedNow = true;
  }
  const [offered, dayanaLines, appts, bookings] = await Promise.all([
    offeredFreeCallSlots(input.conversationId, now).catch(() => [] as string[]),
    // Las horas que Dayana misma escribió (el botón «Horas libres», su celular) también valen.
    prisma.conversationMessage
      .findMany({
        where: {
          conversationId: input.conversationId,
          direction: "OUTBOUND",
          isAutoReply: false,
          kind: "message",
          status: { not: "FAILED" },
          sentAt: { gte: new Date(now.getTime() - 72 * 3600_000) },
        },
        orderBy: { sentAt: "desc" },
        select: { body: true },
        take: 30,
      })
      .catch(() => [] as { body: string | null }[]),
    // Sus citas: por el chat, por el contacto o por el número (una cita sincronizada puede no tener chat).
    prisma.calendarAppointment
      .findMany({
        where: {
          status: "active",
          endsAt: { gte: now },
          OR: [
            { conversationId: input.conversationId },
            ...(input.contactId ? [{ contactId: input.contactId }] : []),
            ...(/^\d+$/.test(input.phone) ? [{ phone: { in: whatsAppIdVariants(input.phone) } }] : []),
          ],
        },
        select: { startsAt: true },
        take: 10,
      })
      .catch(() => [] as { startsAt: Date }[]),
    // Su llamada agendada por la IA (la fila del calendario puede no estar sincronizada aún):
    // la hora que se le recuerda («tu llamada sigue el…») tiene respaldo (13-nov).
    prisma.whatsAppBooking
      .findMany({
        where: { conversationId: input.conversationId, startsAt: { gte: now }, status: { notIn: CANCELLED_BOOKING } },
        select: { startsAt: true },
        take: 5,
      })
      .catch(() => [] as { startsAt: Date }[]),
  ]);
  for (const l of dayanaLines) if (l.body) labels.push(l.body);
  const booked = [...appts.map((a) => a.startsAt), ...bookings.map((b) => b.startsAt), ...(input.booking ? [input.booking.startsAt] : [])];
  const zones = [...new Set([input.personTz, input.inferredTz, input.timezone].filter((z): z is string => Boolean(z)))];
  for (const d of [...offered.map((iso) => new Date(iso)), ...booked]) {
    if (Number.isNaN(d.getTime())) continue;
    for (const z of zones) labels.push(getTimeLabelInTz(d, z));
  }
  const today = (tz: string) => getDateKeyInTz(now, tz);
  // El día y la hora de sus citas de verdad, en cada zona y con las dos horas
  // juntas (la confirmación del código): lo que se confirma tiene que ser eso.
  const bookedLabels = bookedLabelsFor(booked, zones, input.timezone);
  return {
    backing: labels,
    bookedLabels,
    hasBooking: bookedNow || booked.length > 0,
    bookingToday: booked.some(
      (d) => getDateKeyInTz(d, input.timezone) === today(input.timezone) || getDateKeyInTz(d, input.personTz) === today(input.personTz)
    ),
  };
};

type GateResult =
  | { skip: true; reason: string; escalate?: boolean }
  | {
      skip: false;
      conversation: NonNullable<Awaited<ReturnType<typeof loadConversation>>>;
      history: TranscriptLine[];
      /** Mensajes del chat que se cargaron (sin avisos grises). */
      messageCount: number;
      /** «SITUACIÓN DEL CHAT» sobre todo el chat (solo con `context.v2`). */
      situation: string | null;
    };

const loadConversation = (conversationId: string) =>
  prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      aiMode: true,
      aiPausedAt: true,
      aiPausedReason: true,
      escalationCategory: true,
      escalationSeverity: true,
      escalationReason: true,
      category: true,
      priorityAt: true,
      assignedStaffId: true,
      externalThreadId: true,
      contactId: true,
      participantName: true,
      lastHumanReplyAt: true,
      contact: {
        select: {
          firstName: true,
          timezone: true,
          countryIso: true,
          phoneCountryIso: true,
          enrollments: {
            where: { status: { in: ["ACTIVE", "COMPLETED"] } },
            select: { id: true },
            take: 1,
          },
        },
      },
      messages: {
        orderBy: { sentAt: "desc" },
        take: HISTORY,
        select: {
          id: true,
          direction: true,
          body: true,
          attachments: true,
          sentAt: true,
          status: true,
          isAutoReply: true,
          isEcho: true,
          source: true,
          clientKey: true,
          kind: true,
          externalMessageId: true,
        },
      },
    },
  });

/** Las reglas que no dependen del modelo. */
const gate = async (
  conversationId: string,
  config: WhatsAppAiConfig,
  silencedBy: CategoryGate,
  route: RouteDecision
): Promise<GateResult> => {
  // «La IA responde siempre» en este chat: no la apartan el horario, el
  // favorito, la categoría, la libreta ni el número personal. Sí una crisis
  // (o una pausa que Dayana puso a mano) y lo que Dayana ya contestó.
  const always = route.always;
  if (
    !always &&
    config.schedule.mode === "outside_hours" &&
    isWithinOwnerHours(config.schedule, new Date(), await getOperationalTimezone())
  ) {
    return { skip: true, reason: "owner_hours" };
  }

  const conversation = await loadConversation(conversationId);
  if (!conversation) return { skip: true, reason: "not_found" };
  // Número bloqueado (WhatsApp de Dayana, contenido sexual o CRM): nunca, ni con «responde siempre».
  if (await isBlockedNumber(conversation.externalThreadId)) {
    return { skip: true, reason: "blocked_number" };
  }
  const mode = route.mode;
  if (mode === "MANUAL") return { skip: true, reason: route.skip ?? "manual" };
  if (conversation.priorityAt && !always) return { skip: true, reason: "favorite" };

  if (conversation.aiPausedAt && always) {
    // Con «responde siempre» solo calla la pausa que Dayana puso a mano;
    // cualquier otra (su respuesta, una escalada, también una crisis: la IA
    // nunca deja de responder, dueño 21-oct) se levanta. «Te toca» queda para ella.
    const byHand =
      conversation.aiPausedReason === "escalation" &&
      isManualPause({ category: conversation.escalationCategory, reason: conversation.escalationReason });
    if (byHand) return { skip: true, reason: "paused" };
    await liftPause(conversationId);
  } else if (conversation.aiPausedAt) {
    const holds = pauseHolds(
      {
        reason: conversation.aiPausedReason,
        escalationCategory: conversation.escalationCategory,
        escalationSeverity: conversation.escalationSeverity,
        escalationReason: conversation.escalationReason,
      },
      config.pauses
    );
    // Una pausa que ya no corre (la IA contesta siempre salvo a clientas): se
    // levanta y sigue. Lo de «Te toca» queda para Dayana.
    if (!holds) {
      await liftPause(conversationId);
    } else if (conversation.aiPausedReason === "escalation" || config.handoffHours === 0) {
      // Una escalada espera a una persona. Una pausa por respuesta humana se
      // levanta sola si Dayana lleva las horas de relevo sin escribir aquí.
      return { skip: true, reason: "paused" };
    } else {
      const lastHuman = await prisma.conversationMessage.findFirst({
        where: {
          conversationId,
          direction: "OUTBOUND",
          isAutoReply: false,
          status: { not: "FAILED" },
          kind: "message",
        },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      });
      // Desde lo último entre su mensaje y la pausa («Listo» la renueva aunque no escriba).
      const since = Math.max(lastHuman?.sentAt.getTime() ?? 0, conversation.aiPausedAt.getTime());
      if (Date.now() - since < config.handoffHours * 3600_000) {
        return { skip: true, reason: "paused" };
      }
      await resumeAutoReply(conversationId);
    }
  }
  if (conversation.assignedStaffId && !always) return { skip: true, reason: "assigned" };

  // Personal, negocio/app o equipo (con la clasificación encendida y una
  // etiqueta segura): la IA no contesta y no le toca a Dayana. Aquí solo las
  // reglas y lo guardado; una etiqueta vieja de la IA se vuelve a mirar al
  // final, cuando ya pasó todo lo que no cuesta nada.
  const silenced = always ? null : await silencedBy({ allowAi: false });
  if (silenced) return { skip: true, reason: `category_${silenced}` };

  const ordered = [...conversation.messages].reverse();
  const last = ordered.at(-1);
  if (!last || last.direction !== "INBOUND") return { skip: true, reason: "no_inbound" };

  // Dayana escribió aquí hace poco (desde el CRM o el celular): el hilo es suyo.
  // Un envío fallido no cuenta como respuesta suya.
  const viaApproval = await approvedMessageIds(
    conversationId,
    new Date(Date.now() - Math.max(config.handoffHours, 1) * 3600_000)
  );
  const lastHumanAt = ordered
    .filter(
      (m) =>
        m.direction === "OUTBOUND" &&
        !m.isAutoReply &&
        m.status !== "FAILED" &&
        !viaApproval.has(m.id) &&
        !isSystemSource(m.source)
    )
    .at(-1)?.sentAt;
  if (
    config.pauses.onHumanReply &&
    mode === "AUTO" &&
    !always &&
    lastHumanAt &&
    (config.handoffHours === 0 ||
      Date.now() - lastHumanAt.getTime() < config.handoffHours * 3600_000)
  ) {
    await pauseAutoReply(conversationId);
    return { skip: true, reason: "human_replied" };
  }

  // Libreta personal del celular (familia, amigos): si está ahí, no es alguien
  // del CRM y nunca ha tenido un chat de trabajo, no es un cliente escribiendo.
  // Un contacto guardado en el celular puede ser una interesada: si el chat ya
  // es de trabajo (interesada, clienta, comunidad), se le contesta.
  const workChat = conversation.category === "interesada" || conversation.category === "cliente" || conversation.category === "comunidad";
  if (config.audience.skipKnownContacts && !always && !workChat && !conversation.contactId) {
    // Solo un contacto guardado con nombre: una entrada que es solo el número (Naty, 2-dic:
    // «+51937352565», llegó del live 36 min antes de escribir) no es familia ni amigos.
    const saved = await prisma.whatsAppKnownContact.findMany({
      where: { phone: conversation.externalThreadId, removedAt: null },
      select: { name: true },
    });
    const inAddressBook = saved.filter((k) => cleanName(k.name)).length;
    if (inAddressBook > 0) {
      const hadBusiness = await prisma.conversationMessage.count({
        where: { conversationId, isAutoReply: true },
      });
      if (hadBusiness === 0) return { skip: true, reason: "known_contact" };
    }
  }
  // Dayana marcó el número como personal (familia, amigos): nunca contesta.
  if (!always && (await isIgnoredNumber(conversation.externalThreadId))) return { skip: true, reason: "personal_number" };
  // Con el enrutador, las clientas (también las que pagaron por fuera) ya se
  // apartaron arriba por su segmento.
  if (!always && !route.routerEnabled && config.audience.skipCustomers && (conversation.contact?.enrollments.length ?? 0) > 0) {
    return { skip: true, reason: "customer" };
  }

  const autoToday = await prisma.conversationMessage.count({
    where: {
      conversationId,
      isAutoReply: true,
      sentAt: { gte: new Date(Date.now() - 24 * 3600_000) },
    },
  });
  if (autoToday >= maxPerDayFor(config, route.segment, always)) {
    return { skip: true, escalate: true, reason: "Demasiadas respuestas automáticas hoy en este chat." };
  }

  // La etiqueta de la IA callaría pero quedó vieja (escribió después): la IA
  // la vuelve a mirar ahora, una llamada corta. Al final, para no gastarla en
  // un chat que igual se iba a saltar. Si falla o tarda, no calla.
  const refreshed = always ? null : await silencedBy({ allowAi: true });
  if (refreshed) return { skip: true, reason: `category_${refreshed}` };

  // Sin clave del modelo no hay respuesta. Al final (antes iba primero) para
  // que las pruebas sin clave vean que todo lo de arriba dejó pasar el chat.
  if (!process.env.GEMINI_API_KEY?.trim()) return { skip: true, reason: "no_model_key" };

  // v2: los últimos N mensajes, sean de cuando sean. Antes: 2 semanas o los
  // últimos 40, y quien volvía tras un mes leía un hilo casi vacío.
  const since = Date.now() - HISTORY_DAYS * 24 * 3600_000;
  const recent = config.context.v2
    ? ordered.slice(-spendLimits(config).recentMessages)
    : ordered.filter((m, i) => i >= ordered.length - HISTORY_MIN || m.sentAt.getTime() >= since);
  const history: TranscriptLine[] = recent
    .filter((m) => m.status !== "FAILED")
    .map((m) => ({
      sentAt: m.sentAt,
      direction: m.direction === "INBOUND" ? "INBOUND" : "OUTBOUND",
      // Un aviso gris (reacción, encuesta…) va marcado: no es algo que escribió.
      body: m.kind === "system" ? `(aviso de WhatsApp: ${m.body ?? ""})` : m.body,
      attachment: attachmentLabel(m.attachments),
      isAutoReply: m.isAutoReply,
      source: m.source,
      clientKey: m.clientKey,
      // Los chats exportados del celular se guardan con id `export:…`.
      imported: m.externalMessageId?.startsWith("export:") || undefined,
    }));

  const situation = config.context.v2
    ? situationText(
        conversationSituation(
          ordered.map((m) => ({
            direction: m.direction === "INBOUND" ? ("INBOUND" as const) : ("OUTBOUND" as const),
            kind: m.kind,
            source: m.source,
            clientKey: m.clientKey,
            status: m.status,
          }))
        ),
        Boolean(conversation.contactId)
      )
    : null;
  const messageCount = ordered.filter((m) => m.kind !== "system").length;

  return { skip: false, conversation, history, messageCount, situation };
};

/**
 * Pasa el chat a Dayana: pausa la IA, abre «Te toca», manda la espera (si hay)
 * y avisa. `since`: el último mensaje de la persona que se atiende (sin él, el
 * último del chat). Si Dayana contestó después —antes o mientras tanto— no
 * hace nada de eso: queda en el rastro como «contestaste tú» y devuelve false.
 */
const escalate = async (
  conversationId: string,
  runId: string,
  config: WhatsAppAiConfig | null,
  outcome: { category: string; severity: string; reason: string },
  name?: string | null,
  meta: Prisma.WhatsAppAiRunUpdateInput = {},
  status: RunStatus = "ESCALATED",
  since?: Date | null,
  opts: {
    /** El aviso corto que escribió la IA para la persona. */
    holdingReply?: string | null;
    /** Sin aviso a la persona (tope del día, fallo de la IA). */
    silent?: boolean;
  } = {}
): Promise<boolean> => {
  const from =
    since ??
    (await prisma.conversation.findUnique({ where: { id: conversationId }, select: { lastInboundAt: true } }))
      ?.lastInboundAt ??
    null;
  if (await answeredSince(conversationId, from)) {
    await finish(runId, "SKIPPED", { ...meta, reason: "replied_meanwhile" });
    return false;
  }
  // Ya le tocaba por lo mismo (la persona insiste): no vuelve a sonar.
  const before = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { attentionAt: true, attentionReason: true },
  });
  const alreadyOpen = Boolean(before?.attentionAt) && before?.attentionReason === attentionReasonOf(outcome.category);
  // Con `pauses.onEscalation` apagado, la IA avisa y sigue atendiendo el chat
  // (salvo lo delicado: una crisis o algo urgente siempre la calla).
  const paused = await pauseAutoReply(conversationId, "escalation", outcome);
  // Lo que la IA había propuesto antes ya no es la respuesta: ahora le toca a
  // Dayana (y aprobarlo no debe cerrar esta escalada). La respuesta al pago
  // que la IA deja con esta escalada se propone después.
  await supersedePending(conversationId, "La IA le pasó el chat a Dayana.").catch(() => 0);
  await openAttention(conversationId, attentionReasonOf(outcome.category), from ?? new Date());
  // Si contestó justo entre la primera comprobación y abrir «Te toca», su
  // respuesta ya no lo pudo cerrar: se cierra aquí.
  const replied = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { lastHumanReplyAt: true },
  });
  if (from && replied?.lastHumanReplyAt && repliedSince(replied.lastHumanReplyAt, from)) {
    await closeAttention(conversationId, { by: "reply", upTo: replied.lastHumanReplyAt });
  }
  // Callada (lo de antes): solo el mensaje de espera de Ajustes, si lo hay.
  // Sin callarse: la persona nunca se queda sin respuesta (el aviso de la IA,
  // el de Ajustes o uno corto por defecto).
  const configured = config?.escalation.holdingMessage.trim() || null;
  // El aviso de la IA pasa por lo mismo que cualquier respuesta: sin apodos y,
  // si se le escapó un precio, el de Ajustes o el corto por defecto.
  const written = opts.holdingReply?.trim() ? polishReply(opts.holdingReply) : null;
  const ownHolding = written && !mentionsPrice(written) ? written : null;
  const holding = opts.silent ? null : paused ? configured : ownHolding || configured || DEFAULT_HOLDING;
  // Si lo último que le mandamos ya es este mismo aviso («Déjame avisarle a
  // Dayana…» cuatro veces seguidas, 14-oct), no se repite: lo tiene a la vista
  // y Dayana ya está avisada.
  // Un aviso de espera por día basta (13-nov: el mismo, 15 veces en 24 h en 8 chats):
  // Dayana ya está avisada y «Te toca» sigue abierto.
  const recentOut = holding
    ? await prisma.conversationMessage.findMany({
        where: {
          conversationId,
          direction: "OUTBOUND",
          status: { not: "FAILED" },
          sentAt: { gte: new Date(Date.now() - 24 * 3600_000) },
        },
        orderBy: { sentAt: "desc" },
        select: { body: true, isAutoReply: true },
        take: 20,
      })
    : [];
  // Solo si ese aviso sigue pendiente (nadie le escribió después) y «Te toca» ya está
  // abierto por lo mismo: una pregunta nueva después de que Dayana contestó sí lo recibe.
  const lastHolding = recentOut.findIndex((m) => m.isAutoReply && isHoldingLine(m.body));
  const humanSince = lastHolding > 0 && recentOut.slice(0, lastHolding).some((m) => !m.isAutoReply);
  const repeated =
    Boolean(holding) &&
    (alreadySaid(holding!, [recentOut[0]?.body]) || (isHoldingLine(holding) && lastHolding >= 0 && !humanSince && alreadyOpen));
  // Dayana o su equipo están escribiendo en el chat: ellas contestan; el aviso de espera
  // sobra (auditoría 21-nov: tres «Déjame consultarlo» en la búsqueda de apartamento de
  // Dayana, uno en una reunión de negocios). «Te toca» y el aviso a Dayana siguen.
  const humanThere = holding ? await humanActive(conversationId, HUMAN_ACTIVE_MIN.holding) : false;
  if (holding && !repeated && !humanThere && status === "ESCALATED" && !(await answeredSince(conversationId, from))) {
    await sendAuto(conversationId, holding).catch((e) =>
      console.error("[whatsapp-agent] mensaje de espera", e)
    );
  }
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: "OPEN" },
  });
  await finish(runId, status, {
    ...meta,
    reason: outcome.reason.slice(0, 300),
    category: outcome.category,
    severity: outcome.severity,
  });
  // Contestó justo ahora: su respuesta ya cerró «Te toca»; no se avisa.
  if (await answeredSince(conversationId, from)) return true;
  // Sin pausa y ya le tocaba por lo mismo: ya lo sabe, no vuelve a sonar.
  if (!paused && alreadyOpen && outcome.severity !== "urgent") return true;

  await notifyEscalation(conversationId, outcome, name ?? null, config);
  return true;
};

/** El aviso a Dayana de una escalada (push, campana, correo según la categoría). */
const notifyEscalation = async (
  conversationId: string,
  outcome: { category: string; severity: string; reason: string },
  name: string | null,
  config: WhatsAppAiConfig | null
) => {
  const who =
    name ??
    (
      await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { participantName: true, externalThreadId: true },
      })
    )?.participantName ??
    null;
  const urgent = outcome.severity === "urgent";
  // Solo suena lo importante: la IA no sabe qué decir, un pago, una cita, algo
  // delicado. Una queja queda en la campana (sin push ni correo).
  const important = urgent || outcome.category !== "complaint";
  fireNotification({
    eventType: important ? "WHATSAPP_AI_ESCALATED" : "WHATSAPP_AI_INFO",
    severity: urgent ? "ERROR" : "WARNING",
    title: `${urgent ? "URGENTE — " : ""}WhatsApp: te toca${who ? ` con ${who}` : ""} (${CATEGORY_LABEL[outcome.category] ?? outcome.category})`,
    body: outcome.reason.slice(0, 200),
    href: `/admin/whatsapp?conversation=${conversationId}`,
    entityType: "Conversation",
    entityId: conversationId,
    staff: config?.notify === "OWNERS" ? await ownerIds() : "ALL",
  });
};

/**
 * Lo delicado que la persona no ve (dueño, 21-oct: «le avisa a Dayana pero no
 * le dice a la persona que Dayana recibió un aviso»): «Te toca» y el aviso,
 * sin mensaje de espera, sin pausa. Lo mismo dos veces no vuelve a sonar,
 * salvo lo urgente.
 */
const alertSilently = async (
  conversationId: string,
  outcome: { category: string; severity: string; reason: string },
  name: string | null,
  config: WhatsAppAiConfig | null,
  from: Date | null
) => {
  const before = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { attentionAt: true, attentionReason: true },
  });
  const reason = attentionReasonOf(outcome.category);
  const alreadyOpen = Boolean(before?.attentionAt) && before?.attentionReason === reason;
  await openAttention(conversationId, reason, from ?? new Date());
  if (alreadyOpen && outcome.severity !== "urgent") return;
  await notifyEscalation(conversationId, outcome, name, config);
};

// `isAutoReply` va en la misma fila que se crea: si se marcaba después, el
// filtro de «Dayana tomó el chat» podía ver un instante la respuesta de la IA
// como humana y pausar el chat.
const sendAutoSticker = async (conversationId: string, url: string) => {
  await sendMetaMessage({
    conversationId,
    body: "",
    attachment: { url, mimeType: "image/webp", filename: "sticker.webp", kind: "sticker" },
    isAutoReply: true,
  });
};

const sendAuto = async (conversationId: string, body: string) => {
  await sendMetaMessage({ conversationId, body, isAutoReply: true });
};

/**
 * Pedidos simples con una sola respuesta correcta, que no dependen del estado de la
 * persona (`quick-intents.ts`): hoy, entrar a la comunidad. Se contestan antes de la sala
 * de espera, el seguimiento de la llamada, el silencio tras la llamada o el modo clienta.
 * Devuelve si contestó (entonces no sigue nada más en este turno).
 */
/**
 * La respuesta a una campaña que contesta el código (`campaign-reply.ts`, dueña 30-nov):
 * - «No me interesa» → baja de promociones + aviso;
 * - clienta, posible clienta o quien ya tuvo su llamada → se le pasa a Dayana (una vez por
 *   campaña) con un aviso corto, y Dayana recibe «Te toca».
 * Lo demás (personas nuevas o en conversación) lo atiende la IA con la línea CAMPAÑA.
 */
export const answerCampaign = async (
  conversationId: string,
  conv: { externalThreadId: string; contactId: string | null },
  recent: { direction: string; body: string | null; sentAt: Date; source: string | null }[],
  trailing: string[],
  triggerMessageId: string,
  config: WhatsAppAiConfig,
  now: Date,
  /** Pruebas: el envío y el aviso a Dayana, sin WhatsApp ni campana. */
  deps: { send?: typeof sendMetaMessage; alert?: typeof alertSilently; ignored?: (thread: string) => Promise<boolean> } = {}
): Promise<boolean> => {
  const camp = campaignReplyTo(recent, now);
  if (!camp) return false;
  const answer = campaignAnswer(trailing);
  const stage = (await prisma.whatsAppDossier.findUnique({ where: { conversationId }, select: { stage: true } }).catch(() => null))?.stage ?? null;
  const optOut = answer === "baja";
  const handoff = !optOut && Boolean(stage && CAMPAIGN_HANDOFF_STAGES.has(stage));
  if (!optOut && !handoff) return false;
  // A una clienta o a quien ya tuvo la llamada se le dice una sola vez; después la atiende Dayana.
  const handoffSource = `asistente:campana:${camp.sendId}`;
  if (handoff && recent.some((m) => m.direction === "OUTBOUND" && m.source === handoffSource)) return false;
  if (await (deps.ignored ?? isIgnoredNumber)(conv.externalThreadId)) return false;
  if (optOut) await optOutOfCampaigns({ contactId: conv.contactId, phone: conv.externalThreadId, now }).catch(() => false);
  const body = optOut ? CAMPAIGN_OPT_OUT_REPLY : campaignHandoffReply(answer);
  const started = Date.now();
  const sent = await (deps.send ?? sendMetaMessage)({
    conversationId,
    body,
    isAutoReply: true,
    source: optOut ? `asistente:campana-baja:${camp.sendId}` : handoffSource,
    clientKey: `campana-respuesta:${triggerMessageId}`,
  }).catch((e: unknown) => {
    console.warn("[whatsapp-agent] no se pudo contestar la campaña", e);
    return null;
  });
  if (!sent) return false;
  await prisma.whatsAppAiRun.create({
    data: {
      conversationId,
      status: "REPLIED",
      reason: optOut ? "quick:campaign_opt_out" : "quick:campaign_handoff",
      triggerMessageId,
      finishedAt: new Date(),
      latencyMs: Date.now() - started,
      toolCalls: [
        { tool: optOut ? "campaign_opt_out" : "campaign_handoff", input: { auto: true, campaign: camp.sendId, answer, stage }, output: { ok: true } },
      ] as unknown as Prisma.InputJsonValue,
    },
  });
  if (handoff) {
    await (deps.alert ?? alertSilently)(
      conversationId,
      {
        category: answer === "pagar" || answer === "precio" ? "payment" : "other",
        severity: "normal",
        reason: `Respondió a la campaña («${trailing.join(" ").slice(0, 120)}»). Ya tuvo su llamada o es clienta: te toca a ti.`,
      },
      null,
      config,
      now
    ).catch(() => undefined);
  }
  return true;
};

const answerQuickIntent = async (conversationId: string, triggerMessageId: string, config: WhatsAppAiConfig): Promise<boolean> => {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { aiPausedAt: true, blockedAt: true, externalThreadId: true, contactId: true },
  });
  if (!conv || conv.aiPausedAt || conv.blockedAt) return false;
  const recent = await prisma.conversationMessage.findMany({
    where: { conversationId, kind: "message" },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: 12,
    select: { direction: true, body: true, sentAt: true, externalMessageId: true, status: true, source: true },
  });
  recent.reverse();
  const now = new Date();
  // Los eventos gratuitos solo si lo que escribió puede ser pedir un enlace (como si fuera el
  // día de un evento: el filtro más amplio), para no consultar la base en cada mensaje.
  const trailing: string[] = [];
  for (let i = recent.length - 1; i >= 0 && recent[i].direction === "INBOUND"; i--) if (recent[i].body) trailing.unshift(recent[i].body!);
  // Respuesta a una campaña (dueña, 30-nov): «No me interesa» es la baja; a una clienta o a
  // quien ya tuvo su llamada se le pasa a Dayana (una vez por campaña). Lo demás lo atiende la IA.
  if (trailing.length > 0 && (await answerCampaign(conversationId, conv, recent, trailing, triggerMessageId, config, now))) return true;
  const events = asksForEventLink(trailing, { eventDay: true })
    ? await eventLinkContext({ contactId: conv.contactId, phone: conv.externalThreadId, now }).catch((e: unknown) => {
        console.warn("[whatsapp-agent] no se pudieron leer los eventos gratuitos", e);
        return null;
      })
    : null;
  const intent = quickIntentFor({ recent, triggerMessageId, community: communityLink(config), events, now });
  if (!intent) return false;
  const isEvent = intent.kind === "event_link";
  if (await isIgnoredNumber(conv.externalThreadId)) return false;
  const started = Date.now();
  const sent = await sendMetaMessage({
    conversationId,
    body: `${intent.reply}\n\n${intent.link}`,
    isAutoReply: true,
    source: isEvent ? "asistente:evento" : "asistente:comunidad",
    clientKey: `${isEvent ? "evento" : "comunidad"}:${triggerMessageId}`,
  }).catch((e: unknown) => {
    console.warn(`[whatsapp-agent] no se pudo mandar el enlace ${isEvent ? "del evento" : "de la comunidad"}`, e);
    return null;
  });
  if (!sent) return false;
  await prisma.whatsAppAiRun.create({
    data: {
      conversationId,
      status: "REPLIED",
      reason: isEvent ? "quick:event_link" : "quick:community",
      triggerMessageId,
      finishedAt: new Date(),
      latencyMs: Date.now() - started,
      toolCalls: [
        { tool: isEvent ? "send_free_event_link" : "send_community_link", input: { auto: true }, output: { ok: true, link: intent.link, note: "Pedido directo: se contesta antes que todo." } },
      ] as unknown as Prisma.InputJsonValue,
    },
  });
  // Si además pidió otra cosa («…y enviarme todos los costos», Leidy), eso lo ve Dayana.
  if (intent.rest) await openAttention(conversationId, "other").catch(() => undefined);
  return true;
};
