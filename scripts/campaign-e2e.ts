/**
 * Campañas (30-nov), contra neondb_dev, sin WhatsApp de verdad:
 * 1. crear una campaña: quien se dio de baja queda fuera; sale solo por WhatsApp;
 * 2. la tanda manda la imagen, el texto, la plantilla `campana_imagen` y la marca `campana:<id>`;
 * 3. las respuestas que contesta el código: «No me interesa» → baja; una clienta → pasa a Dayana
 *    (una sola vez); una persona nueva → la IA (no lo toma el código).
 *
 *   bun --env-file=.env scripts/campaign-e2e.ts
 */
import { prisma } from "@/lib/db";
import { createGift, previewGift, processGiftBatch } from "@/lib/crm/gifts/send";
import { fillVars } from "@/lib/crm/whatsapp-outbound-plan";
import { sendCampaignTest } from "@/lib/crm/gifts/channels";
import type { GiftAudiencePerson } from "@/lib/crm/gifts/types";
import { defaultWhatsAppAiConfig } from "@/lib/crm/whatsapp-ai-config";
import { answerCampaign } from "@/lib/crm/whatsapp-agent/run";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`La base es ${db}, no /neondb_dev: no corro.`);
  process.exit(1);
}

let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✅" : "❌"} ${label}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failures++;
};

const run = String(Date.now()).slice(-6);
const ids = { contacts: [] as string[], convs: [] as string[], sends: [] as string[], templates: [] as string[] };

const person = (contactId: string, name: string, phone: string, optOut = false): GiftAudiencePerson => ({
  contactId,
  name,
  email: null,
  phoneE164: phone,
  tags: [{ source: "free_event", label: "Webinar", at: new Date().toISOString() }],
  reach: { whatsapp: { ok: true }, email: { ok: false, reason: "no_email" }, sms: { ok: false, reason: "sms_not_ready" } },
  whatsappWindowOpen: true,
  marketingOptOut: optOut,
});

