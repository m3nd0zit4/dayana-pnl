/**
 * Las fases de un evento con hora de inicio, compartidas por las cuentas
 * regresivas de la página del evento (`EventCountdown`) y de la campaña
 * (`campana/Countdown`, inicio y /enlaces):
 *
 * - `pending`: aún no hay reloj (servidor e hidratación).
 * - `before`: falta para empezar → cuenta regresiva.
 * - `live`: desde la hora de inicio y durante `liveMinutes` → «En vivo ahora».
 * - `after`: ya pasó → no se pinta nada.
 */
export type EventPhase = "pending" | "before" | "live" | "after";

/** Minutos que se considera «en vivo» desde la hora de inicio. */
export const EVENT_LIVE_MINUTES = 120;

export const eventPhase = (startMs: number, now: number | null, liveMinutes = EVENT_LIVE_MINUTES): EventPhase => {
  if (now === null) return "pending";
  if (now < startMs) return "before";
  if (now < startMs + liveMinutes * 60_000) return "live";
  return "after";
};

/** Fase a partir del ISO de inicio (`null` si no hay hora válida). */
export const eventPhaseFor = (to: string | null, now: number | null, liveMinutes = EVENT_LIVE_MINUTES): EventPhase | null => {
  if (!to) return null;
  const start = Date.parse(to);
  if (Number.isNaN(start)) return null;
  return eventPhase(start, now, liveMinutes);
};
