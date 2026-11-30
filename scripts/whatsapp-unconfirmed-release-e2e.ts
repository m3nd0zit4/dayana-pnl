/**
 * La llamada gratis sin confirmar (dueña, 30-nov), contra neondb_dev: `releaseUnconfirmedCalls`
 * con el calendario y el envío falsos.
 *
 *   bun --env-file=.env scripts/whatsapp-unconfirmed-release-e2e.ts
 *
 * Arma tres chats con su llamada gratis agendada por la IA a las 3:00 p. m. (2031, para no
 * cruzarse con nada real), el recordatorio de 24 h ya enviado, y corre el reloj a las 1:00 p. m.:
 * A no contestó (dentro de las 24 h) → se libera y recibe la comunidad; B contestó «Si gracias»
 * → sigue; C no contestó pero su último mensaje es de hace más de 24 h y la plantilla no está
 * aprobada → sigue (no se borra sin poder avisarle). Borra todo al terminar.
 */
import { prisma } from "@/lib/db";
import { defaultWhatsAppAiConfig } from "@/lib/crm/whatsapp-ai-config";
import { releaseUnconfirmedCalls } from "@/lib/crm/whatsapp-agent/unconfirmed-release";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`La base es ${db}, no /neondb_dev: no corro.`);
  process.exit(1);
}

let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✅" : "❌"} ${label}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures++;
};

const run = String(Date.now()).slice(-6);
const starts = new Date("2031-10-07T20:00:00Z"); // 3:00 p. m. en Colombia
const now = new Date("2031-10-07T18:00:00Z"); // 1:00 p. m.: faltan 2 h
const reminderAt = new Date("2031-10-06T20:00:00Z");
const h = (hours: number) => new Date(now.getTime() - hours * 3600_000);
const convIds: string[] = [];
const eventIds: string[] = [];

const chat = async (suffix: string, opts: { lastInbound: Date; replied?: boolean }) => {
  const thread = `5730088${run}${suffix}`;
  const conv = await prisma.conversation.create({
    data: { channel: "WHATSAPP", externalThreadId: thread, metaAccountId: "test-phone-id", participantName: `Prueba ${suffix}`, lastInboundAt: opts.replied ? h(1) : opts.lastInbound },
  });
  convIds.push(conv.id);
  const msg = (direction: "INBOUND" | "OUTBOUND", body: string, at: Date, extra: { ai?: boolean; source?: string } = {}) =>
    prisma.conversationMessage.create({
      data: { conversationId: conv.id, direction, kind: "message", body, sentAt: at, isAutoReply: Boolean(extra.ai), source: extra.source ?? null, status: direction === "INBOUND" ? "RECEIVED" : "SENT" },
    });
  await msg("INBOUND", "Lunes a las 3", opts.lastInbound);
  await msg("OUTBOUND", "Listo. Tu llamada gratis con Dayana quedó para el martes, 7 de octubre, 3:00 p. m.", new Date(opts.lastInbound.getTime() + 60_000), { ai: true });
  await msg("OUTBOUND", "Hola 🙏 Te recuerdo tu llamada gratis con Dayana mañana… Responde SÍ para confirmar o escríbeme si necesitas cambiarla.", reminderAt, {
    ai: true,
    source: `recordatorio:e2e-${run}-${suffix}`,
  });
  if (opts.replied) await msg("INBOUND", "Si gracias", h(1));
  const eventId = `e2e-${run}-${suffix}`;
  eventIds.push(eventId);
  await prisma.calendarAppointment.create({
    data: {
      eventId,
      startsAt: starts,
      endsAt: new Date(starts.getTime() + 15 * 60_000),
      title: `Llamada gratis Prueba ${suffix}`,
      status: "active",
      phone: thread,
      name: `Prueba ${suffix}`,
      conversationId: conv.id,
      reminderSentAt: reminderAt,
    },
  });
  await prisma.whatsAppBooking.create({
    data: {
      conversationId: conv.id,
      phone: thread,
      name: `Prueba ${suffix}`,
      service: "Consulta gratis 15 min",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + 15 * 60_000),
      googleAccountId: "e2e-account",
      calendarEventId: eventId,
    },
  });
  return { convId: conv.id, eventId };
};

const main = async () => {
  const a = await chat("A", { lastInbound: h(23) });
  const b = await chat("B", { lastInbound: h(23), replied: true });
  const c = await chat("C", { lastInbound: h(30) });

  const deleted: string[] = [];
  const sent: { text: string; source: string; template: unknown }[] = [];
  const config = defaultWhatsAppAiConfig();
  const result = await releaseUnconfirmedCalls(config, now, {
    deleteCalendarEvent: async (bk) => {
      deleted.push(bk.calendarEventId);
    },
    send: (async (input: { text: string; source: string; template?: unknown }) => {
      sent.push({ text: input.text, source: input.source, template: input.template ?? null });
      return { status: "sent", mode: "text", conversationId: "x", messageId: "x", body: input.text };
    }) as never,
  });

  check("A: se borró su evento del calendario", deleted.includes(a.eventId), deleted);
  check("B (contestó «Si gracias») y C (sin plantilla): sus eventos siguen", !deleted.includes(b.eventId) && !deleted.includes(c.eventId), deleted);
  const apptA = await prisma.calendarAppointment.findUnique({ where: { eventId: a.eventId }, select: { status: true } });
  const bookingA = await prisma.whatsAppBooking.findFirst({ where: { calendarEventId: a.eventId }, select: { status: true } });
  check("A: la cita queda cancelada y la reserva también", apptA?.status === "cancelled" && bookingA?.status === "CANCELLED", { apptA, bookingA });
  const apptB = await prisma.calendarAppointment.findUnique({ where: { eventId: b.eventId }, select: { status: true } });
  const apptC = await prisma.calendarAppointment.findUnique({ where: { eventId: c.eventId }, select: { status: true } });
  check("B y C: siguen activas", apptB?.status === "active" && apptC?.status === "active", { apptB, apptC });
  check("A: un solo aviso", sent.length === 1, sent.map((s) => s.source));
  const text = sent[0]?.text ?? "";
  check("el aviso dice que no se realizará, la hora en Colombia y cómo pedir otra", /no se realizar[aá]/.test(text) && text.includes("3:00") && /agendar otra llamada/.test(text), text);
  check("el aviso lleva la comunidad", text.includes(config.community.url), text);
  check("A: se reclamó una sola vez (otra pasada no repite)", (await releaseUnconfirmedCalls(config, now, { deleteCalendarEvent: async () => undefined, send: (async () => ({ status: "sent" })) as never })).released === 0);
  check("resultado", result.released === 1 && result.blocked === 1 && result.kept >= 1, result);
};

main()
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await prisma.whatsAppBooking.deleteMany({ where: { calendarEventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.calendarAppointment.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.conversation.deleteMany({ where: { id: { in: convIds } } }).catch(() => undefined);
    console.log(failures === 0 ? "\nTodo bien." : `\n${failures} fallaron.`);
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
