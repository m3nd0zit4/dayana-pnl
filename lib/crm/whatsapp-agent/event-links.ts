import { foldForSearch } from "../search-normalize";

/**
 * Los enlaces de los eventos gratuitos (dueña, 29-nov: «que el modelo pueda enviar links de
 * eventos gratuitos, ya sea el de registro o el de la reunión del día, cuando alguien lo pida»).
 *
 * Ese día, después del webinar, unas 20 personas escribieron «Mándame el link», «Me puede
 * enviar el link para entrar a la sanación», «Quiero entrar» (venían de un en vivo de TikTok);
 * la IA les preguntó el país o les dijo que «la llamada gratis no es por enlace», y Dayana
 * tuvo que pegarles a mano el aviso con el Meet. El enlace lo decide el código:
 *
 * - el día del evento (en la zona de Dayana, hasta la medianoche), el Meet a quien lo pida,
 *   aunque el evento ya se haya cerrado: Dayana usa la misma sala para lo que sigue;
 * - a quien está inscrita en un evento que viene y ya tiene Meet, el Meet;
 * - si hay un evento abierto a inscripciones, la página para inscribirse;
 * - si no hay nada, nada (la IA dice que no hay uno próximo).
 *
 * Nunca enlaces de talleres ni de pagos: eso sigue siendo de Dayana.
 *
 * Puro: los eventos llegan de `event-links-store.ts`.
 */

export type LinkEvent = {
  id: string;
  eventLabel: string;
  headline: string;
  status: string;
  startsAt: Date | null;
  startsAtHasTime: boolean;
  endedAt: Date | null;
  meetUrl: string | null;
  /** La página para inscribirse (`/eventos-gratuitos/<slug>`, con el dominio). */
  registerUrl: string;
};

export type EventLinkContext = {
  events: LinkEvent[];
  /** Los eventos en los que esta persona está inscrita. */
  registeredIds: string[];
  /** La zona de Dayana (el «día del evento» es el suyo). */
  timezone: string;
};

export type EventLink = {
  kind: "meet" | "register";
  url: string;
  event: LinkEvent;
  /** Lo que se le escribe; el enlace va debajo. */
  reply: string;
};

const dayKey = (d: Date, tz: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

const hourLabel = (d: Date, tz: string): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: tz, hour: "numeric", minute: "2-digit" })
    .format(d)
    .replace(/\s*a\.?\s*m\.?/i, " a. m.")
    .replace(/\s*p\.?\s*m\.?/i, " p. m.");

const dayLabel = (d: Date, tz: string): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);

/** «Webinar Gratuito» o «Masterclass Gratuita «Reprograma tu mente con PNL»». */
export const eventName = (e: Pick<LinkEvent, "eventLabel" | "headline">): string => {
  const label = e.eventLabel.trim();
  const head = e.headline.trim();
  if (!head || foldForSearch(head) === foldForSearch(label)) return `«${label}»`;
  return `${label} «${head}»`;
};

/** ¿Es hoy (en la zona de Dayana) el día de este evento? */
export const isEventDay = (e: Pick<LinkEvent, "startsAt">, now: Date, tz: string): boolean =>
  Boolean(e.startsAt && dayKey(e.startsAt, tz) === dayKey(now, tz));

const hasMeet = (e: LinkEvent): e is LinkEvent & { meetUrl: string } => Boolean(e.meetUrl?.trim());

/** El evento de hoy con su sala, si hay uno (para leer «el link» a secas como el de la reunión). */
export const todaysMeetEvent = (ctx: EventLinkContext, now: Date): LinkEvent | null =>
  ctx.events.filter((e) => hasMeet(e) && isEventDay(e, now, ctx.timezone)).sort((a, b) => b.startsAt!.getTime() - a.startsAt!.getTime())[0] ?? null;

