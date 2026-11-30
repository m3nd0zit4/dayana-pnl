import { prisma } from "@/lib/db";
import { phoneHash } from "@/lib/crm/whatsapp-ignored-numbers";
import { smsProviderReady } from "@/lib/notifications/config";
import { personFirstName } from "@/lib/person-name";
import { whatsAppIdVariants } from "@/lib/whatsapp-contact";

import { isRealPhone, mergeTags, reachability } from "./audience-rules";
import type {
  GiftAudienceFilter,
  GiftAudienceOptions,
  GiftAudiencePerson,
  GiftChannel,
  GiftSource,
  GiftTag,
} from "./types";

/**
 * Audiencia unificada de «Regalos» (ver `docs/regalos.md`): junta a quien se
 * registró en la plataforma por cualquiera de sus orígenes y resuelve, por
 * persona, a qué canales se le puede escribir. Solo lecturas, en lotes (sin
 * N+1). Sin `next/server` en su grafo: también corre en scripts.
 *
 * Fechas: `from` / `to` son días (yyyy-mm-dd) en la hora de Colombia
 * (America/Bogota, UTC-5 fijo, sin horario de verano), inclusivos.
 */

const DEFAULT_LIMIT = 5000;
const CHUNK = 1000;
const WINDOW_MS = 24 * 3600_000;
const OPERATIONAL_TZ = "America/Bogota";
const PERSONAL_CATEGORIES = new Set(["personal", "negocio", "equipo"]);

type Row = { contactId: string; tag: GiftTag };

const chunks = <T>(items: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const shortDate = (d: Date | null | undefined): string | null =>
  d ? new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: OPERATIONAL_TZ }).format(d) : null;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Rango [desde, hasta] en instantes (hora de Colombia, inclusivo). */
const dayRange = (from?: string, to?: string): { from: Date | null; to: Date | null } => {
  const start = from && DAY.test(from) ? new Date(`${from}T00:00:00.000-05:00`) : null;
  const end = to && DAY.test(to) ? new Date(`${to}T23:59:59.999-05:00`) : null;
  return {
    from: start && !Number.isNaN(start.getTime()) ? start : null,
    to: end && !Number.isNaN(end.getTime()) ? end : null,
  };
};

const withTitle = (title: string, dateLabel: string | null): string => (dateLabel ? `${title} (${dateLabel})` : title);

type EditionInfo = { id: string; title: string; dateLabel: string | null; startsAt: Date | null; legacyProductId: string | null };

const editionLabel = (e: EditionInfo): string => withTitle(e.title, e.dateLabel ?? shortDate(e.startsAt));

/**
 * Inscripciones (ACTIVE/COMPLETED) a ediciones de taller: por `workshopEditionId`
 * y por el producto heredado de la edición (`legacyProductId`) solo cuando ese
 * producto pertenece a UNA sola edición (si lo comparten varias, no se sabe a
 * cuál iba cada inscripción).
 */
const workshopEnrollments = async (
  ids: string[] | null
): Promise<{ contactId: string; edition: EditionInfo; at: Date }[]> => {
  const editions: EditionInfo[] = await prisma.workshopEdition.findMany({
    select: { id: true, title: true, dateLabel: true, startsAt: true, legacyProductId: true },
  });
  const byId = new Map(editions.map((e) => [e.id, e]));
  const legacyCount = new Map<string, number>();
  for (const e of editions) if (e.legacyProductId) legacyCount.set(e.legacyProductId, (legacyCount.get(e.legacyProductId) ?? 0) + 1);
  const legacyOwner = new Map<string, EditionInfo>();
  for (const e of editions) {
    if (e.legacyProductId && legacyCount.get(e.legacyProductId) === 1 && (!ids || ids.includes(e.id))) {
      legacyOwner.set(e.legacyProductId, e);
    }
  }

  const rows = await prisma.enrollment.findMany({
    where: {
      status: { in: ["ACTIVE", "COMPLETED"] },
      OR: [
        { workshopEditionId: ids ? { in: ids } : { not: null } },
        ...(legacyOwner.size ? [{ workshopEditionId: null, productId: { in: [...legacyOwner.keys()] } }] : []),
      ],
    },
    select: { contactId: true, workshopEditionId: true, productId: true, paidAt: true, createdAt: true },
  });
  const out: { contactId: string; edition: EditionInfo; at: Date }[] = [];
  for (const r of rows) {
    const edition = (r.workshopEditionId ? byId.get(r.workshopEditionId) : null) ?? legacyOwner.get(r.productId) ?? null;
    if (edition) out.push({ contactId: r.contactId, edition, at: r.paidAt ?? r.createdAt });
  }
  return out;
};

