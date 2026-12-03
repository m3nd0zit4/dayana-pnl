import { saysTalked } from "./call-outcome-rules";
import { isFreeCallAppointment } from "./event-title";
import { personFirstName } from "@/lib/person-name";
import { foldForSearch } from "../search-normalize";

/**
 * La sala de espera de la llamada gratis (pedido de la dueña), en reglas
 * puras. Dayana hace la llamada gratis por WhatsApp, así que no hay forma de
 * ver si está en una llamada: se deduce del calendario.
 *
 * Cuando una persona con la llamada gratis agendada escribe cerca de su hora y
 * Dayana todavía no ha empezado con ella:
 * - si Dayana está en otra cita o reunión (algo en el calendario cruza este
 *   momento, o acaba de terminar): «Dayana está terminando una reunión, por
 *   favor espérala unos 5 minutos»;
 * - si no está ocupada pero ya es la hora: «ya le aviso a Dayana».
 *
 * Solo para la llamada GRATIS (una sesión pagada no recibe estos mensajes), a
 * lo sumo dos avisos por cita, con al menos 5 minutos entre uno y otro.
 */

export type WaitingConfig = {
  /** Minutos antes de la hora en que ya cuenta. */
  beforeMin: number;
  /** Minutos después de la hora en que todavía cuenta. */
  afterMin: number;
  /** Una reunión que terminó hace estos minutos o menos todavía «está terminando». */
  justEndedMin: number;
  maxNotices: number;
  /** Minutos mínimos entre dos avisos de la misma cita. */
  minGapMin: number;
};

export const DEFAULT_WAITING: WaitingConfig = { beforeMin: 10, afterMin: 30, justEndedMin: 5, maxNotices: 2, minGapMin: 5 };

export type WaitingAppointment = {
  startsAt: Date;
  endsAt: Date;
  sessionsLabel: string | null;
  bookingService?: string | null;
  /** Ya se sabe cómo terminó (Dayana marcó «Hablaron» / «No contestó», o el chat lo dijo). */
  callOutcome?: string | null;
  /** Ya se le mandó el mensaje para reagendar. */
  rescheduleSentAt?: Date | null;
  /** Ya se le preguntó «¿Pudiste hablar con Dayana?». */
  checkSentAt?: Date | null;
};

export type WaitingDecision =
  | { kind: "busy"; reason: string }
  | { kind: "not_started"; reason: string }
  /** `holdAi`: es la hora de su llamada y ya se le avisó (o Dayana ya empezó): la IA no se pone a conversar. */
  | { kind: "none"; reason: string; holdAi?: boolean };

