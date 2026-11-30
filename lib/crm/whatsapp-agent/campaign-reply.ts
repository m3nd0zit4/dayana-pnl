import { foldForSearch } from "../search-normalize";

/**
 * Las respuestas a una campaña (dueña, 30-nov: «los regalos van a ser campañas… el agente debe
 * operarlas y, en los casos en que no sepa qué responder, pase el chat a Dayana. Fundamental»).
 *
 * Una campaña sale con `source` `campana:<envío>` (`lib/crm/gifts/channels.ts`): imagen + texto
 * y, fuera de las 24 h, la plantilla con los botones «Agendar llamada», «Tengo una duda» y
 * «No me interesa» (el toque de un botón llega como su texto).
 *
 * Decisiones de la dueña (30-nov):
 * - clienta antigua o quien ya tuvo su llamada: la IA responde y le pasa el chat a Dayana;
 * - «quiero pagar»: la llamada con Dayana (ella da el valor con el descuento), nunca datos ni enlace;
 * - «No me interesa»: baja de promociones (`Contact.marketingOptOutAt`);
 * - la IA nunca dice un valor ni un porcentaje: solo lo que dice la oferta.
 *
 * Puro: la lectura de la campaña está en `campaign-store.ts`.
 */

/** Cuánto tiempo después del envío una respuesta todavía es «a la campaña». */
export const CAMPAIGN_REPLY_WINDOW_MS = 7 * 24 * 3600_000;

export type CampaignLine = { direction: string; source?: string | null; sentAt?: Date | null };

/** La campaña a la que está respondiendo: el último `campana:` de los últimos 7 días, con un mensaje suyo después. */
export const campaignReplyTo = (lines: CampaignLine[], now: Date): { sendId: string; sentAt: Date } | null => {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.direction !== "OUTBOUND" || !l.source?.startsWith("campana:")) continue;
    const sentAt = l.sentAt ?? null;
    if (!sentAt || now.getTime() - sentAt.getTime() > CAMPAIGN_REPLY_WINDOW_MS) return null;
    const replied = lines.slice(i + 1).some((x) => x.direction === "INBOUND");
    if (!replied) return null;
    const sendId = l.source.slice("campana:".length).split(":")[0];
    return sendId ? { sendId, sentAt } : null;
  }
  return null;
};

export type CampaignAnswer = "baja" | "agendar" | "pagar" | "precio" | "duda" | "otro";

const BAJA =
  /\b(no me interesa|no estoy interesad[ao]|no gracias|no quiero (recibir|mas|que me)|no me (escriban|envien|manden) mas|dar(me)? de baja|darme de baja|stop|quitenme|sacame de la lista|no mas (mensajes|promociones))\b/;
const PAGAR = /\b(quiero pagar|como (pago|puedo pagar|hago el pago)|donde pago|link de pago|enlace de pago|metodos? de pago|medios? de pago|datos (para|de) (pago|pagar)|numero de cuenta|nequi|transferencia)\b/;
const PRECIO = /\b(cuanto (cuesta|vale|sale|es)|precio|valor|costo|descuento|porcentaje|cuanto queda)\b/;
const AGENDAR = /\b(agendar|agenda(me)?|quiero (la |una )?llamada|me interesa|si quiero|si me gustaria|claro que si|separa(me)?|reservar)\b/;
const DUDA = /\b(tengo una duda|una pregunta|tengo dudas|pregunta)\b/;

/** Qué contestó (botón o texto). «No me interesa» va primero: «no me interesa el precio» también es baja. */
export const campaignAnswer = (texts: string[]): CampaignAnswer => {
  const t = foldForSearch(texts.join(" \n ")).trim();
  if (!t) return "otro";
  if (BAJA.test(t)) return "baja";
  if (PAGAR.test(t)) return "pagar";
  if (PRECIO.test(t)) return "precio";
  if (AGENDAR.test(t) || /^(si|sí|ok|dale|listo)[.!]*$/.test(t)) return "agendar";
  if (DUDA.test(t) || t.includes("?")) return "duda";
  return "otro";
};

