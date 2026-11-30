import { resolveGoogleAccount } from "@/lib/crm-tools/google";
import { getTimeLabelInTz } from "@/lib/datetime/zoned-time";
import { prisma } from "@/lib/db";
import { deleteEvent } from "@/lib/google/calendar";
import { fireNotification } from "@/lib/notifications/platform/emit";

import { getOperationalTimezone } from "../operational-timezone";
import type { WhatsAppAiConfig } from "../whatsapp-ai-config";
import { recipientFromContact, sendWhatsAppToRecipient, type RecipientInfo } from "../whatsapp-outbound";
import { approvedTemplateFor, ensureTemplatesSubmitted } from "../whatsapp-templates";
import { personZone } from "./appointments";
import { appointmentGreetingName } from "./chat-name";
import { communityLink } from "./community";
import { eventName, pickEventLink } from "./event-links";
import { eventLinkContext } from "./event-links-store";
import { isFreeCallAppointment } from "./event-title";
import { CANCELLED_BOOKING } from "./free-call-rules";
import { proactiveGate } from "./send-policy";
import { releaseDecision, releaseText } from "./unconfirmed-release-rules";
import { computeSegment } from "./segment-store";
import { resolveWindow } from "@/lib/meta/window";

/** Fuera de las 24 h: «… no se realizará. Si quieres agendar otra, respóndeme por aquí» (sin enlaces: Utility). */
export const RELEASE_TEMPLATE_KEY = "llamada_no_confirmada";

export type ReleaseResult = { released: number; kept: number; waiting: number; blocked: number; failed: number };

export type ReleaseDeps = {
  /** Para pruebas: borrar el evento sin Google. */
  deleteCalendarEvent?: (booking: { googleAccountId: string; calendarEventId: string }) => Promise<void>;
  send?: typeof sendWhatsAppToRecipient;
};

const defaultDelete = async (booking: { googleAccountId: string; calendarEventId: string }) => {
  const { token } = await resolveGoogleAccount("CALENDAR", booking.googleAccountId || undefined);
  await deleteEvent(token, booking.calendarEventId);
};

/**
 * Las llamadas gratis que no se confirmaron a `hoursBefore` horas (`unconfirmed-release-rules.ts`):
 * se borran del calendario de Dayana y la persona recibe la comunidad y el evento gratuito.
 * Solo las que agendó la IA (las que Dayana puso a mano son suyas). Cada una se reclama
 * (`status active → cancelled`) antes de avisar: dos relojes nunca la avisan dos veces.
 */
