/**
 * El envío de un regalo (ver `docs/regalos.md`): vista previa → crear con lo
 * confirmado → lotes que pide la página → terminado o cancelado. Sigue el
 * mismo patrón que la invitación al taller (`workshop-invite.ts`).
 *
 * Nada de aquí importa `next/server`: también corre en el e2e.
 */
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { emailQuotaBlockedUntil } from "@/lib/notifications/email-quota";
import { channelConfigured, smsProviderReady } from "@/lib/notifications/config";

import { writeAuditLog } from "../audit";
import { approvedTemplateFor } from "../whatsapp-templates";
import { loadGiftAudience } from "./audience";
import { planDeliveries, summarizeUnreachable } from "./audience-rules";
import { deliverGift, type ChannelOutcome, type GiftChannelDeps } from "./channels";
import { giftPageUrl, renderGiftMessage } from "./message";
import { signGiftToken } from "./token";
import {
  CAMPAIGN_TEMPLATE_KEY,
  GIFT_CHANNELS,
  GIFT_TEMPLATE_KEY,
  type GiftAudienceFilter,
  type GiftAudiencePerson,
  type GiftChannel,
  type GiftChannelMode,
  type GiftContent,
  type GiftExpect,
  type GiftKind,
  type GiftFile,
  type GiftLink,
  type GiftPreview,
  type GiftProgress,
  type GiftSendStatus,
  type GiftTag,
} from "./types";

export const GIFT_BATCH_SIZE = 10;
/** Una entrega SENDING más vieja que esto se dio por perdida y vuelve a la cola. */
export const GIFT_STALE_SENDING_MS = 5 * 60 * 1000;
const PAUSE_MS = 150;

export type GiftDeps = GiftChannelDeps & {
  now?: () => Date;
  pauseMs?: number;
  /** Pruebas: la audiencia ya resuelta. */
  loadAudience?: typeof loadGiftAudience;
  templateApproved?: boolean;
  /** Pruebas: si el correo tiene credenciales (por defecto, `channelConfigured`). */
  emailReady?: boolean;
};

const zeroByChannel = (): Record<GiftChannel, number> => ({ whatsapp: 0, email: 0, sms: 0 });

/**
 * Sin la plantilla aprobada, quien está fuera de la ventana de 24 h no se
 * alcanza por WhatsApp: así `first` pasa al correo en vez de dejarla sin nada.
 */
export const withTemplateRule = (people: GiftAudiencePerson[], templateApproved: boolean): GiftAudiencePerson[] =>
  templateApproved
    ? people
    : people.map((p) =>
        p.reach.whatsapp.ok && !p.whatsappWindowOpen
          ? { ...p, reach: { ...p.reach, whatsapp: { ok: false, reason: "needs_template" as const } } }
          : p
      );

/** Campaña: quien pidió no recibir promociones no la recibe (30-nov). */
export const withCampaignRule = (people: GiftAudiencePerson[], kind: GiftKind): GiftAudiencePerson[] =>
  kind !== "campana"
    ? people
    : people.map((p) =>
        p.marketingOptOut && p.reach.whatsapp.ok
          ? { ...p, reach: { ...p.reach, whatsapp: { ok: false, reason: "marketing_opt_out" as const } } }
          : p
      );

/** Una campaña sale solo por WhatsApp (imagen + texto; la IA atiende la respuesta). */
export const channelsFor = (kind: GiftKind, channels: GiftChannel[]): GiftChannel[] =>
  kind === "campana" ? ["whatsapp"] : GIFT_CHANNELS.filter((c) => channels.includes(c));

/** Sin clave de correo en el servidor, nadie se alcanza por correo. */
export const withEmailRule = (people: GiftAudiencePerson[], emailReady: boolean): GiftAudiencePerson[] =>
  emailReady
    ? people
    : people.map((p) =>
        p.reach.email.ok ? { ...p, reach: { ...p.reach, email: { ok: false, reason: "channel_off" as const } } } : p
      );

type Planned = {
  people: GiftAudiencePerson[];
  deliveries: { contactId: string; channel: GiftChannel; tags: GiftTag[] }[];
  preview: GiftPreview;
};