/** «No me interesa»: se registra la baja y se le dice. */
export const CAMPAIGN_OPT_OUT_REPLY =
  "Listo, no te enviaremos más promociones. Si en algún momento quieres hablar con Dayana, me escribes por aquí y con gusto te ayudo.";

/** Clienta antigua o quien ya tuvo su llamada: se le pasa a Dayana (dueña, 30-nov). */
export const campaignHandoffReply = (answer: CampaignAnswer): string =>
  answer === "agendar" || answer === "pagar" || answer === "precio"
    ? "¡Con gusto! Le paso tu mensaje a Dayana para que te escriba por aquí y te cuente cómo aprovechar la promoción."
    : "Con gusto. Le paso tu mensaje a Dayana y ella te responde por aquí.";

/** Pregunta el valor o quiere pagar: la llamada con Dayana, que da el valor con el descuento. */
export const CAMPAIGN_PRICE_REPLY =
  "Claro que sí, veo que te interesa. El valor con la promoción te lo da Dayana directamente en una llamada gratis de 15 minutos, sin costo ni compromiso: ahí hace el diagnóstico de la raíz de tu problema y te explica cuántas sesiones personalizadas 1 a 1 necesitas. ¿Quieres que te la agende?";

/** Etapas que la IA no lleva sola (ya tuvo la llamada o es/fue clienta): se le pasa a Dayana. */
export const CAMPAIGN_HANDOFF_STAGES: ReadonlySet<string> = new Set(["tuvo_llamada", "clienta_activa", "clienta_pasada", "por_revisar"]);

export type CampaignInfo = { sendId: string; title: string; offer: string | null; endsAt: Date | null };

const dateLabel = (d: Date): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", weekday: "long", day: "numeric", month: "long" }).format(d);

/** La línea del prompt mientras responde a la campaña. */
export const campaignPromptLine = (c: CampaignInfo, now: Date): string => {
  const expired = Boolean(c.endsAt && c.endsAt.getTime() < now.getTime());
  return [
    `RESPONDE A LA CAMPAÑA «${c.title}» que le enviamos por WhatsApp (imagen + mensaje; lo último de DAYANA (envío masivo) es esa campaña).`,
    `Lo único que puedes decir de la oferta: ${c.offer?.trim() || "(sin detalle)"}${
      c.endsAt ? ` — ${expired ? `ya venció el ${dateLabel(c.endsAt)}` : `vale hasta el ${dateLabel(c.endsAt)}`}` : ""
    }.`,
    expired
      ? "La promoción ya venció: díselo con calidez y que Dayana le cuenta las opciones de ahora en la llamada gratis."
      : "El objetivo es la llamada gratis de 15 minutos con Dayana: ahí ella hace el diagnóstico, le explica cuántas sesiones personalizadas 1 a 1 necesita y le da el valor con la promoción.",
    "Nunca escribas un valor, un precio ni un porcentaje de descuento, ni prometas condiciones que no están en la oferta. Si quiere pagar ya o pregunta el valor: la llamada con Dayana (ni datos de pago ni enlaces). Si pregunta algo que no está en la oferta ni en los DATOS, NO lo inventes: escala con category=other y holdingReply «Le paso tu pregunta a Dayana y ella te responde por aquí». Si dice «Agendar llamada» o que sí, ofrécele las horas (offer_free_call_slots).",
  ].join("\n");
};

/** La respuesta dice un valor o un porcentaje («50% de descuento», «190.000», «$60»): no sale en una campaña. */
export const mentionsPrice = (text: string): boolean =>
  /\$\s?\d|\b\d{1,3}\s?%|\b\d{2,3}(\.\d{3})+\b|\b\d+(\.\d+)?\s?(usd|cop|mxn|dolares|dólares|pesos)\b/i.test(text);