const workshopInterests = async (ids: string[] | null) =>
  prisma.workshopInterest.findMany({
    where: { ...(ids ? { editionId: { in: ids } } : {}), conversation: { contactId: { not: null } } },
    select: {
      firstAskedAt: true,
      edition: { select: { id: true, title: true, dateLabel: true, startsAt: true, legacyProductId: true } },
      conversation: { select: { contactId: true } },
    },
  });

const freeEventRegistrations = async (ids: string[] | null) =>
  prisma.webinarRegistration.findMany({
    where: ids ? { webinarId: { in: ids } } : {},
    select: {
      contactId: true,
      createdAt: true,
      webinar: { select: { id: true, headline: true, eventLabel: true, startsAt: true } },
    },
  });

const collectRows = async (filter: GiftAudienceFilter): Promise<Row[]> => {
  // Varias entradas del mismo origen se juntan; basta una sin ids para que sea «todos».
  const wanted = new Map<GiftSource, string[] | null>();
  for (const s of filter.sources) {
    const ids = s.ids && s.ids.length ? s.ids : null;
    if (!wanted.has(s.source)) wanted.set(s.source, ids);
    else {
      const prev = wanted.get(s.source)!;
      wanted.set(s.source, prev && ids ? [...new Set([...prev, ...ids])] : null);
    }
  }
  const range = dayRange(filter.from, filter.to);
  const inRange = (d: Date): boolean => (!range.from || d >= range.from) && (!range.to || d <= range.to);
  const rows: Row[] = [];
  const push = (contactId: string | null | undefined, tag: Omit<GiftTag, "at">, at: Date) => {
    if (contactId && inRange(at)) rows.push({ contactId, tag: { ...tag, at: at.toISOString() } });
  };

  const jobs: Promise<void>[] = [];
  if (wanted.has("workshop")) {
    jobs.push(
      workshopEnrollments(wanted.get("workshop")!).then((list) => {
        for (const r of list) push(r.contactId, { source: "workshop", id: r.edition.id, label: editionLabel(r.edition) }, r.at);
      })
    );
  }
  if (wanted.has("workshop_interest")) {
    jobs.push(
      workshopInterests(wanted.get("workshop_interest")!).then((list) => {
        for (const r of list) {
          push(r.conversation.contactId, { source: "workshop_interest", id: r.edition.id, label: editionLabel(r.edition) }, r.firstAskedAt);
        }
      })
    );
  }
  if (wanted.has("free_event")) {
    jobs.push(
      freeEventRegistrations(wanted.get("free_event")!).then((list) => {
        for (const r of list) {
          const title = r.webinar.headline || r.webinar.eventLabel;
          push(r.contactId, { source: "free_event", id: r.webinar.id, label: withTitle(title, shortDate(r.webinar.startsAt)) }, r.createdAt);
        }
      })
    );
  }
  if (wanted.has("diagnostic")) {
    jobs.push(
      prisma.diagnostic
        .findMany({ where: { contactId: { not: null }, completedAt: { not: null } }, select: { contactId: true, completedAt: true, profile: true } })
        .then((list) => {
          for (const r of list) {
            const profile = r.profile ? ` · ${r.profile.toLowerCase().replace(/_/g, " ")}` : "";
            if (r.completedAt) push(r.contactId, { source: "diagnostic", label: `Diagnóstico${profile}` }, r.completedAt);
          }
        })
    );
  }
  if (wanted.has("magnet")) {
    const ids = wanted.get("magnet")!;
    jobs.push(
      prisma.magnetClaim
        .findMany({
          where: ids ? { magnetId: { in: ids } } : {},
          select: { contactId: true, createdAt: true, magnet: { select: { id: true, title: true, label: true } } },
        })
        .then((list) => {
          for (const r of list) push(r.contactId, { source: "magnet", id: r.magnet.id, label: r.magnet.title || r.magnet.label }, r.createdAt);
        })
    );
  }
  if (wanted.has("payment")) {
    const ids = wanted.get("payment")!;
    jobs.push(
      prisma.payment
        .findMany({
          where: { status: "APPROVED", ...(ids ? { enrollment: { productId: { in: ids } } } : {}) },
          select: {
            paidAt: true,
            createdAt: true,
            enrollment: { select: { contactId: true, productId: true, product: { select: { title: true } } } },
          },
        })
        .then((list) => {
          for (const r of list) {
            push(r.enrollment.contactId, { source: "payment", id: r.enrollment.productId, label: r.enrollment.product.title }, r.paidAt ?? r.createdAt);
          }
        })
    );
  }
  await Promise.all(jobs);
  return rows;
};