const main = async () => {
  const mk = (n: string, optOut = false) =>
    prisma.contact.create({ data: { phoneE164: `+57300${run}${n}`, firstName: `Prueba ${n}`, marketingOptOutAt: optOut ? new Date() : null } });
  const [a, b, c] = await Promise.all([mk("1"), mk("2", true), mk("3")]);
  ids.contacts.push(a.id, b.id, c.id);

  // 1. Crear: B (baja) no recibe; solo WhatsApp aunque se pidan otros canales.
  const people = [person(a.id, "Ana", a.phoneE164), person(b.id, "Bea", b.phoneE164, true), person(c.id, "Caro", c.phoneE164)];
  const deps = { loadAudience: async () => ({ people, alreadyReceived: 0 }), templateApproved: true, emailReady: false };
  const content = {
    title: `Black Friday e2e ${run}`,
    message: "Hola {nombre}, la promoción de Black Friday vence el 2 de diciembre. ¿Te gustaría agendar una llamada gratis con Dayana?",
    links: [],
    files: [],
    kind: "campana" as const,
    offer: "Promoción de Black Friday en las sesiones 1 a 1; el valor lo da Dayana en la llamada.",
    endsAt: new Date(Date.now() + 2 * 24 * 3600_000).toISOString(),
    image: { id: "dryrun-imagen", url: "https://example.com/bf.jpg", mimeType: "image/jpeg", at: new Date().toISOString() },
  };
  const created = await createGift(
    {
      content,
      filter: { sources: [{ source: "free_event" }] },
      channels: ["whatsapp", "email"],
      mode: "first",
      expect: { people: 2, byChannel: { whatsapp: 2, email: 0, sms: 0 } },
      staffId: (await prisma.staffUser.findFirst({ select: { id: true } }))!.id,
    },
    deps
  );
  check("se crea con 2 personas (la que se dio de baja queda fuera)", created.status === "created" && created.total === 2, created);
  if (created.status !== "created") return;
  ids.sends.push(created.id);
  const row = await prisma.giftSend.findUnique({ where: { id: created.id }, select: { kind: true, channels: true, offer: true, waImageId: true, endsAt: true } });
  check("guarda tipo campaña, solo WhatsApp, oferta, imagen y vencimiento", row?.kind === "campana" && row.channels.join() === "whatsapp" && Boolean(row.offer && row.waImageId && row.endsAt), row);

  // 2. La tanda: imagen + texto + plantilla de campaña + marca campana:<id>.
  const sentCalls: { text: string; source: string; templateKey?: string | null; headerImage?: unknown }[] = [];
  const progress = await processGiftBatch(
    { sendId: created.id, staffId: null },
    {
      ...deps,
      pauseMs: 0,
      template: null,
      sendWhatsApp: (async (input: { text: string; source: string; templateKey?: string | null; headerImage?: unknown }) => {
        sentCalls.push(input);
        return { status: "sent", mode: "text", conversationId: "x", messageId: `m${sentCalls.length}`, body: input.text };
      }) as never,
    }
  );
  check("salen las 2", sentCalls.length === 2 && progress.sent === 2, { progress, n: sentCalls.length });
  check(
    "con la imagen, el texto con el nombre, la plantilla campana_imagen y la marca campana:",
    sentCalls.every((s) => s.source === `campana:${created.id}` && s.templateKey === "campana_imagen" && JSON.stringify(s.headerImage).includes("dryrun-imagen")) &&
      sentCalls.every((s) => /^Hola [^,]+, la promoción/.test(s.text) && /^la promoción/.test((s as { vars?: { mensaje?: string } }).vars?.mensaje ?? "")),
    sentCalls
  );

  // 3. Respuestas: los chats con la campaña y lo que contestaron.
  const config = defaultWhatsAppAiConfig();
  const chat = async (contactId: string, phone: string, reply: string, stage: string | null) => {
    const conv = await prisma.conversation.create({
      data: { channel: "WHATSAPP", externalThreadId: phone.slice(1), metaAccountId: "test-phone-id", contactId, lastInboundAt: new Date() },
    });
    ids.convs.push(conv.id);
    if (stage) await prisma.whatsAppDossier.create({ data: { conversationId: conv.id, stage } }).catch(() => undefined);
    const t0 = new Date(Date.now() - 3600_000);
    const recent = [
      { direction: "OUTBOUND", body: content.message, sentAt: t0, source: `campana:${created.id}` },
      { direction: "INBOUND", body: reply, sentAt: new Date(), source: null },
    ];
    return { conv, recent };
  };
  const sends: { body: string; source?: string | null }[] = [];
  const alerts: unknown[] = [];
  const fakes = {
    send: (async (i: { body: string; source?: string | null }) => {
      sends.push(i);
      return { id: "x" };
    }) as never,
    alert: (async (...args: unknown[]) => void alerts.push(args)) as never,
    ignored: async () => false,
  };

  const optOut = await chat(a.id, a.phoneE164, "No me interesa", "conversando");
  const tookOptOut = await answerCampaign(optOut.conv.id, { externalThreadId: optOut.conv.externalThreadId, contactId: a.id }, optOut.recent, ["No me interesa"], `t-${run}-1`, config, new Date(), fakes);
  const aNow = await prisma.contact.findUnique({ where: { id: a.id }, select: { marketingOptOutAt: true } });
  check("«No me interesa»: baja registrada y se le contesta", tookOptOut && Boolean(aNow?.marketingOptOutAt) && /no te enviaremos más promociones/i.test(sends.at(-1)?.body ?? ""), { tookOptOut, aNow, last: sends.at(-1) });

  const client = await chat(c.id, c.phoneE164, "Agendar llamada", "clienta_pasada");
  const tookClient = await answerCampaign(client.conv.id, { externalThreadId: client.conv.externalThreadId, contactId: c.id }, client.recent, ["Agendar llamada"], `t-${run}-2`, config, new Date(), fakes);
  check("clienta antigua: se le pasa a Dayana con aviso", tookClient && /Dayana/.test(sends.at(-1)?.body ?? "") && alerts.length === 1, { tookClient, last: sends.at(-1), alerts: alerts.length });
  const again = await answerCampaign(
    client.conv.id,
    { externalThreadId: client.conv.externalThreadId, contactId: c.id },
    [...client.recent, { direction: "OUTBOUND", body: sends.at(-1)!.body, sentAt: new Date(), source: `asistente:campana:${created.id}` }, { direction: "INBOUND", body: "gracias", sentAt: new Date(), source: null }],
    ["gracias"],
    `t-${run}-3`,
    config,
    new Date(),
    fakes
  );
  check("una sola vez por campaña: lo siguiente ya es de Dayana", again === false);

  const lead = await chat(b.id, `+57301${run}9`, "Agendar llamada", "conversando");
  const tookLead = await answerCampaign(lead.conv.id, { externalThreadId: lead.conv.externalThreadId, contactId: b.id }, lead.recent, ["Agendar llamada"], `t-${run}-4`, config, new Date(), fakes);
  check("persona nueva que quiere agendar: no la toma el código (la atiende la IA)", tookLead === false);

  // 4. Con la plantilla que eligió la dueña (30-nov): sale a todos como plantilla, {{1}} = el nombre.
  const tplKey = `wa_e2e_bf_${run}`;
  const tpl = await prisma.messageTemplate.create({
    data: {
      key: tplKey,
      title: `e2e_bf_${run}`,
      locale: "es",
      body: "🧡 ¡Hola, *{{1}}*! ¿Cómo estás? Aprovecha los precios de BLACK FRIDAY.",
      metaTemplateName: `e2e_bf_${run}`,
      metaTemplateLang: "es",
      metaApprovalStatus: "APPROVED",
      metaCategory: "MARKETING",
      metaBody: "🧡 ¡Hola, *{{1}}*! ¿Cómo estás? Aprovecha los precios de BLACK FRIDAY.",
      metaVarNames: ["var1"],
    },
  });
  ids.templates.push(tpl.id);
  const people2 = [person(a.id, "Ana López", a.phoneE164), person(c.id, "", c.phoneE164)];
  const deps2 = { loadAudience: async () => ({ people: people2, alreadyReceived: 0 }), templateApproved: true, emailReady: false };
  const content2 = { ...content, title: `Plantilla e2e ${run}`, templateKey: tplKey, message: "🧡 ¡Hola, *{nombre}*! ¿Cómo estás? Aprovecha los precios de BLACK FRIDAY." };
  const preview2 = await previewGift({ filter: { sources: [{ source: "free_event" }] }, channels: ["whatsapp"], mode: "first", message: content2.message, kind: "campana", templateKey: tplKey }, deps2);
  check("vista previa: con la plantilla elegida, todas van por plantilla", preview2.whatsappTemplate === 2 && preview2.people === 2, preview2);
  const created2 = await createGift(
    {
      content: content2,
      filter: { sources: [{ source: "free_event" }] },
      channels: ["whatsapp"],
      mode: "first",
      expect: { people: 2, byChannel: { whatsapp: 2, email: 0, sms: 0 } },
      staffId: (await prisma.staffUser.findFirst({ select: { id: true } }))!.id,
    },
    deps2
  );
  if (created2.status !== "created") {
    check("se crea la campaña con plantilla", false, created2);
    return;
  }
  ids.sends.push(created2.id);
  const row2 = await prisma.giftSend.findUnique({ where: { id: created2.id }, select: { templateKey: true } });
  check("guarda la plantilla elegida", row2?.templateKey === tplKey, row2);
  const calls2: { templateKey?: string | null; alwaysTemplate?: boolean; vars?: Record<string, string>; template?: { key: string } | null; headerImage?: unknown }[] = [];
  await processGiftBatch(
    { sendId: created2.id, staffId: null },
    {
      ...deps2,
      pauseMs: 0,
      sendWhatsApp: (async (input: (typeof calls2)[number]) => {
        calls2.push(input);
        return { status: "sent", mode: "template", conversationId: "x", messageId: `t${calls2.length}`, body: "" };
      }) as never,
    }
  );
  check(
    "sale con esa plantilla, siempre como plantilla, con la imagen",
    calls2.length === 2 &&
      calls2.every((x) => x.templateKey === tplKey && x.alwaysTemplate === true && x.template?.key === tplKey && JSON.stringify(x.headerImage).includes("dryrun-imagen")),
    calls2
  );
  check("{{1}} = el primer nombre del contacto («Prueba 1» → «Prueba»)", calls2.every((x) => x.vars?.var1 === "Prueba"), calls2.map((x) => x.vars));
  const filled = fillVars(tpl.body, { var1: "Ana" });
  check("la copia del chat lleva el nombre en {{1}}", filled.includes("*Ana*") && !filled.includes("{{1}}"), filled);

  // 5. Prueba a un número: misma plantilla e imagen, siempre como plantilla, sin crear la campaña.
  const testCalls: { alwaysTemplate?: boolean; templateKey?: string | null; source?: string; vars?: Record<string, string>; headerImage?: unknown }[] = [];
  const before = await prisma.giftSend.count();
  const test = await sendCampaignTest(
    { content: content2, phoneE164: a.phoneE164, name: "Julian Mendoza", contactId: a.id, staffId: null },
    {
      sendWhatsApp: (async (input: (typeof testCalls)[number]) => {
        testCalls.push(input);
        return { status: "sent", mode: "template", conversationId: "x", messageId: "p1", body: "" };
      }) as never,
    }
  );
  check(
    "prueba: sale con la plantilla elegida, como plantilla, con imagen y nombre, marcada bulk:",
    test.ok &&
      testCalls.length === 1 &&
      testCalls[0].alwaysTemplate === true &&
      testCalls[0].templateKey === tplKey &&
      testCalls[0].source === "bulk:campana-prueba" &&
      testCalls[0].vars?.var1 === "Julian" &&
      JSON.stringify(testCalls[0].headerImage).includes("dryrun-imagen"),
    { test, testCalls }
  );
  check("prueba: no crea ninguna campaña", (await prisma.giftSend.count()) === before);
};

main()
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await prisma.whatsAppAiRun.deleteMany({ where: { conversationId: { in: ids.convs } } }).catch(() => undefined);
    await prisma.conversation.deleteMany({ where: { id: { in: ids.convs } } }).catch(() => undefined);
    await prisma.giftDelivery.deleteMany({ where: { sendId: { in: ids.sends } } }).catch(() => undefined);
    await prisma.giftSend.deleteMany({ where: { id: { in: ids.sends } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { entityId: { in: ids.sends } } }).catch(() => undefined);
    await prisma.contact.deleteMany({ where: { id: { in: ids.contacts } } }).catch(() => undefined);
    await prisma.messageTemplate.deleteMany({ where: { id: { in: ids.templates } } }).catch(() => undefined);
    console.log(failures === 0 ? "\nTodo bien." : `\n${failures} fallaron.`);
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
