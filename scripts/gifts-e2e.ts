/**
 * Regalos de punta a punta contra `neondb_dev`, con todos los envíos
 * falseados (nunca sale un WhatsApp, correo ni SMS real).
 *
 *   bun --env-file=.env scripts/gifts-e2e.ts
 *
 * Arma un evento gratuito de prueba con cinco inscritas que cubren los casos:
 *   A — teléfono + correo, chat abierto (24 h)  → WhatsApp con texto y archivo
 *   B — sin teléfono real («Pendiente»), correo → correo, sin nombre
 *   C — no quiere WhatsApp, sin correo           → sin canal
 *   D — teléfono sin chat, sin plantilla         → sin canal (necesita plantilla)
 *   E — bloqueada                                 → fuera de la lista
 */
import { randomUUID } from "node:crypto";

import { prisma } from "../lib/db";
import { loadGiftAccess } from "../lib/crm/gifts/access";
import {
  cancelGift,
  createGift,
  getGift,
  previewGift,
  processGiftBatch,
  type GiftDeps,
} from "../lib/crm/gifts/send";
import { signGiftToken } from "../lib/crm/gifts/token";
import type { GiftContent } from "../lib/crm/gifts/types";

const url = process.env.DATABASE_URL ?? "";
if (new URL(url).pathname !== "/neondb_dev") {
  console.error("Esta prueba solo corre contra neondb_dev.");
  process.exit(2);
}

