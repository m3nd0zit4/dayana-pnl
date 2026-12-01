/**
 * ¿Sigue en pie la llamada? (30-nov), contra neondb_dev, con el modelo falso:
 * 1. chat sin cambios → se avisa sin preguntarle al modelo;
 * 2. la persona dijo que no puede → no se avisa (reglas, sin modelo);
 * 3. Dayana ofreció reagendar → lo revisa el modelo; lo revisado queda en la cita y no se
 *    vuelve a preguntar mientras nadie escriba; un mensaje nuevo lo revisa otra vez;
 * 4. la puerta única (`proactiveGate` con `appointment`) frena el recordatorio.
 *
 *   bun --env-file=.env scripts/call-chat-check-e2e.ts
 */
import { prisma } from "@/lib/db";
import { callStillOn } from "@/lib/crm/whatsapp-agent/call-chat-check";
import { proactiveGate } from "@/lib/crm/whatsapp-agent/send-policy";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`La base es ${db}, no /neondb_dev: no corro.`);
  process.exit(1);
}
process.env.E2E_IGNORE_DAY_HOURS = "1";
let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✅" : "❌"} ${label}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failures++;
};
const run = String(Date.now()).slice(-7);
const convIds: string[] = [];

const main = async () => {
  const booked = new Date(Date.now() - 6 * 3600_000);
  const startsAt = new Date(Date.now() + 2 * 3600_000);
  const mk = async (suffix: string) => {
    const conv = await prisma.conversation.create({ data: { channel: "WHATSAPP", externalThreadId: `5730${run}${suffix}`, metaAccountId: "test-phone-id" } });
    convIds.push(conv.id);
    const appt = await prisma.calendarAppointment.create({
      data: { conversationId: conv.id, eventId: `e2e-${run}-${suffix}`, title: "Llamada gratis", startsAt, endsAt: new Date(startsAt.getTime() + 15 * 60_000), createdAt: booked },
    });
    return { conv, appt };
  };
  const msg = (conversationId: string, direction: "INBOUND" | "OUTBOUND", body: string, minutesAfter: number, extra: Record<string, unknown> = {}) =>
    prisma.conversationMessage.create({ data: { conversationId, direction, body, kind: "message", sentAt: new Date(booked.getTime() + minutesAfter * 60_000), ...extra } });
  let calls = 0;
  const fake = (estado: string) => ({ run: async () => (calls++, `{"estado": "${estado}", "motivo": "prueba"}`) });

  // 1. Sin cambios.
  const a = await mk("1");
  await msg(a.conv.id, "INBOUND", "Ok gracias", 2);
  await msg(a.conv.id, "OUTBOUND", "Hola 🙏 Te recuerdo…", 60, { isAutoReply: true, source: "recordatorio:1h:x" });
  const r1 = await callStillOn({ appointmentId: a.appt.id, conversationId: a.conv.id, since: booked, whenLabel: "hoy" }, fake("cancelada"));
  check("chat sin cambios: se avisa y no se le pregunta al modelo", r1.on && calls === 0, { r1, calls });

  // 2. La persona dijo que no puede (Jamilton).
  const b = await mk("2");
  await msg(b.conv.id, "INBOUND", "A esa hora voy a estar ocupado, puede ser para otra ocasión", 30);
  const r2 = await callStillOn({ appointmentId: b.appt.id, conversationId: b.conv.id, since: booked, whenLabel: "hoy" }, fake("en_pie"));
  check("dijo que no puede: no se avisa (por reglas, sin modelo)", !r2.on && calls === 0, { r2, calls });

  // 3. Dayana ofreció reagendar: el modelo decide, y queda guardado.
  const c = await mk("3");
  await msg(c.conv.id, "INBOUND", "estoy en la calle, salí tarde", 30);
  await msg(c.conv.id, "OUTBOUND", "Si no alcanzas a llegar me dices y podemos reagendar", 32);
  const r3 = await callStillOn({ appointmentId: c.appt.id, conversationId: c.conv.id, since: booked, whenLabel: "hoy" }, fake("cancelada"));
  const stored = await prisma.calendarAppointment.findUnique({ where: { id: c.appt.id }, select: { chatCheckKey: true, chatCheckVerdict: true } });
  check("chat cambió: lo revisa el modelo y guarda el estado", !r3.on && calls === 1 && stored?.chatCheckVerdict === "cancelada" && Boolean(stored.chatCheckKey), { r3, calls, stored });
  const r3b = await callStillOn({ appointmentId: c.appt.id, conversationId: c.conv.id, since: booked, whenLabel: "hoy" }, fake("en_pie"));
  check("sin mensajes nuevos no se vuelve a preguntar", !r3b.on && calls === 1, { r3b, calls });
  await msg(c.conv.id, "INBOUND", "ya llegué, ya puedo", 40);
  const r3c = await callStillOn({ appointmentId: c.appt.id, conversationId: c.conv.id, since: booked, whenLabel: "hoy" }, fake("en_pie"));
  check("un mensaje nuevo lo revisa otra vez", r3c.on && calls === 2, { r3c, calls });

  // 4. La puerta única frena el recordatorio de la cita cancelada.
  const gate = await proactiveGate({ conversationId: b.conv.id, kind: "reminder_1h", personTz: "America/Bogota", appointment: { id: b.appt.id, since: booked, startsAt } });
  check("la puerta frena el recordatorio de 1 h", gate.action === "skip", gate);
  const gateOk = await proactiveGate({ conversationId: a.conv.id, kind: "reminder_1h", personTz: "America/Bogota", appointment: { id: a.appt.id, since: booked, startsAt } });
  check("y deja pasar el de la cita sin cambios", gateOk.action === "send", gateOk);
};

main()
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await prisma.calendarAppointment.deleteMany({ where: { conversationId: { in: convIds } } }).catch(() => undefined);
    await prisma.conversation.deleteMany({ where: { id: { in: convIds } } }).catch(() => undefined);
    console.log(failures === 0 ? "\nTodo bien." : `\n${failures} fallaron.`);
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