const plan = async (
  input: {
    filter: GiftAudienceFilter;
    channels: GiftChannel[];
    mode: GiftChannelMode;
    message: string;
    kind?: GiftKind;
    templateKey?: string | null;
  },
  deps: GiftDeps
): Promise<Planned> => {
  const kind = input.kind ?? "regalo";
  const channels = channelsFor(kind, input.channels);
  // La plantilla que eligió la dueña sale a todos como plantilla (con sus botones).
  const chosenTemplate = kind === "campana" ? (input.templateKey?.trim() || null) : null;
  const templateKey = kind === "campana" ? (chosenTemplate ?? CAMPAIGN_TEMPLATE_KEY) : GIFT_TEMPLATE_KEY;
  const [audience, template, quota] = await Promise.all([
    (deps.loadAudience ?? loadGiftAudience)(input.filter, { channels }),
    deps.templateApproved !== undefined ? Promise.resolve(deps.templateApproved) : approvedTemplateFor(templateKey).then(Boolean),
    emailQuotaBlockedUntil().catch(() => null),
  ]);
  const emailReady = deps.emailReady ?? channelConfigured("EMAIL");
  const people = withEmailRule(withTemplateRule(withCampaignRule(audience.people, kind), template), emailReady);
  const deliveries = planDeliveries(people, channels, input.mode);
  const byChannel = zeroByChannel();
  for (const d of deliveries) byChannel[d.channel] += 1;
  const byId = new Map(people.map((p) => [p.contactId, p]));
  const whatsappTemplate = deliveries.filter(
    (d) => d.channel === "whatsapp" && (Boolean(chosenTemplate) || !byId.get(d.contactId)?.whatsappWindowOpen)
  ).length;
  const unreachable = summarizeUnreachable(people, channels);
  if (audience.alreadyReceived > 0) {
    unreachable.push({ reason: "already_received", label: "Ya lo recibió", count: audience.alreadyReceived });
  }
  const reachedIds = new Set(deliveries.map((d) => d.contactId));
  const sample = people.filter((p) => reachedIds.has(p.contactId)).slice(0, 20);
  return {
    people,
    deliveries,
    preview: {
      people: reachedIds.size,
      byChannel,
      whatsappTemplate,
      templateApproved: template,
      unreachable,
      sample,
      messageExample: renderGiftMessage(input.message, sample[0]?.name ?? null),
      emailQuotaBlockedUntil: quota ? quota.toISOString() : null,
      smsReady: smsProviderReady(),
    },
  };
};

export const previewGift = async (
  input: {
    filter: GiftAudienceFilter;
    channels: GiftChannel[];
    mode: GiftChannelMode;
    message: string;
    kind?: GiftKind;
    templateKey?: string | null;
  },
  deps: GiftDeps = {}
): Promise<GiftPreview> => (await plan(input, deps)).preview;

export const giftExpectMismatch = (expect: GiftExpect, preview: GiftPreview): boolean =>
  expect.people !== preview.people || GIFT_CHANNELS.some((c) => expect.byChannel[c] !== preview.byChannel[c]);

export type CreateGiftResult =
  | { status: "created"; id: string; total: number }
  | { status: "changed"; preview: GiftPreview }
  | { status: "empty" };

/**
 * Crea el envío con lo que la confirmación mostró. Si la audiencia cambió
 * entre medias (alguien se inscribió, se dio de baja…), no crea nada.
 */