let failures = 0;
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "OK   " : "FALLA"} ${label}`);
  if (!ok) failures += 1;
};

const run = randomUUID().slice(0, 8);
const DOMAIN = "e2e-regalos.test";
const created = { contacts: [] as string[], webinar: "" as string, sends: [] as string[] };

const waCalls: { text: string; to: string | null }[] = [];
const metaCalls: { filename: string }[] = [];
const emailCalls: { to: string | undefined; html?: string; attachments: number; channel: string }[] = [];
let emailQuota = false;

const deps: GiftDeps = {
  templateApproved: false,
  emailReady: true,
  template: null,
  pauseMs: 0,
  sendWhatsApp: async (input) => {
    waCalls.push({ text: input.text, to: input.recipient.phoneE164 });
    return { status: "sent", mode: "text", conversationId: "conv-e2e", messageId: `msg-${waCalls.length}`, body: input.text };
  },
  sendMeta: async (input) => {
    metaCalls.push({ filename: input.attachment?.filename ?? "?" });
    return { messageId: "m", externalMessageId: null, dryRun: true };
  },
  dispatch: async (payload) => {
    if (emailQuota && payload.channel === "EMAIL") {
      return {
        delivery: null as never,
        result: { status: "FAILED", errorMessage: "Resend error: 429 {\"name\":\"daily_quota_exceeded\"}" },
      };
    }
    emailCalls.push({ to: payload.contactId, html: payload.html, attachments: payload.attachments?.length ?? 0, channel: payload.channel });
    return { delivery: null as never, result: { status: "SENT", recipient: `${payload.contactId}@${DOMAIN}`, providerId: "fake" } };
  },
  readBlob: async () => new TextEncoder().encode("%PDF-1.4 e2e").buffer as ArrayBuffer,
};

const content: GiftContent = {
  title: "la grabación del taller",
  message: "Hola {nombre}, gracias por inscribirte. Dayana te comparte este regalo.",
  links: [{ label: "Ver la grabación", url: "https://www.youtube.com/watch?v=e2e" }],
  files: [
    {
      id: "e2e-file",
      kind: "document",
      filename: "guia.pdf",
      mimeType: "application/pdf",
      size: 12,
      blobUrl: "https://e2e.private.blob.vercel-storage.com/gifts/e2e-file.pdf",
    },
  ],
};

const contact = async (data: {
  key: string;
  firstName: string;
  phone?: string;
  email?: string;
  notifyWhatsapp?: boolean;
  blocked?: boolean;
  chatOpen?: boolean;
}) => {
  const c = await prisma.contact.create({
    data: {
      firstName: data.firstName,
      phoneE164: data.phone ?? `+pending:e2e-${run}-${data.key}`,
      email: data.email ?? null,
      notifyWhatsapp: data.notifyWhatsapp ?? true,
      blockedAt: data.blocked ? new Date() : null,
    },
    select: { id: true, phoneE164: true },
  });
  created.contacts.push(c.id);
  if (data.chatOpen && data.phone) {
    await prisma.conversation.create({
      data: {
        channel: "WHATSAPP",
        metaAccountId: "e2e",
        externalThreadId: data.phone.replace(/\D/g, ""),
        contactId: c.id,
        lastInboundAt: new Date(),
        lastMessageAt: new Date(),
      },
    });
  }
  await prisma.webinarRegistration.create({ data: { webinarId: created.webinar, contactId: c.id } });
  return c.id;
};

const main = async () => {
  const staff = await prisma.staffUser.findFirst({ where: { role: "OWNER" }, select: { id: true } });
  if (!staff) throw new Error("No hay una dueña (OWNER) en dev.");

  const webinar = await prisma.freeWebinar.create({
    data: { slug: `e2e-regalos-${run}`, headline: `Evento e2e ${run}`, learnItems: [] },
    select: { id: true },
  });
  created.webinar = webinar.id;

  const n = Date.now().toString().slice(-6);
  const A = await contact({ key: "a", firstName: "Ana", phone: `+57300${n}1`, email: `a-${run}@${DOMAIN}`, chatOpen: true });
  const B = await contact({ key: "b", firstName: "Pendiente", email: `b-${run}@${DOMAIN}` });
  await contact({ key: "c", firstName: "Carla", phone: `+57300${n}3`, notifyWhatsapp: false });
  await contact({ key: "d", firstName: "Diana", phone: `+57300${n}4` });
  const E = await contact({ key: "e", firstName: "Elena", phone: `+57300${n}5`, email: `e-${run}@${DOMAIN}`, blocked: true });

  const filter = { sources: [{ source: "free_event" as const, ids: [webinar.id] }] };
  const channels = ["whatsapp", "email"] as ("whatsapp" | "email")[];

  // 1. Vista previa
  const preview = await previewGift({ filter, channels, mode: "first", message: content.message }, deps);
  check(preview.people === 2, `2 personas alcanzables (hay ${preview.people})`);
  check(preview.byChannel.whatsapp === 1 && preview.byChannel.email === 1, `1 por WhatsApp y 1 por correo (${JSON.stringify(preview.byChannel)})`);
  const reasons = Object.fromEntries(preview.unreachable.map((u) => [u.reason, u.count]));
  check(reasons.opted_out === 1, "C: no quiere WhatsApp y no tiene correo → sin canal");
  check(reasons.needs_template === 1, "D: fuera de 24 h sin plantilla → sin canal");
  check(!preview.sample.some((p) => p.contactId === E), "E (bloqueada) no está en la lista");
  check(preview.sample.find((p) => p.contactId === B)?.name === null, "B («Pendiente») va sin nombre");
  check(preview.sample.every((p) => p.tags.some((t) => t.source === "free_event")), "cada persona lleva la etiqueta del evento");

  // 2. Lo confirmado no cuadra → no se crea nada
  const changed = await createGift(
    { content, filter, channels, mode: "first", expect: { people: 3, byChannel: { whatsapp: 2, email: 1, sms: 0 } }, staffId: staff.id },
    deps
  );
  check(changed.status === "changed", "si la vista previa cambió, no crea el envío (409)");

  // 3. Crear con lo que se vio
  const ok = await createGift(
    { content, filter, channels, mode: "first", expect: { people: preview.people, byChannel: preview.byChannel }, staffId: staff.id },
    deps
  );
  check(ok.status === "created", `crea el envío (${ok.status})`);
  if (ok.status !== "created") throw new Error("no se creó");
  created.sends.push(ok.id);

  // 4. Tandas hasta terminar
  let progress = await processGiftBatch({ sendId: ok.id, staffId: staff.id }, deps);
  for (let i = 0; i < 5 && progress.status === "SENDING"; i++) progress = await processGiftBatch({ sendId: ok.id, staffId: staff.id }, deps);
  check(progress.status === "DONE" && progress.sent === 2, `termina con 2 enviados (${progress.status}, ${progress.sent})`);

  const wa = waCalls[0];
  check(waCalls.length === 1 && Boolean(wa?.text.includes("Hola Ana,")), "WhatsApp a Ana con su nombre");
  check(Boolean(wa?.text.includes("/regalo/")), "el WhatsApp lleva el enlace a su página");
  check(Boolean(wa?.text.includes("https://www.youtube.com/watch?v=e2e")), "el WhatsApp lleva los enlaces");
  check(metaCalls.length === 1 && metaCalls[0].filename === "guia.pdf", "el archivo sale como su propio mensaje dentro de 24 h");
  const mail = emailCalls[0];
  check(emailCalls.length === 1 && mail.to === B, "correo a B");
  check(Boolean(mail?.html?.includes("Ver tu regalo")) && !mail?.html?.includes("Pendiente"), "el correo tiene el botón y no dice «Pendiente»");
  check(mail?.attachments === 1, "el PDF va adjunto al correo (cabe)");

  // 5. Nada se manda dos veces
  await processGiftBatch({ sendId: ok.id, staffId: staff.id }, deps);
  check(waCalls.length === 1 && emailCalls.length === 1, "otra tanda no vuelve a enviar");

  // 6. La página del regalo
  const access = await loadGiftAccess(signGiftToken(ok.id, A));
  check(access?.content.title === content.title && access.files.length === 1, "la página abre con el regalo de Ana");
  check((await loadGiftAccess(signGiftToken(ok.id, E))) === null, "la página no abre para quien no lo recibió");
  check((await loadGiftAccess(`${signGiftToken(ok.id, A)}x`)) === null, "un token alterado no abre nada");

  // 7. «Enviar a las nuevas»: quien ya lo recibió queda fuera
  const again = await previewGift(
    { filter: { ...filter, excludeOriginId: ok.id }, channels, mode: "first", message: content.message },
    deps
  );
  check(again.people === 0 && again.unreachable.some((u) => u.reason === "already_received" && u.count === 2), "la copia excluye a las 2 que ya lo recibieron");

  // 8. Cuota de correo agotada: la entrega vuelve a la cola y el lote lo dice
  await prisma.webinarRegistration.deleteMany({ where: { webinarId: webinar.id, contactId: { not: B } } });
  const p2 = await previewGift({ filter, channels: ["email"], mode: "first", message: content.message }, deps);
  const second = await createGift(
    { content, filter, channels: ["email"], mode: "first", expect: { people: p2.people, byChannel: p2.byChannel }, staffId: staff.id },
    deps
  );
  if (second.status === "created") {
    created.sends.push(second.id);
    emailQuota = true;
    const pq = await processGiftBatch({ sendId: second.id, staffId: staff.id }, deps);
    const row = await prisma.giftDelivery.findFirst({ where: { sendId: second.id }, select: { status: true } });
    check(row?.status === "PENDING" && pq.status === "SENDING", "con la cuota agotada el correo queda pendiente, no fallido");
    await cancelGift({ sendId: second.id, staffId: staff.id });
    const cancelled = await getGift(second.id);
    check(cancelled?.status === "CANCELLED" && cancelled.deliveries[0]?.status === "CANCELLED", "cancelar detiene lo que falta");
  } else {
    check(false, `segundo envío creado (${second.status})`);
  }
};

main()
  .catch((e) => {
    console.error(e);
    failures += 1;
  })
  .finally(async () => {
    await prisma.giftSend.deleteMany({ where: { id: { in: created.sends } } }).catch(() => undefined);
    await prisma.conversation.deleteMany({ where: { contactId: { in: created.contacts } } }).catch(() => undefined);
    await prisma.contact.deleteMany({ where: { id: { in: created.contacts } } }).catch(() => undefined);
    if (created.webinar) await prisma.freeWebinar.delete({ where: { id: created.webinar } }).catch(() => undefined);
    await prisma.$disconnect();
    console.log(failures ? `\n${failures} fallo(s)` : "\nTodo bien");
    process.exit(failures ? 1 : 0);
  });
