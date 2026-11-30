import {
  GIFT_CHANNEL_PRIORITY,
  GIFT_SOURCE_LABEL,
  type GiftAudiencePerson,
  type GiftChannel,
  type GiftChannelMode,
  type GiftChannelSkip,
  type GiftReachability,
  type GiftSource,
  type GiftTag,
} from "./types";

/**
 * Reglas puras de la audiencia de «Regalos» (ver `docs/regalos.md`): sin
 * Prisma ni Next. Las consulta `audience.ts`; las prueba `audience-rules.test.ts`.
 */

export const GIFT_SKIP_LABEL: Record<GiftChannelSkip, string> = {
  no_phone: "Sin teléfono",
  no_email: "Sin correo",
  opted_out: "No quiere recibir mensajes",
  blocked_number: "Número bloqueado",
  ignored_number: "Número personal",
  personal_chat: "Chat personal o del equipo",
  sms_not_ready: "SMS no configurado",
  needs_template: "Necesita plantilla aprobada",
  channel_off: "Correo no configurado en el servidor",
  already_received: "Ya lo recibió",
  marketing_opt_out: "Pidió no recibir promociones",
};

/** Etiqueta corta de un origen para mostrar («Inscrita a un taller»). */
export const sourceLabel = (source: GiftSource): string => GIFT_SOURCE_LABEL[source];

/** «Inscrita a un taller · Taller X (15 nov)». */
export const tagLabel = (tag: GiftTag): string =>
  tag.label ? `${GIFT_SOURCE_LABEL[tag.source]} · ${tag.label}` : GIFT_SOURCE_LABEL[tag.source];

/** Teléfono real: E.164. Los marcadores (`+pending:…`, `+nophone…`, `+google…`, `+signup…`) no lo son. */
const REAL_PHONE = /^\+[1-9]\d{7,14}$/;
export const isRealPhone = (phone: string | null | undefined): phone is string =>
  typeof phone === "string" && REAL_PHONE.test(phone.trim());

export type ReachFacts = {
  phoneE164: string | null;
  email: string | null;
  notifyWhatsapp: boolean;
  notifyEmail: boolean;
  notifySms: boolean;
  ignoredNumber: boolean;
  blockedNumber: boolean;
  /** Algún chat suyo marcado a mano como personal / negocio / equipo. */
  personalChat: boolean;
  smsReady: boolean;
};

const OK = { ok: true } as const;
const no = (reason: GiftChannelSkip) => ({ ok: false, reason }) as const;

/** Si se le puede mandar por cada canal y, si no, por qué (el primer motivo en el orden de la documentación). */
export const reachability = (f: ReachFacts): GiftReachability => {
  const phone = isRealPhone(f.phoneE164);
  const hasEmail = Boolean(f.email && f.email.trim());

  const whatsapp = !phone
    ? no("no_phone")
    : !f.notifyWhatsapp
      ? no("opted_out")
      : f.blockedNumber
        ? no("blocked_number")
        : f.ignoredNumber
          ? no("ignored_number")
          : f.personalChat
            ? no("personal_chat")
            : OK;
  const email = !hasEmail ? no("no_email") : !f.notifyEmail ? no("opted_out") : OK;
  const sms = !phone ? no("no_phone") : !f.notifySms ? no("opted_out") : !f.smsReady ? no("sms_not_ready") : OK;
  return { whatsapp, email, sms };
};

const byPriority = (channels: GiftChannel[]): GiftChannel[] =>
  GIFT_CHANNEL_PRIORITY.filter((c) => channels.includes(c));

/**
 * Junta las etiquetas por contacto. Una misma (origen + id) se cuenta una vez
 * (gana la más reciente); el resultado va de la más nueva a la más vieja.
 */
export const mergeTags = (rows: { contactId: string; tag: GiftTag }[]): Map<string, GiftTag[]> => {
  const best = new Map<string, Map<string, GiftTag>>();
  for (const { contactId, tag } of rows) {
    let perContact = best.get(contactId);
    if (!perContact) best.set(contactId, (perContact = new Map()));
    const key = `${tag.source}:${tag.id ?? ""}`;
    const prev = perContact.get(key);
    if (!prev || tag.at > prev.at) perContact.set(key, tag);
  }
  const out = new Map<string, GiftTag[]>();
  for (const [contactId, tags] of best) {
    out.set(contactId, [...tags.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)));
  }
  return out;
};

/**
 * Las entregas que saldrían. `first`: el primer canal alcanzable en el orden
 * WhatsApp → correo → SMS entre los elegidos; `all`: todos los elegidos que
 * alcancen.
 */
export const planDeliveries = (
  people: GiftAudiencePerson[],
  channels: GiftChannel[],
  mode: GiftChannelMode
): { contactId: string; channel: GiftChannel; tags: GiftTag[] }[] => {
  const chosen = byPriority(channels);
  const out: { contactId: string; channel: GiftChannel; tags: GiftTag[] }[] = [];
  for (const p of people) {
    const reachable = chosen.filter((c) => p.reach[c].ok);
    const picked = mode === "all" ? reachable : reachable.slice(0, 1);
    for (const channel of picked) out.push({ contactId: p.contactId, channel, tags: p.tags });
  }
  return out;
};

/**
 * Quién no se alcanza por NINGÚN canal elegido, contado por el motivo de su
 * primer canal elegido (en el orden de prioridad). De mayor a menor.
 */
export const summarizeUnreachable = (
  people: GiftAudiencePerson[],
  channels: GiftChannel[]
): { reason: GiftChannelSkip; label: string; count: number }[] => {
  const chosen = byPriority(channels);
  if (chosen.length === 0) return [];
  const counts = new Map<GiftChannelSkip, number>();
  for (const p of people) {
    if (chosen.some((c) => p.reach[c].ok)) continue;
    const first = p.reach[chosen[0]!];
    if (first.ok) continue;
    counts.set(first.reason, (counts.get(first.reason) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, label: GIFT_SKIP_LABEL[reason], count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"));
};