export const createGift = async (
  input: {
    content: GiftContent;
    filter: GiftAudienceFilter;
    channels: GiftChannel[];
    mode: GiftChannelMode;
    expect: GiftExpect;
    originId?: string | null;
    staffId: string;
  },
  deps: GiftDeps = {}
): Promise<CreateGiftResult> => {
  const originId = input.originId
    ? ((await prisma.giftSend.findUnique({ where: { id: input.originId }, select: { id: true, originId: true } }))
        ?.originId ?? input.originId)
    : null;
  const filter: GiftAudienceFilter = originId ? { ...input.filter, excludeOriginId: originId } : input.filter;
  const kind = input.content.kind ?? "regalo";
  const planned = await plan(
    { filter, channels: input.channels, mode: input.mode, message: input.content.message, kind, templateKey: input.content.templateKey },
    deps
  );
  if (giftExpectMismatch(input.expect, planned.preview)) return { status: "changed", preview: planned.preview };
  if (!planned.deliveries.length) return { status: "empty" };

  const now = (deps.now ?? (() => new Date()))();
  const send = await prisma.$transaction(async (tx) => {
    const created = await tx.giftSend.create({
      data: {
        title: input.content.title,
        message: input.content.message,
        links: input.content.links as unknown as Prisma.InputJsonValue,
        files: input.content.files as unknown as Prisma.InputJsonValue,
        channels: channelsFor(kind, input.channels),
        channelMode: input.mode,
        kind,
        offer: kind === "campana" ? (input.content.offer?.trim() || null) : null,
        endsAt: kind === "campana" && input.content.endsAt ? new Date(input.content.endsAt) : null,
        waImageId: kind === "campana" ? (input.content.image?.id ?? null) : null,
        waImageUrl: kind === "campana" ? (input.content.image?.url ?? null) : null,
        waImageMime: kind === "campana" ? (input.content.image?.mimeType ?? null) : null,
        waImageAt: kind === "campana" && input.content.image ? new Date(input.content.image.at) : null,
        templateKey: kind === "campana" ? (input.content.templateKey?.trim() || null) : null,
        audience: filter as unknown as Prisma.InputJsonValue,
        originId,
        status: "SENDING",
        total: planned.deliveries.length,
        createdById: input.staffId,
        startedAt: now,
      },
      select: { id: true },
    });
    for (let i = 0; i < planned.deliveries.length; i += 500) {
      await tx.giftDelivery.createMany({
        data: planned.deliveries.slice(i, i + 500).map((d) => ({
          sendId: created.id,
          contactId: d.contactId,
          channel: d.channel,
          tags: d.tags as unknown as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
      });
    }
    return created;
  }, { timeout: 30_000 });

  await writeAuditLog({
    staffUserId: input.staffId,
    action: "GIFT_SEND_CREATED",
    entityType: "GiftSend",
    entityId: send.id,
    changes: {
      title: input.content.title,
      total: planned.deliveries.length,
      people: planned.preview.people,
      byChannel: planned.preview.byChannel,
      files: input.content.files.length,
      links: input.content.links.length,
      originId,
      kind,
      endsAt: input.content.endsAt ?? null,
    },
  });
  return { status: "created", id: send.id, total: planned.deliveries.length };
};

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const progressOf = async (sendId: string, extra: { stalled?: boolean; emailBlockedUntil?: Date | null } = {}): Promise<GiftProgress> => {
  const send = await prisma.giftSend.findUniqueOrThrow({
    where: { id: sendId },
    select: { status: true, total: true, sent: true, failed: true, skipped: true },
  });
  const pending = await prisma.giftDelivery.count({ where: { sendId, status: { in: ["PENDING", "SENDING"] } } });
  return {
    status: send.status as GiftSendStatus,
    total: send.total,
    sent: send.sent,
    failed: send.failed,
    skipped: send.skipped,
    pending,
    stalled: extra.stalled ?? false,
    emailBlockedUntil: extra.emailBlockedUntil ? extra.emailBlockedUntil.toISOString() : null,
  };
};

const finishIfDone = async (sendId: string, staffId: string | null, now: Date): Promise<void> => {
  const open = await prisma.giftDelivery.count({ where: { sendId, status: { in: ["PENDING", "SENDING"] } } });
  if (open > 0) return;
  const done = await prisma.giftSend.updateMany({
    where: { id: sendId, status: "SENDING" },
    data: { status: "DONE", finishedAt: now },
  });
  if (done.count === 1) {
    const s = await prisma.giftSend.findUnique({ where: { id: sendId }, select: { sent: true, failed: true, skipped: true } });
    await writeAuditLog({
      staffUserId: staffId ?? undefined,
      action: "GIFT_SEND_FINISHED",
      entityType: "GiftSend",
      entityId: sendId,
      changes: s ?? {},
    });
  }
};

/**
 * La siguiente tanda. La página la pide hasta que no quede nada; dos pestañas
 * a la vez no mandan nada dos veces (cada entrega se reclama con `updateMany`).
 */
export const processGiftBatch = async (
  input: { sendId: string; staffId: string | null; batchSize?: number },
  deps: GiftDeps = {}
): Promise<GiftProgress> => {
  const now = (deps.now ?? (() => new Date()))();
  const send = await prisma.giftSend.findUnique({
    where: { id: input.sendId },
    select: {
      id: true,
      status: true,
      title: true,
      message: true,
      links: true,
      files: true,
      kind: true,
      offer: true,
      endsAt: true,
      createdAt: true,
      waImageId: true,
      waImageUrl: true,
      waImageMime: true,
      waImageAt: true,
      templateKey: true,
    },
  });
  if (!send) throw new Error("not_found");
  if (send.status !== "SENDING") return progressOf(send.id);

  // Las que quedaron a medias (se cayó la pestaña) vuelven a la cola. Nada se
  // manda dos veces: WhatsApp lleva `clientKey` por entrega.
  await prisma.giftDelivery.updateMany({
    where: { sendId: send.id, status: "SENDING", processedAt: { lt: new Date(now.getTime() - GIFT_STALE_SENDING_MS) } },
    data: { status: "PENDING" },
  });

  const quota = await emailQuotaBlockedUntil(now).catch(() => null);
  const candidates = await prisma.giftDelivery.findMany({
    where: { sendId: send.id, status: "PENDING", ...(quota ? { channel: { not: "email" } } : {}) },
    orderBy: { createdAt: "asc" },
    take: input.batchSize ?? GIFT_BATCH_SIZE,
    select: { id: true, contactId: true, channel: true },
  });

  const content: GiftContent = {
    title: send.title,
    message: send.message,
    links: (send.links as unknown as GiftLink[]) ?? [],
    files: (send.files as unknown as GiftFile[]) ?? [],
    kind: send.kind === "campana" ? "campana" : "regalo",
    offer: send.offer,
    endsAt: send.endsAt?.toISOString() ?? null,
    image: send.waImageId
      ? { id: send.waImageId, url: send.waImageUrl, mimeType: send.waImageMime, at: (send.waImageAt ?? send.createdAt).toISOString() }
      : null,
    templateKey: send.templateKey,
  };
  const attachmentCache = new Map();
  let claimed = 0;
  let quotaHit: Date | null = quota;

  for (const row of candidates) {
    if (row.channel === "email" && quotaHit) continue;
    const claim = await prisma.giftDelivery.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: { status: "SENDING", processedAt: now },
    });
    if (claim.count !== 1) continue;
    claimed += 1;

    const contact = await prisma.contact.findUnique({ where: { id: row.contactId }, select: { firstName: true } });
    const { personFirstName } = await import("@/lib/person-name");
    const raw = contact?.firstName?.trim() ?? "";
    const name = raw && raw.toLowerCase() !== "pendiente" ? personFirstName(raw) : null;
    const pageUrl = giftPageUrl(signGiftToken(send.id, row.contactId));

    const outcome: ChannelOutcome = await deliverGift(
      row.channel as GiftChannel,
      { sendId: send.id, deliveryId: row.id, contactId: row.contactId, name, content, pageUrl, staffId: input.staffId },
      deps,
      attachmentCache
    );

    if (outcome.quota) {
      // La cuota de Resend se agotó: esta vuelve a la cola y el correo se
      // detiene; lo demás sigue.
      await prisma.giftDelivery.update({ where: { id: row.id }, data: { status: "PENDING", processedAt: null } });
      quotaHit = (await emailQuotaBlockedUntil().catch(() => null)) ?? new Date(now.getTime() + 60 * 60 * 1000);
      continue;
    }
    await prisma.giftDelivery.update({
      where: { id: row.id },
      data: {
        status: outcome.status,
        reason: outcome.reason ?? null,
        mode: outcome.mode ?? null,
        recipient: outcome.recipient ?? null,
        providerId: outcome.providerId ?? null,
        error: outcome.error ?? null,
        processedAt: new Date(),
      },
    });
    await prisma.giftSend.update({
      where: { id: send.id },
      data:
        outcome.status === "SENT"
          ? { sent: { increment: 1 } }
          : outcome.status === "FAILED"
            ? { failed: { increment: 1 } }
            : { skipped: { increment: 1 } },
    });
    if (outcome.status === "SENT") await sleep(deps.pauseMs ?? PAUSE_MS);
  }

  if (!quotaHit) await finishIfDone(send.id, input.staffId, now);
  const progress = await progressOf(send.id, { emailBlockedUntil: quotaHit });
  return { ...progress, stalled: claimed === 0 && progress.pending > 0 };
};

export const cancelGift = async (input: { sendId: string; staffId: string }): Promise<void> => {
  const updated = await prisma.giftSend.updateMany({
    where: { id: input.sendId, status: { in: ["PREPARED", "SENDING"] } },
    data: { status: "CANCELLED", finishedAt: new Date() },
  });
  if (updated.count !== 1) return;
  const cancelled = await prisma.giftDelivery.updateMany({
    where: { sendId: input.sendId, status: "PENDING" },
    data: { status: "CANCELLED" },
  });
  await writeAuditLog({
    staffUserId: input.staffId,
    action: "GIFT_SEND_CANCELLED",
    entityType: "GiftSend",
    entityId: input.sendId,
    changes: { cancelled: cancelled.count },
  });
};

export type GiftListRow = {
  id: string;
  title: string;
  status: GiftSendStatus;
  channels: GiftChannel[];
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  opened: number;
  createdAt: string;
  originId: string | null;
  kind: GiftKind;
  /** Campaña: lo que puede decir la asistente y hasta cuándo vale. */
  offer: string | null;
  endsAt: string | null;
};

export const listGifts = async (take = 50): Promise<GiftListRow[]> => {
  const rows = await prisma.giftSend.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true, title: true, status: true, channels: true, total: true, sent: true,
      failed: true, skipped: true, createdAt: true, originId: true, kind: true, offer: true, endsAt: true,
    },
  });
  const opened = rows.length
    ? await prisma.giftDelivery.groupBy({
        by: ["sendId"],
        where: { sendId: { in: rows.map((r) => r.id) }, openedAt: { not: null } },
        _count: { _all: true },
      })
    : [];
  const openedBy = new Map(opened.map((o) => [o.sendId, o._count._all]));
  return rows.map((r) => ({
    ...r,
    status: r.status as GiftSendStatus,
    channels: r.channels as GiftChannel[],
    opened: openedBy.get(r.id) ?? 0,
    createdAt: r.createdAt.toISOString(),
    kind: r.kind === "campana" ? "campana" : "regalo",
    endsAt: r.endsAt?.toISOString() ?? null,
  }));
};

