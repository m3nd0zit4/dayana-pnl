import { COMMUNITY_ABOUT } from "./community";

/**
 * La llamada gratis que no se confirmó (dueña, 30-nov: «si la persona no responde ese
 * recordatorio, se le envíe el link de la comunidad o de eventos gratuitos, diciendo que por
 * no confirmar la llamada no se realizará, que se puede unir a los medios gratuitos y que si
 * quiere agendar otra vez, que escriba solicitándola»).
 *
 * El recordatorio de 24 h termina en «Responde SÍ para confirmar». Si a `hoursBefore` horas
 * de la llamada no contestó nada (ni Dayana le escribió), la llamada se libera: el evento sale
 * del calendario de Dayana y la persona recibe este mensaje con lo gratuito.
 *
 * Puro: el envío y el calendario están en `unconfirmed-release.ts`.
 */

export type ReleaseInput = {
  startsAt: Date;
  /** Cuándo salió el recordatorio de 24 h (null: no salió, no hay nada que confirmar). */
  reminderSentAt: Date | null;
  /** El recordatorio falló o se saltó a propósito (ya hablaron, etc.). */
  reminderError: string | null;
  confirmedAt: Date | null;
  /** Lo último que escribió la persona. */
  lastInboundAt: Date | null;
  /** Lo último que escribió Dayana a mano (no la IA ni un automático). */
  lastDayanaAt: Date | null;
  now: Date;
  hoursBefore: number;
};

export type ReleaseDecision =
  | { action: "release" }
  | { action: "wait"; why: string }
  | { action: "keep"; why: string };

export const releaseDecision = (i: ReleaseInput): ReleaseDecision => {
  if (!i.reminderSentAt || i.reminderError) return { action: "keep", why: "no le llegó el recordatorio de 24 h" };
  if (i.confirmedAt) return { action: "keep", why: "confirmó" };
  if (i.lastInboundAt && i.lastInboundAt > i.reminderSentAt) return { action: "keep", why: "contestó después del recordatorio" };
  if (i.lastDayanaAt && i.lastDayanaAt > i.reminderSentAt) return { action: "keep", why: "Dayana le escribió después del recordatorio" };
  if (i.startsAt <= i.now) return { action: "keep", why: "la llamada ya empezó" };
  if (i.now.getTime() < i.startsAt.getTime() - i.hoursBefore * 3600_000) return { action: "wait", why: "todavía tiene tiempo de confirmar" };
  return { action: "release" };
};

/** Lo que recibe dentro de las 24 h (fuera, la plantilla `llamada_no_confirmada`, sin enlaces). */
export const releaseText = (input: {
  name: string | null;
  /** «3:00 p. m.» en su zona. */
  hour: string;
  community: string | null;
  /** El evento gratuito que viene (`pickEventLink`): su enlace y cómo se llama. */
  event: { url: string; name: string } | null;
}): string => {
  const hello = `Hola${input.name ? ` ${input.name}` : ""} 🙏 Como no recibimos la confirmación de tu llamada gratis de hoy a las ${input.hour}, la llamada no se realizará.`;
  const free: string[] = [];
  if (input.community) free.push(`Puedes unirte gratis a la comunidad de Dayana. ${COMMUNITY_ABOUT}\n${input.community}`);
  // Sin género: no sabemos si es «invitada» o «invitado».
  if (input.event) free.push(`También te esperamos en su evento gratuito ${input.event.name}:\n${input.event.url}`);
  const again = "Si quieres agendar otra llamada, escríbeme por aquí pidiéndola y con gusto te ayudo.";
  return [hello, ...free, again].join("\n\n");
};
