/**
 * Resultados y recordatorio de una campaña (30-nov). Lo que se mide es lo que la dueña quiere
 * saber: a cuántas les llegó, cuántas respondieron, cuántas se dieron de baja, cuántas llamadas
 * se agendaron, cuántas pagaron y cuántas se le pasaron a Dayana. Todo desde que salió.
 *
 * Nada de aquí importa `next/server`: también corre en el e2e.
 */
import { prisma } from "@/lib/db";

import { writeAuditLog } from "../audit";

export type CampaignResults = {
  sent: number;
  replied: number;
  optedOut: number;
  booked: number;
  paid: number;
  handedOff: number;
};

const chunks = <T>(xs: T[], n = 500): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Los chats de WhatsApp de esos contactos (uno o varios por persona). */
const conversationsOf = async (contactIds: string[]): Promise<{ id: string; contactId: string | null }[]> => {
  const out: { id: string; contactId: string | null }[] = [];
  for (const part of chunks(contactIds)) {
    out.push(...(await prisma.conversation.findMany({ where: { contactId: { in: part }, channel: "WHATSAPP" }, select: { id: true, contactId: true } })));
  }
  return out;
};

export const campaignResults = async (sendId: string): Promise<CampaignResults | null> => {
  const send = await prisma.giftSend.findUnique({ where: { id: sendId }, select: { kind: true, startedAt: true, createdAt: true } });
  if (!send || send.kind !== "campana") return null;
  const since = send.startedAt ?? send.createdAt;
  const delivered = await prisma.giftDelivery.findMany({ where: { sendId, status: "SENT" }, select: { contactId: true } });
  const contactIds = [...new Set(delivered.map((d) => d.contactId))];
  if (contactIds.length === 0) return { sent: 0, replied: 0, optedOut: 0, booked: 0, paid: 0, handedOff: 0 };
  const convs = await conversationsOf(contactIds);
  const convIds = convs.map((c) => c.id);
  const [replied, optedOut, booked, paid, handedOff] = await Promise.all([
    convIds.length
      ? prisma.conversationMessage
          .findMany({ where: { conversationId: { in: convIds }, direction: "INBOUND", kind: "message", sentAt: { gte: since } }, distinct: ["conversationId"], select: { conversationId: true } })
          .then((r) => r.length)
      : 0,
    prisma.contact.count({ where: { id: { in: contactIds }, marketingOptOutAt: { gte: since } } }),
    convIds.length ? prisma.whatsAppBooking.count({ where: { conversationId: { in: convIds }, createdAt: { gte: since } } }) : 0,
    prisma.payment
      .findMany({ where: { status: "APPROVED", createdAt: { gte: since }, enrollment: { contactId: { in: contactIds } } }, distinct: ["enrollmentId"], select: { enrollmentId: true } })
      .then((r) => r.length),
    convIds.length
      ? prisma.whatsAppAiRun
          .findMany({
            where: {
              conversationId: { in: convIds },
              queuedAt: { gte: since },
              OR: [{ status: "ESCALATED" }, { reason: "quick:campaign_handoff" }],
            },
            distinct: ["conversationId"],
            select: { conversationId: true },
          })
          .then((r) => r.length)
      : 0,
  ]);
  return { sent: contactIds.length, replied, optedOut, booked, paid, handedOff };
};

/** El texto del recordatorio por defecto: corto, con el vencimiento y la misma pregunta. */
export const DEFAULT_CAMPAIGN_REMINDER =
  "Hola {nombre}, te recuerdo que la promoción vence pronto. Si quieres aprovecharla, agenda tu llamada gratis con Dayana: ¿te gustaría que te comparta los horarios?";

export type ReminderResult = { status: "created"; id: string; total: number } | { status: "empty" } | { status: "not_found" };

/**
 * Un solo recordatorio por campaña (la investigación de Meta: uno antes del vencimiento, solo a
 * quien no respondió). Va a quien la recibió, no escribió nada desde entonces, no se dio de baja
 * y no le falló el envío. Es una campaña nueva (misma imagen, oferta y vencimiento) ligada a la
 * original por `originId`; se envía con las mismas tandas.
 */
export const createCampaignReminder = async (input: { sendId: string; message: string; staffId: string; now?: Date }): Promise<ReminderResult> => {
  const now = input.now ?? new Date();
  const send = await prisma.giftSend.findUnique({ where: { id: input.sendId } });
  if (!send || send.kind !== "campana") return { status: "not_found" };
  const originId = send.originId ?? send.id;
  const since = send.startedAt ?? send.createdAt;
  const delivered = await prisma.giftDelivery.findMany({ where: { sendId: send.id, status: "SENT" }, select: { contactId: true, tags: true } });
  const ids = [...new Set(delivered.map((d) => d.contactId))];
  if (!ids.length) return { status: "empty" };
  const [convs, optedOut, already] = await Promise.all([
    conversationsOf(ids),
    prisma.contact.findMany({ where: { id: { in: ids }, OR: [{ marketingOptOutAt: { not: null } }, { blockedAt: { not: null } }] }, select: { id: true } }),
    // Ya se le mandó un recordatorio de esta campaña (otra copia con el mismo origen).
    prisma.giftDelivery.findMany({ where: { send: { originId, id: { not: send.id } }, contactId: { in: ids } }, select: { contactId: true } }),
  ]);
  const replied = new Set(
    (
      await prisma.conversationMessage.findMany({
        where: { conversationId: { in: convs.map((c) => c.id) }, direction: "INBOUND", kind: "message", sentAt: { gte: since } },
        distinct: ["conversationId"],
        select: { conversationId: true },
      })
    ).map((m) => convs.find((c) => c.id === m.conversationId)?.contactId)
  );
  const skip = new Set([...optedOut.map((c) => c.id), ...already.map((d) => d.contactId)]);
  const targets = delivered.filter((d) => !replied.has(d.contactId) && !skip.has(d.contactId));
  if (!targets.length) return { status: "empty" };

  const created = await prisma.$transaction(async (tx) => {
    const g = await tx.giftSend.create({
      data: {
        title: `${send.title} · recordatorio`,
        message: input.message,
        links: [],
        files: [],
        channels: ["whatsapp"],
        channelMode: "first",
        audience: send.audience as object,
        originId,
        status: "SENDING",
        total: targets.length,
        createdById: input.staffId,
        startedAt: now,
        kind: "campana",
        offer: send.offer,
        endsAt: send.endsAt,
        waImageId: send.waImageId,
        waImageUrl: send.waImageUrl,
        waImageMime: send.waImageMime,
        waImageAt: send.waImageAt,
        templateKey: send.templateKey,
      },
      select: { id: true },
    });
    await tx.giftDelivery.createMany({
      data: targets.map((t) => ({ sendId: g.id, contactId: t.contactId, channel: "whatsapp", tags: t.tags as object })),
      skipDuplicates: true,
    });
    return g;
  });
  await writeAuditLog({
    staffUserId: input.staffId,
    action: "GIFT_SEND_CREATED",
    entityType: "GiftSend",
    entityId: created.id,
    changes: { reminderOf: send.id, total: targets.length, kind: "campana" },
  });
  return { status: "created", id: created.id, total: targets.length };
};
