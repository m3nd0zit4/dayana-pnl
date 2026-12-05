import { ensureTemplatesSubmitted } from "../whatsapp-templates";
import { recipientFromConversation, sendWhatsAppToRecipient } from "../whatsapp-outbound";

/**
 * La bienvenida por WhatsApp a quien agenda su llamada gratis en la página `/llamada` (dueña,
 * 4-dic: «después de que la gente agenda ahí, que se le envíe la plantilla de muchas gracias,
 * bienvenidos, por iniciar su proceso… solo web»). Antes no le llegaba nada: muchas de esas
 * personas nunca le escribieron al WhatsApp de Dayana.
 *
 * Dentro de las 24 h sale como texto con los botones de respuesta de la plantilla; fuera, la
 * plantilla `llamada_agendada_web_v2` (UTILIDAD, se manda a aprobar sola). Sin ella aprobada, a
 * quien nunca escribió no le llega nada todavía (la página igual le muestra su cita).
 *
 * Los botones «Sí, ahí estaré» / «Necesito cambiarla» llegan como texto y los contesta la IA
 * (ya ve la llamada agendada: es la misma reserva). «Ver mi cita» abre su página `/llamada/<token>`.
 */

export const WEB_BOOKING_TEMPLATE_KEY = "llamada_agendada_web_v2";

// Sin los espacios invisibles de Intl («p. m.» con U+202F): en WhatsApp se ven raros.
const fmt = (date: Date, tz: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-CO", { timeZone: tz, ...opts }).format(date).replace(/[\u00a0\u202f]/g, " ");

/** «martes 8 de diciembre» y «3:00 p. m.» (en su zona; si no es la de Dayana, se dice cuál). */
export const welcomeWhen = (start: Date, personTz: string, dayanaTz: string): { fecha: string; hora: string } => {
  const fecha = fmt(start, personTz, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
  const hora = fmt(start, personTz, { hour: "numeric", minute: "2-digit" });
  const same = fmt(start, personTz, { hour: "numeric", minute: "2-digit", day: "numeric" }) === fmt(start, dayanaTz, { hour: "numeric", minute: "2-digit", day: "numeric" });
  return { fecha, hora: same ? hora : `${hora} (tu hora)` };
};

/** El texto dentro de las 24 h: el de la plantilla, con el enlace a su cita al final. */
export const welcomeText = (vars: { nombre: string | null; fecha: string; hora: string; enlace: string }): string =>
  [
    `Hola${vars.nombre ? ` ${vars.nombre}` : ""}, ¡te damos la bienvenida! Gracias por dar el primer paso para iniciar tu proceso con Dayana.`,
    `Tu llamada gratis quedó agendada para el ${vars.fecha} a las ${vars.hora}. Dayana te llamará por WhatsApp a este número: busca un espacio tranquilo a esa hora.`,
    `Tu cita: ${vars.enlace}`,
  ].join("\n\n");

/** Nunca lanza: la cita ya quedó agendada pase lo que pase con el mensaje. */
export const sendWebBookingWelcome = async (input: {
  leadId: string;
  conversationId: string;
  firstName: string | null;
  bookingId: string;
  start: Date;
  personTz: string;
  dayanaTz: string;
  pageUrl: string;
}): Promise<string> => {
  try {
    const recipient = await recipientFromConversation(input.conversationId);
    if (!recipient) return "sin destinatario";
    const { fecha, hora } = welcomeWhen(input.start, input.personTz, input.dayanaTz);
    const vars = { nombre: input.firstName, fecha, hora, enlace: input.pageUrl };
    const r = await sendWhatsAppToRecipient({
      recipient,
      text: welcomeText(vars),
      templateKey: WEB_BOOKING_TEMPLATE_KEY,
      vars,
      source: `llamada-web:${input.leadId}`,
      isAutoReply: true,
      // Una por cita y hora: volver a agendar la misma hora no la repite; moverla sí avisa la nueva.
      clientKey: `llamada-web:${input.bookingId}:${input.start.getTime()}`,
    });
    if (r.status === "skipped" && r.reason === "needs_template") {
      // Fuera de las 24 h y la plantilla aún no está aprobada: se manda a aprobar (a lo sumo cada 30 min).
      await ensureTemplatesSubmitted([WEB_BOOKING_TEMPLATE_KEY]).catch(() => undefined);
    }
    if (r.status !== "sent") console.warn("[llamada-web] la bienvenida no salió", r.status, r.status === "skipped" ? r.reason : r.status === "failed" ? r.error : "");
    return r.status === "skipped" ? `skipped:${r.reason}` : r.status;
  } catch (e) {
    console.error("[llamada-web] falló la bienvenida por WhatsApp", e);
    return "error";
  }
};