export const releaseUnconfirmedCalls = async (config: WhatsAppAiConfig, now = new Date(), deps: ReleaseDeps = {}): Promise<ReleaseResult> => {
  const result: ReleaseResult = { released: 0, kept: 0, waiting: 0, blocked: 0, failed: 0 };
  const hoursBefore = config.unconfirmedRelease.hoursBefore;
  const due = await prisma.calendarAppointment.findMany({
    where: {
      status: "active",
      confirmedAt: null,
      reminderSentAt: { not: null },
      reminderError: null,
      phone: { not: null },
      conversationId: { not: null },
      startsAt: { gt: now, lte: new Date(now.getTime() + hoursBefore * 3600_000) },
    },
    orderBy: { startsAt: "asc" },
    take: 20,
  });
  if (due.length === 0) return result;
  const tz = await getOperationalTimezone().catch(() => "America/Bogota");

  for (const appt of due) {
    if (!isFreeCallAppointment(appt) || !appt.conversationId) continue;
    const booking = await prisma.whatsAppBooking.findFirst({
      where: { calendarEventId: appt.eventId, status: { notIn: CANCELLED_BOOKING } },
      orderBy: { createdAt: "desc" },
      select: { id: true, googleAccountId: true, calendarEventId: true },
    });
    // La puso Dayana a mano: no se toca.
    if (!booking) continue;
    const [lastInbound, lastDayana, conv] = await Promise.all([
      prisma.conversationMessage.findFirst({
        where: { conversationId: appt.conversationId, direction: "INBOUND", kind: "message" },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
      prisma.conversationMessage.findFirst({
        where: { conversationId: appt.conversationId, direction: "OUTBOUND", kind: "message", isAutoReply: false, source: null },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
      prisma.conversation.findUnique({ where: { id: appt.conversationId }, select: { lastInboundAt: true, aiPausedAt: true, blockedAt: true } }),
    ]);
    if (!conv || conv.blockedAt) continue;
    const decision = releaseDecision({
      startsAt: appt.startsAt,
      reminderSentAt: appt.reminderSentAt,
      reminderError: appt.reminderError,
      confirmedAt: appt.confirmedAt,
      lastInboundAt: lastInbound?.sentAt ?? null,
      lastDayanaAt: lastDayana?.sentAt ?? null,
      now,
      hoursBefore,
    });
    if (decision.action === "wait") {
      result.waiting++;
      continue;
    }
    if (decision.action === "keep") {
      result.kept++;
      continue;
    }
    // La puerta única: Dayana escribiendo (o la persona ahora mismo) → no.
    const zone = await personZone(appt, tz);
    const gate = await proactiveGate({ conversationId: appt.conversationId, kind: "unconfirmed_release", personTz: zone, now });
    if (gate.action !== "send") {
      result.kept++;
      continue;
    }
    // Antes de borrar nada: ¿se le puede avisar? Fuera de las 24 h hace falta la plantilla
    // aprobada; sin ella la llamada sigue (borrarla sin decírselo sería peor).
    const windowOpen = resolveWindow("WHATSAPP", conv.lastInboundAt, now).isOpen;
    const template = windowOpen ? null : await approvedTemplateFor(RELEASE_TEMPLATE_KEY).catch(() => null);
    if (!windowOpen && !template) {
      await ensureTemplatesSubmitted([RELEASE_TEMPLATE_KEY]).catch(() => undefined);
      console.warn(`[sin confirmar] ${appt.eventId}: fuera de las 24 h y la plantilla «${RELEASE_TEMPLATE_KEY}» no está aprobada; la llamada sigue`);
      result.blocked++;
      continue;
    }
    // 1. El calendario: si Google falla, nada cambia (la llamada sigue y el reloj lo reintenta).
    try {
      await (deps.deleteCalendarEvent ?? defaultDelete)(booking);
    } catch (e) {
      console.warn(`[sin confirmar] no se pudo borrar el evento ${appt.eventId}`, e instanceof Error ? e.message : e);
      result.failed++;
      continue;
    }
    // 2. El reclamo: solo uno avisa.
    const claimed = await prisma.calendarAppointment.updateMany({
      where: { id: appt.id, status: "active", confirmedAt: null },
      data: { status: "cancelled" },
    });
    if (claimed.count === 0) continue;
    await prisma.whatsAppBooking.updateMany({ where: { id: booking.id, status: { notIn: CANCELLED_BOOKING } }, data: { status: "CANCELLED" } });
    // Ya no es «llamada agendada»: la IA la trata como quien puede pedir otra.
    await computeSegment(appt.conversationId).catch(() => null);

    // 3. El aviso, con lo gratuito que hay ahora.
    const events = await eventLinkContext({ contactId: appt.contactId, phone: appt.phone, now }).catch(() => null);
    const ev = events ? pickEventLink(events, now) : null;
    const hour = getTimeLabelInTz(appt.startsAt, zone);
    const name = (await appointmentGreetingName(appt)) ?? null;
    const text = releaseText({ name, hour, community: communityLink(config), event: ev ? { url: ev.url, name: eventName(ev.event) } : null });
    const recipient: RecipientInfo = (appt.contactId ? await recipientFromContact(appt.contactId) : null) ?? {
      contactId: appt.contactId,
      phoneE164: `+${appt.phone}`,
      name: appt.name,
      optedOut: false,
    };
    const sent = await (deps.send ?? sendWhatsAppToRecipient)({
      recipient,
      text,
      templateKey: RELEASE_TEMPLATE_KEY,
      template,
      vars: { nombre: name ?? "", hora: hour },
      source: `asistente:sin-confirmar:${appt.eventId}`,
      isAutoReply: true,
      clientKey: `sin-confirmar:${appt.eventId}`,
    }).catch((e: unknown) => ({ status: "failed" as const, error: e instanceof Error ? e.message : String(e) }));
    if (sent.status === "sent") result.released++;
    else result.failed++;
    fireNotification({
      eventType: "WHATSAPP_AI_INFO",
      title: `Llamada liberada: ${appt.name ?? `+${appt.phone}`} no confirmó`,
      body:
        sent.status === "sent"
          ? `Se borró de tu calendario la llamada gratis de las ${getTimeLabelInTz(appt.startsAt, tz)} y se le mandó la comunidad${ev ? " y el evento gratuito" : ""}.`
          : `Se borró de tu calendario la llamada gratis de las ${getTimeLabelInTz(appt.startsAt, tz)}, pero el aviso no salió: escríbele tú.`,
      href: "/admin/whatsapp/agenda",
      entityType: "CalendarAppointment",
      entityId: appt.id,
      staff: "ALL",
    });
  }
  return result;
};
