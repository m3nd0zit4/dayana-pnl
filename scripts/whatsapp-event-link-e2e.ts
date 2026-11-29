/**
 * Enlaces de los eventos gratuitos (dueña, 29-nov), contra neondb_dev: lo que lee la base
 * (`event-links-store.ts`) y lo que decide el código con eso (`event-links.ts`,
 * `quick-intents.ts`). Sin modelo ni envíos.
 *
 * Crea dos eventos de prueba en 2031 (para no cruzarse con los copiados de producción), un
 * contacto y una inscripción, y los borra al terminar.
 *
 *   bun --env-file=.env scripts/whatsapp-event-link-e2e.ts
 */
import { prisma } from "@/lib/db";
import { eventLinkContext } from "@/lib/crm/whatsapp-agent/event-links-store";
import { pickEventLink } from "@/lib/crm/whatsapp-agent/event-links";
import { quickIntentFor } from "@/lib/crm/whatsapp-agent/quick-intents";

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

const tag = `e2e-evento-${Date.now()}`;
const phone = `5730099${String(Date.now()).slice(-5)}`;
const ids: { events: string[]; contact: string | null } = { events: [], contact: null };

const main = async () => {
  // Domingo 14-sep-2031, 8:30 a. m. en Colombia, ya cerrado; y el siguiente, abierto, sin sala.
  const today = await prisma.freeWebinar.create({
    data: {
      slug: `${tag}-hoy`,
      status: "COMPLETED",
      isActive: false,
      headline: "Webinar Gratuito",
      eventLabel: "Webinar Gratuito",
      learnItems: [],
      startsAt: new Date("2031-09-14T13:30:00Z"),
      startsAtHasTime: true,
      endedAt: new Date("2031-09-14T16:45:00Z"),
      meetUrl: "https://meet.google.com/e2e-hoy-sala",
    },
  });
  const next = await prisma.freeWebinar.create({
    data: {
      slug: `${tag}-domingo`,
      status: "OPEN",
      isActive: true,
      headline: "Sana tu historia",
      eventLabel: "Webinar Gratuito",
      learnItems: [],
      startsAt: new Date("2031-09-21T13:30:00Z"),
      startsAtHasTime: true,
    },
  });
  ids.events.push(today.id, next.id);
  const contact = await prisma.contact.create({ data: { phoneE164: `+${phone}`, firstName: "Prueba Evento" } });
  ids.contact = contact.id;

  // 1. El día del evento (1:30 p. m., ya cerrado): el Meet, por el número aunque el chat no tenga contacto.
  const afternoon = new Date("2031-09-14T18:30:00Z");
  const ctxDay = await eventLinkContext({ contactId: null, phone, now: afternoon });
  check("lee los dos eventos de prueba", ctxDay.events.some((e) => e.id === today.id) && ctxDay.events.some((e) => e.id === next.id), ctxDay.events.map((e) => e.id));
  const dayLink = pickEventLink(ctxDay, afternoon);
  check("el día del evento: el Meet aunque ya se cerró", dayLink?.kind === "meet" && dayLink.url === "https://meet.google.com/e2e-hoy-sala", dayLink);
  const quick = quickIntentFor({
    recent: [{ direction: "INBOUND", body: "Hola Dayana mándame el link", sentAt: afternoon }],
    triggerMessageId: "e2e",
    community: null,
    events: ctxDay,
    now: afternoon,
  });
  check("«mándame el link» el día del evento: lo contesta el código", quick?.kind === "event_link" && quick.link === "https://meet.google.com/e2e-hoy-sala", quick);

  // 2. Al otro día: la página para inscribirse al próximo, con su dominio.
  const tomorrow = new Date("2031-09-15T15:00:00Z");
  const ctxNext = await eventLinkContext({ contactId: null, phone, now: tomorrow });
  const reg = pickEventLink(ctxNext, tomorrow);
  check(
    "al otro día: la página de inscripción del próximo",
    reg?.kind === "register" && /^https?:\/\/.+\/eventos-gratuitos\/e2e-evento-\d+-domingo$/.test(reg.url),
    reg
  );
  check(
    "«mándame el link» a secas otro día: no lo toma el código",
    quickIntentFor({ recent: [{ direction: "INBOUND", body: "Mándame el link", sentAt: tomorrow }], triggerMessageId: "e2e", community: null, events: ctxNext, now: tomorrow }) === null
  );

  // 3. Se inscribe (por el número): ya no le toca la página; sin sala todavía, nada.
  await prisma.webinarRegistration.create({ data: { webinarId: next.id, contactId: contact.id } });
  const ctxReg = await eventLinkContext({ contactId: null, phone, now: tomorrow });
  check("encuentra la inscripción por el número", ctxReg.registeredIds.includes(next.id), ctxReg.registeredIds);
  check("inscrita y sin sala: ningún enlace", pickEventLink(ctxReg, tomorrow) === null, pickEventLink(ctxReg, tomorrow));

  // 4. Ponen la sala: el Meet, con el contacto del chat.
  await prisma.freeWebinar.update({ where: { id: next.id }, data: { meetUrl: "https://meet.google.com/e2e-domingo" } });
  const ctxMeet = await eventLinkContext({ contactId: contact.id, phone: null, now: tomorrow });
  const meet = pickEventLink(ctxMeet, tomorrow);
  check("inscrita y con sala: el Meet («guárdalo para ese día»)", meet?.kind === "meet" && meet.url === "https://meet.google.com/e2e-domingo" && meet.reply.includes("Guárdalo"), meet);
};

main()
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    if (ids.contact) await prisma.webinarRegistration.deleteMany({ where: { contactId: ids.contact } }).catch(() => undefined);
    if (ids.events.length) await prisma.freeWebinar.deleteMany({ where: { id: { in: ids.events } } }).catch(() => undefined);
    if (ids.contact) await prisma.contact.delete({ where: { id: ids.contact } }).catch(() => undefined);
    console.log(failures === 0 ? "\nTodo bien." : `\n${failures} fallaron.`);
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