type ContactRow = {
  id: string;
  firstName: string;
  email: string | null;
  phoneE164: string;
  notifyEmail: boolean;
  notifySms: boolean;
  notifyWhatsapp: boolean;
  marketingOptOutAt: Date | null;
};

const loadContacts = async (ids: string[]): Promise<ContactRow[]> => {
  const out: ContactRow[] = [];
  for (const part of chunks(ids)) {
    out.push(
      ...(await prisma.contact.findMany({
        where: { id: { in: part }, blockedAt: null },
        select: {
          id: true,
          firstName: true,
          email: true,
          phoneE164: true,
          notifyEmail: true,
          notifySms: true,
          notifyWhatsapp: true,
          marketingOptOutAt: true,
        },
      }))
    );
  }
  return out;
};

/** Contactos que ya recibieron (SENT) un regalo con ese origen: el envío `X` o cualquier copia suya. */
const alreadyReceivedIds = async (originId: string, ids: string[]): Promise<Set<string>> => {
  const got = new Set<string>();
  for (const part of chunks(ids)) {
    const rows = await prisma.giftDelivery.findMany({
      where: { status: "SENT", contactId: { in: part }, send: { OR: [{ id: originId }, { originId }] } },
      select: { contactId: true },
      distinct: ["contactId"],
    });
    for (const r of rows) got.add(r.contactId);
  }
  return got;
};

type ChatFacts = { lastInboundAt: Date | null; personal: boolean };

/** Chats de WhatsApp de cada persona, por contacto Y por las formas de su número, en lotes. */
const chatFactsFor = async (people: { id: string; phone: string | null }[]): Promise<Map<string, ChatFacts>> => {
  const variantsOf = new Map<string, string[]>();
  const allThreads = new Set<string>();
  for (const p of people) {
    const v = p.phone ? whatsAppIdVariants(p.phone) : [];
    variantsOf.set(p.id, v);
    for (const t of v) allThreads.add(t);
  }
  type Chat = { id: string; contactId: string | null; externalThreadId: string; lastInboundAt: Date | null; category: string | null; categorySource: string | null };
  const chats = new Map<string, Chat>();
  const select = { id: true, contactId: true, externalThreadId: true, lastInboundAt: true, category: true, categorySource: true } as const;
  for (const part of chunks(people.map((p) => p.id))) {
    for (const c of await prisma.conversation.findMany({ where: { channel: "WHATSAPP", contactId: { in: part } }, select })) chats.set(c.id, c);
  }
  for (const part of chunks([...allThreads])) {
    for (const c of await prisma.conversation.findMany({ where: { channel: "WHATSAPP", externalThreadId: { in: part } }, select })) chats.set(c.id, c);
  }
  const byContact = new Map<string, Chat[]>();
  const byThread = new Map<string, Chat[]>();
  for (const c of chats.values()) {
    if (c.contactId) byContact.set(c.contactId, [...(byContact.get(c.contactId) ?? []), c]);
    byThread.set(c.externalThreadId, [...(byThread.get(c.externalThreadId) ?? []), c]);
  }
  const out = new Map<string, ChatFacts>();
  for (const p of people) {
    const mine = new Map<string, Chat>();
    for (const c of byContact.get(p.id) ?? []) mine.set(c.id, c);
    for (const t of variantsOf.get(p.id) ?? []) for (const c of byThread.get(t) ?? []) mine.set(c.id, c);
    let last: Date | null = null;
    let personal = false;
    for (const c of mine.values()) {
      if (c.lastInboundAt && (!last || c.lastInboundAt > last)) last = c.lastInboundAt;
      if (c.categorySource === "manual" && c.category && PERSONAL_CATEGORIES.has(c.category)) personal = true;
    }
    out.set(p.id, { lastInboundAt: last, personal });
  }
  return out;
};

