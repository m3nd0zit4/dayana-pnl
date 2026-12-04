/**
 * «Agregar al calendario» del evento gratuito: enlace de Google Calendar y un
 * archivo .ics (Apple, Outlook) con aviso 30 minutos antes. Nunca lleva el
 * enlace de la reunión: ese llega por correo y WhatsApp a quien se inscribió.
 */

/** El evento no guarda duración: se agenda hora y media. */
export const EVENT_CALENDAR_MINUTES = 90;

const SITE = "https://www.dayanabeltran.com";

export type CalendarEvent = {
  id: string;
  headline: string;
  eventLabel: string;
  locationLabel: string;
  publicPath: string;
  startsAtIso: string | null;
  startsAtHasTime: boolean;
  /** Fecha `AAAA-MM-DD` en la zona de Dayana (para eventos sin hora). */
  startsAtDateKey: string | null;
  /** Fin real si se sabe (talleres); si no, `EVENT_CALENDAR_MINUTES` después del inicio. */
  endsAtIso?: string | null;
};

const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const dateStamp = (key: string) => key.replace(/-/g, "");

const nextDayStamp = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10).replace(/-/g, "");
};

const description = (e: CalendarEvent) =>
  `${e.eventLabel} con Dayana Beltrán. El enlace para entrar te llega por correo y por WhatsApp antes de empezar. Página del evento: ${SITE}${e.publicPath}`;

/** `[inicio, fin]` en el formato de Google/ICS, o null si no hay fecha. */
const range = (e: CalendarEvent): { allDay: boolean; start: string; end: string } | null => {
  if (e.startsAtIso && e.startsAtHasTime) {
    const start = new Date(e.startsAtIso);
    if (Number.isNaN(start.getTime())) return null;
    const realEnd = e.endsAtIso ? new Date(e.endsAtIso) : null;
    const end =
      realEnd && !Number.isNaN(realEnd.getTime()) && realEnd > start
        ? realEnd
        : new Date(start.getTime() + EVENT_CALENDAR_MINUTES * 60_000);
    return { allDay: false, start: utcStamp(start), end: utcStamp(end) };
  }
  if (e.startsAtDateKey) return { allDay: true, start: dateStamp(e.startsAtDateKey), end: nextDayStamp(e.startsAtDateKey) };
  return null;
};

export const hasCalendarDate = (e: CalendarEvent) => range(e) !== null;

export const googleCalendarUrl = (e: CalendarEvent): string | null => {
  const r = range(e);
  if (!r) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.headline,
    dates: `${r.start}/${r.end}`,
    details: description(e),
    location: e.locationLabel,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const escapeIcs = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Pliega a 75 octetos por línea (RFC 5545), sin partir un carácter. */
const fold = (line: string) => {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74;
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.join("\r\n ");
};

export const buildIcs = (e: CalendarEvent, now = new Date()): string | null => {
  const r = range(e);
  if (!r) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Dayana Beltran//Eventos gratuitos//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:evento-${e.id}@dayanabeltran.com`,
    `DTSTAMP:${utcStamp(now)}`,
    r.allDay ? `DTSTART;VALUE=DATE:${r.start}` : `DTSTART:${r.start}`,
    r.allDay ? `DTEND;VALUE=DATE:${r.end}` : `DTEND:${r.end}`,
    `SUMMARY:${escapeIcs(e.headline)}`,
    `DESCRIPTION:${escapeIcs(description(e))}`,
    `LOCATION:${escapeIcs(e.locationLabel)}`,
    `URL:${SITE}${e.publicPath}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`${e.headline}: empieza en 30 minutos`)}`,
    "TRIGGER:-PT30M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
};

/** Descarga el .ics en el navegador. */
export const downloadIcs = (e: CalendarEvent) => {
  const ics = buildIcs(e);
  if (!ics) return;
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "evento-dayana-beltran.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