export type GiftDetail = GiftListRow & {
  message: string;
  /** Campaña: la plantilla que eligió la dueña (null: `campana_imagen`). */
  templateKey: string | null;
  links: GiftLink[];
  files: GiftFile[];
  channelMode: GiftChannelMode;
  audience: GiftAudienceFilter;
  finishedAt: string | null;
  deliveries: {
    id: string;
    contactId: string;
    name: string;
    channel: GiftChannel;
    status: string;
    reason: string | null;
    mode: string | null;
    recipient: string | null;
    error: string | null;
    tags: GiftTag[];
    processedAt: string | null;
    openedAt: string | null;
  }[];
};

export const getGift = async (id: string): Promise<GiftDetail | null> => {
  const s = await prisma.giftSend.findUnique({
    where: { id },
    include: {
      deliveries: {
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        take: 1000,
        include: { contact: { select: { firstName: true, lastName: true, displayName: true } } },
      },
    },
  });
  if (!s) return null;
  return {
    id: s.id,
    title: s.title,
    status: s.status as GiftSendStatus,
    channels: s.channels as GiftChannel[],
    total: s.total,
    sent: s.sent,
    failed: s.failed,
    skipped: s.skipped,
    opened: s.deliveries.filter((d) => d.openedAt).length,
    createdAt: s.createdAt.toISOString(),
    originId: s.originId,
    kind: s.kind === "campana" ? "campana" : "regalo",
    offer: s.offer,
    endsAt: s.endsAt?.toISOString() ?? null,
    message: s.message,
    templateKey: s.templateKey,
    links: s.links as unknown as GiftLink[],
    files: s.files as unknown as GiftFile[],
    channelMode: s.channelMode as GiftChannelMode,
    audience: s.audience as unknown as GiftAudienceFilter,
    finishedAt: s.finishedAt?.toISOString() ?? null,
    deliveries: s.deliveries.map((d) => ({
      id: d.id,
      contactId: d.contactId,
      name:
        d.contact.displayName?.trim() ||
        [d.contact.firstName, d.contact.lastName].filter(Boolean).join(" ").trim() ||
        "Sin nombre",
      channel: d.channel as GiftChannel,
      status: d.status,
      reason: d.reason,
      mode: d.mode,
      recipient: d.recipient,
      error: d.error,
      tags: d.tags as unknown as GiftTag[],
      processedAt: d.processedAt?.toISOString() ?? null,
      openedAt: d.openedAt?.toISOString() ?? null,
    })),
  };
};