/** Huellas de números personales y bloqueados (misma `phoneHash` que usan los dos módulos). */
const numberLists = async (hashes: string[]): Promise<{ ignored: Set<string>; blocked: Set<string> }> => {
  const ignored = new Set<string>();
  const blocked = new Set<string>();
  for (const part of chunks([...new Set(hashes)])) {
    const [i, b] = await Promise.all([
      prisma.whatsAppIgnoredNumber.findMany({ where: { phoneHash: { in: part } }, select: { phoneHash: true } }),
      prisma.whatsAppBlockedNumber.findMany({ where: { phoneHash: { in: part }, unblockedAt: null }, select: { phoneHash: true } }),
    ]);
    for (const r of i) ignored.add(r.phoneHash);
    for (const r of b) blocked.add(r.phoneHash);
  }
  return { ignored, blocked };
};

const safeName = (raw: string): string | null => {
  const first = personFirstName(raw);
  return first && first.trim().toLowerCase() !== "pendiente" ? first : null;
};

export const loadGiftAudience = async (
  filter: GiftAudienceFilter,
  opts: { channels: GiftChannel[]; limit?: number }
): Promise<{ people: GiftAudiencePerson[]; alreadyReceived: number }> => {
  const limit = Math.max(1, opts.limit ?? DEFAULT_LIMIT);
  const rows = await collectRows(filter);
  const tagsByContact = mergeTags(rows);
  if (tagsByContact.size === 0) return { people: [], alreadyReceived: 0 };

  // Sin bloqueados ni checkouts sin datos (sin teléfono real ni correo).
  const contacts = (await loadContacts([...tagsByContact.keys()])).filter(
    (c) => isRealPhone(c.phoneE164) || Boolean(c.email?.trim())
  );

  let candidates = contacts;
  let alreadyReceived = 0;
  if (filter.excludeOriginId) {
    const got = await alreadyReceivedIds(filter.excludeOriginId, contacts.map((c) => c.id));
    alreadyReceived = got.size;
    candidates = contacts.filter((c) => !got.has(c.id));
  }

  const named = candidates
    .map((c) => ({ c, name: safeName(c.firstName) }))
    .sort((a, b) => (a.name ?? a.c.email ?? "~").localeCompare(b.name ?? b.c.email ?? "~", "es", { sensitivity: "base" }));
  const picked = named.slice(0, limit);

  const [chatFacts, lists] = await Promise.all([
    chatFactsFor(picked.map(({ c }) => ({ id: c.id, phone: isRealPhone(c.phoneE164) ? c.phoneE164 : null }))),
    numberLists(picked.flatMap(({ c }) => (isRealPhone(c.phoneE164) ? [phoneHash(c.phoneE164)] : [])).filter((h): h is string => Boolean(h))),
  ]);
  const smsReady = smsProviderReady();
  const now = Date.now();

  const people: GiftAudiencePerson[] = picked.map(({ c, name }) => {
    const phone = isRealPhone(c.phoneE164) ? c.phoneE164 : null;
    const hash = phone ? phoneHash(phone) : null;
    const chat = chatFacts.get(c.id);
    const email = c.email?.trim() || null;
    return {
      contactId: c.id,
      name,
      email,
      phoneE164: phone,
      tags: tagsByContact.get(c.id) ?? [],
      reach: reachability({
        phoneE164: phone,
        email,
        notifyWhatsapp: c.notifyWhatsapp,
        notifyEmail: c.notifyEmail,
        notifySms: c.notifySms,
        ignoredNumber: hash ? lists.ignored.has(hash) : false,
        blockedNumber: hash ? lists.blocked.has(hash) : false,
        personalChat: chat?.personal ?? false,
        smsReady,
      }),
      whatsappWindowOpen: chat?.lastInboundAt ? now - chat.lastInboundAt.getTime() < WINDOW_MS : false,
      marketingOptOut: Boolean(c.marketingOptOutAt),
    };
  });
  return { people, alreadyReceived };
};

