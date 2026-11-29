import { prisma } from "@/lib/db";
import { phoneFromWhatsAppId } from "@/lib/phone";

import { freeEventPublicPath } from "../free-event-rules";
import { getOperationalTimezone } from "../operational-timezone";
import { absoluteUrl } from "./community";
import type { EventLinkContext } from "./event-links";

/**
 * Lo que necesita `event-links.ts`: los eventos gratuitos que pueden tener un enlace que dar
 * (el abierto, los que vienen y el de hoy aunque ya se haya cerrado) y en cuáles está
 * inscrita esta persona (por su contacto o, sin él, por su número: quien se inscribe en la
 * web queda como contacto aunque el chat no lo sepa).
 */
export const eventLinkContext = async (input: { contactId: string | null; phone: string | null; now?: Date }): Promise<EventLinkContext> => {
  const now = input.now ?? new Date();
  const [timezone, rows] = await Promise.all([
    getOperationalTimezone().catch(() => "America/Bogota"),
    prisma.freeWebinar.findMany({
      where: {
        status: { in: ["OPEN", "CLOSED", "COMPLETED"] },
        // El de hoy (también ya cerrado) y los que vienen; sin fecha, solo si está abierto.
        OR: [{ startsAt: { gte: new Date(now.getTime() - 36 * 3600_000) } }, { startsAt: null, status: "OPEN" }],
      },
      orderBy: { startsAt: "asc" },
      take: 6,
      select: { id: true, slug: true, eventLabel: true, headline: true, status: true, startsAt: true, startsAtHasTime: true, endedAt: true, meetUrl: true },
    }),
  ]);
  let contactId = input.contactId;
  if (!contactId && input.phone) {
    const phoneE164 = phoneFromWhatsAppId(input.phone)?.phoneE164;
    if (phoneE164) contactId = (await prisma.contact.findUnique({ where: { phoneE164 }, select: { id: true } }))?.id ?? null;
  }
  const registered =
    contactId && rows.length > 0
      ? await prisma.webinarRegistration.findMany({
          where: { contactId, webinarId: { in: rows.map((r) => r.id) } },
          select: { webinarId: true },
        })
      : [];
  return {
    timezone,
    registeredIds: registered.map((r) => r.webinarId),
    events: rows.map((r) => ({
      id: r.id,
      eventLabel: r.eventLabel,
      headline: r.headline,
      status: r.status,
      startsAt: r.startsAt,
      startsAtHasTime: r.startsAtHasTime,
      endedAt: r.endedAt,
      meetUrl: r.meetUrl,
      registerUrl: absoluteUrl(freeEventPublicPath(r)),
    })),
  };
};