export const decideWaiting = (input: {
  now: Date;
  appointment: WaitingAppointment | null;
  /** Lo ocupado del calendario cerca de ahora (sin esta misma cita). */
  busy: { start: Date; end: Date }[];
  /** Lo último que Dayana le escribió a esta persona (no la IA, no masivos). */
  lastDayanaAt: Date | null;
  notices: { count: number; lastAt: Date | null };
  /** Lo que acaba de escribir la persona (si lo hay). */
  lastInbound?: string | null;
  config?: WaitingConfig;
}): WaitingDecision => {
  const cfg = input.config ?? DEFAULT_WAITING;
  const a = input.appointment;
  if (!a) return { kind: "none", reason: "sin cita cerca" };
  if (!isFreeCallAppointment(a)) return { kind: "none", reason: "no es la llamada gratis" };
  // La llamada ya pasó (Fernanda, 19-oct: Dayana marcó «No contestó», le
  // llegaron horas para reagendar, eligió «22 de octubre» y recibió «ya le
  // aviso a Dayana. En un momento te llama»): la IA contesta como siempre.
  if (a.callOutcome || a.rescheduleSentAt) return { kind: "none", reason: "la llamada ya se decidió" };
  // Ya se le preguntó si hablaron, o dice que ya habló (Hugo, Mariana, 19-nov: contestaron
  // «sí» a «¿Pudiste hablar?» y les llegó «espérala 5 minutos»): lo lee el seguimiento.
  if (a.checkSentAt) return { kind: "none", reason: "ya se le preguntó si hablaron" };
  if (saysTalked(input.lastInbound)) return { kind: "none", reason: "dice que ya habló con Dayana" };

  const now = input.now.getTime();
  const start = a.startsAt.getTime();
  if (now < start - cfg.beforeMin * 60_000 || now > start + cfg.afterMin * 60_000) {
    return { kind: "none", reason: "fuera de la hora de la cita" };
  }
  // Dayana ya le escribió cerca de la hora: está con ella.
  if (input.lastDayanaAt && input.lastDayanaAt.getTime() >= start - cfg.beforeMin * 60_000) {
    return { kind: "none", reason: "Dayana ya empezó con ella", holdAi: true };
  }
  if (input.notices.count >= cfg.maxNotices) return { kind: "none", reason: "ya se le avisó", holdAi: true };
  if (input.notices.lastAt && now - input.notices.lastAt.getTime() < cfg.minGapMin * 60_000) {
    return { kind: "none", reason: "se le avisó hace muy poco", holdAi: true };
  }

  const busyNow = input.busy.some((b) => {
    const s = b.start.getTime();
    const e = b.end.getTime();
    if (s === start) return false; // la misma cita
    return (s <= now && now < e) || (e <= now && now - e <= cfg.justEndedMin * 60_000);
  });
  if (busyNow) return { kind: "busy", reason: "Dayana está en otra cita o reunión" };
  if (now >= start - 2 * 60_000) return { kind: "not_started", reason: "ya es la hora y Dayana no ha empezado" };
  return { kind: "none", reason: "todavía no es la hora" };
};

const firstName = (name: string | null | undefined) => personFirstName(name) ?? "";

/** Lo que se le dice a la persona, con la voz de la asistente. */
export const waitingMessage = (kind: "busy" | "not_started", name: string | null | undefined): string => {
  const hi = firstName(name) ? `Hola ${firstName(name)}` : "Hola";
  return kind === "busy"
    ? `${hi} 🙏 Dayana está terminando una reunión. Por favor espérala unos 5 minutos y te llama por aquí.`
    : `${hi}, ya le aviso a Dayana. En un momento te llama por aquí 🙏`;
};

/**
 * Escribe que está ahí para su llamada (Laura/Natalia, 2-dic: «Hola» a las 8:36 p. m., su llamada
 * era a las 8:30): un saludo o «ya estoy / aquí estoy / estoy esperando / ¿a qué hora me llama?»,
 * corto. Con eso el aviso sale aunque Dayana le haya escrito otra hora del mismo día.
 */
const HERE =
  /^(hola+|holi|buenas( (noches|tardes|dias))?|buen(os|as) (dias|tardes|noches)|ya (estoy|estoy lista|estoy listo|llegue)|(aqui|aca) estoy|estoy (lista|listo|aqui|aca|esperando|pendiente|conectada|conectado)|lista|listo|esperando|sigo esperando|ya|dayana|doctora|dra|(a que hora|cuando) me (llama|llaman|va a llamar)|me (llama|llaman|va a llamar)( dayana)?)\b[^?]{0,40}\??$/;
/** Que no puede, que la cambien o que cancela: eso no es «estoy aquí». */
const NOT_HERE = /\b(no (puedo|voy|alcanzo|podre|podria)|otro dia|otra hora|manana|cambiar|cambio|reagend\w*|cancel\w*|despues|mas tarde|luego)\b/;
export const saysHere = (text: string | null | undefined): boolean => {
  const t = foldForSearch((text ?? "").replace(/^🎤\s*/u, ""))
    .replace(/[!.,¿¡]/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 0 && t.length <= 60 && HERE.test(t) && !NOT_HERE.test(t);
};