const distinct = <K, V>(pairs: [K, V][]): Map<K, number> => {
  const seen = new Map<K, Set<V>>();
  for (const [k, v] of pairs) {
    let s = seen.get(k);
    if (!s) seen.set(k, (s = new Set()));
    s.add(v);
  }
  return new Map([...seen].map(([k, s]) => [k, s.size]));
};

/** Lo que el selector ofrece, lo más nuevo primero, con cuántas personas distintas hay en cada uno. */
export const listGiftAudienceOptions = async (): Promise<GiftAudienceOptions> => {
  const [editions, enrollments, interests, events, regs, payments, magnets, claims, diagnostics] = await Promise.all([
    prisma.workshopEdition.findMany({
      orderBy: [{ startsAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      select: { id: true, title: true, dateLabel: true, startsAt: true },
    }),
    workshopEnrollments(null),
    workshopInterests(null),
    prisma.freeWebinar.findMany({
      orderBy: [{ startsAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      select: { id: true, headline: true, eventLabel: true, startsAt: true },
    }),
    prisma.webinarRegistration.findMany({ select: { webinarId: true, contactId: true } }),
    prisma.payment.findMany({ where: { status: "APPROVED" }, select: { enrollment: { select: { productId: true, contactId: true } } } }),
    prisma.keywordMagnet.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, title: true, label: true } }),
    prisma.magnetClaim.findMany({ select: { magnetId: true, contactId: true } }),
    prisma.diagnostic.findMany({ where: { contactId: { not: null }, completedAt: { not: null } }, select: { contactId: true } }),
  ]);

  const registered = distinct(enrollments.map((r): [string, string] => [r.edition.id, r.contactId]));
  const interested = distinct(
    interests.flatMap((r): [string, string][] => (r.conversation.contactId ? [[r.edition.id, r.conversation.contactId]] : []))
  );
  const eventRegs = distinct(regs.map((r): [string, string] => [r.webinarId, r.contactId]));
  const paidByProduct = distinct(payments.map((p): [string, string] => [p.enrollment.productId, p.enrollment.contactId]));
  const claimsByMagnet = distinct(claims.map((c): [string, string] => [c.magnetId, c.contactId]));

  const products = paidByProduct.size
    ? await prisma.product.findMany({ where: { id: { in: [...paidByProduct.keys()] } }, select: { id: true, title: true, kind: true } })
    : [];

  return {
    workshops: editions.map((e) => ({
      id: e.id,
      title: e.title,
      dateLabel: e.dateLabel ?? shortDate(e.startsAt),
      registered: registered.get(e.id) ?? 0,
      interested: interested.get(e.id) ?? 0,
    })),
    freeEvents: events.map((e) => ({
      id: e.id,
      title: e.headline || e.eventLabel,
      dateLabel: shortDate(e.startsAt),
      registered: eventRegs.get(e.id) ?? 0,
    })),
    products: products
      .map((p) => ({ id: p.id, title: p.title, kind: String(p.kind), paid: paidByProduct.get(p.id) ?? 0 }))
      .sort((a, b) => b.paid - a.paid),
    magnets: magnets.map((m) => ({ id: m.id, title: m.title || m.label, claims: claimsByMagnet.get(m.id) ?? 0 })),
    diagnostics: new Set(diagnostics.map((d) => d.contactId)).size,
  };
};