/** Qué enlace le toca ahora, o null si no hay ninguno que dar. */
export const pickEventLink = (ctx: EventLinkContext, now: Date): EventLink | null => {
  const tz = ctx.timezone;
  const today = todaysMeetEvent(ctx, now);
  if (today) {
    const starts = today.startsAt!;
    const when = starts > now && today.startsAtHasTime ? ` (empieza hoy a las ${hourLabel(starts, tz)}, hora de Colombia)` : "";
    return {
      kind: "meet",
      url: today.meetUrl!.trim(),
      event: today,
      reply: `Claro, aquí tienes el enlace para entrar a ${eventName(today)} por Google Meet${when}`,
    };
  }
  const live = (e: LinkEvent) => !e.endedAt && e.status !== "COMPLETED" && e.status !== "DRAFT" && (!e.startsAt || e.startsAt > now);
  const soon = ctx.events.filter(live).sort((a, b) => (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity));
  // Ya inscrita y la sala ya existe: el Meet (no la página: ya se inscribió).
  const mine = soon.find((e) => ctx.registeredIds.includes(e.id) && hasMeet(e));
  if (mine) {
    const when = mine.startsAt ? ` (${dayLabel(mine.startsAt, tz)}${mine.startsAtHasTime ? `, ${hourLabel(mine.startsAt, tz)} hora de Colombia` : ""})` : "";
    return {
      kind: "meet",
      url: mine.meetUrl!.trim(),
      event: mine,
      reply: `Claro, aquí tienes el enlace para entrar a ${eventName(mine)}${when}. Guárdalo para ese día`,
    };
  }
  const open = soon.find((e) => e.status === "OPEN" && !ctx.registeredIds.includes(e.id));
  if (open) {
    const when = open.startsAt ? ` (${dayLabel(open.startsAt, tz)}${open.startsAtHasTime ? `, ${hourLabel(open.startsAt, tz)} hora de Colombia` : ""})` : "";
    return {
      kind: "register",
      url: open.registerUrl,
      event: open,
      reply: `Claro, aquí puedes inscribirte gratis a ${eventName(open)}${when}. Al inscribirte te llega el enlace para entrar`,
    };
  }
  return null;
};

/* ---------------------------------------------------------------------------
 * ¿Pide el enlace de un evento?
 * ------------------------------------------------------------------------- */

const LINK = /\b(link|links|enlace|enlaces|liga|url)\b/;
const ENTER = /\b(entrar|ingresar|ingreso|conectar(me|se)?|unirme|acceso|acceder|asistir|participar|ir (al|a la|a el))\b/;
/** Quiere inscribirse (no «ya me registré» ni «me inscribí»). */
const REGISTER = /\b(registr(o|ar|arme|arse|arnos)|inscrib(o|ir|irme|irse|irnos)|inscripcion|apunt(o|ar|arme))\b/;
const EVENT =
  /\b(w\w{0,3}bin\w*|weiber|masterclass|master class|clase (gratis|gratuita|en vivo|de hoy|de manana|del (lunes|martes|miercoles|jueves|viernes|sabado|domingo))|evento|conferencia|charla|en vivo|live|directo|reunion|meet|sanacion|lo de ahorita|lo de hoy)\b/;
/** Otras cosas con enlace: pagos, la comunidad, el taller, un curso, su proceso. */
const OTHER =
  /\b(pago|pagar|pague|transferencia|cuenta|nequi|paypal|comunidad|grupo|taller(es)?|curso|terapia|paquete|sesion(es)? (privada|personal|con dayana)|llamada gratis|comprobante)\b/;

/** Ya entró («Gracias, ya pude entrar»): no hace falta otra vez. */
const DONE = /\b(ya (pude|logre|estoy|entre|ingrese|me conecte)|pude entrar|ya estoy (dentro|adentro|en la sala))\b/;

/**
 * Pide el enlace de un evento o entrar a él. `eventDay`: hoy hay evento con sala, y entonces
 * «el link» o «quiero entrar» a secas (en un mensaje corto) también es ese.
 */
export const asksForEventLink = (texts: string[], opts: { eventDay: boolean }): boolean => {
  // El texto del botón de /enlaces («te escribo desde tu página de enlaces») no pide nada.
  const t = foldForSearch(texts.join(" \n ")).replace(/\bpagina de enlaces\b/g, " ");
  if (!t.trim() || OTHER.test(t) || DONE.test(t)) return false;
  const wants = LINK.test(t) || ENTER.test(t) || REGISTER.test(t);
  if (!wants) return false;
  if (EVENT.test(t)) return true;
  // El día del evento, «Mándame el link» / «Quiero entrar» a secas.
  return opts.eventDay && (LINK.test(t) || ENTER.test(t)) && t.length <= 160;
};

/** La respuesta dice que no hay eventos («no tenemos ningún webinar próximo») cuando sí hay uno. */
export const NO_EVENT_CLAIM = /\bno (hay|tenemos|tiene)\b[^.!?\n]{0,40}\b(evento|webinar|masterclass|clase)/;

/** También pregunta por las sesiones, la terapia o el valor (Francisco, 28-nov). */
export const asksAboutSessions = (texts: string[]): boolean =>
  /\b(sesion(es)?|terapia(s)?|consulta|precio|valor|costo|cuanto (cuesta|vale))\b/.test(foldForSearch(texts.join(" ")));

/** Lo que se agrega si la respuesta con el enlace no le contestó lo de las sesiones. */
export const SESSIONS_CALL_LINE =
  "Y sobre las sesiones personalizadas 1 a 1: en una llamada gratis de 15 minutos, sin costo ni compromiso, Dayana hace el diagnóstico de la raíz de tu problema, te explica cuántas sesiones necesitas y te da las opciones y el valor de la inversión. ¿Quieres que te la agende?";
