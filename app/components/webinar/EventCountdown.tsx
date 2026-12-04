"use client";

import { LiveNowPill, useCountdownNow } from "@/app/components/campana/Countdown";
import { EVENT_LIVE_MINUTES, eventPhase, eventPhaseFor, type EventPhase } from "@/app/components/campana/EventPhase";

/**
 * Cuenta regresiva de un evento gratuito con los tres estados de la
 * referencia: antes de empezar cuenta; desde la hora de inicio y durante
 * `liveMinutes` dice «En vivo ahora» (con un punto que late); después
 * desaparece. Reloj, pastilla y fases son los de `campana/Countdown` y
 * `campana/EventPhase` (inicio y /enlaces hacen lo mismo). En el servidor y al
 * hidratar el reloj vale `null` (marcadores «–»), así el HTML coincide.
 */
export const useEventNow = useCountdownNow;

export { EVENT_LIVE_MINUTES, LiveNowPill, eventPhase, type EventPhase };

/** Fase del evento ahora (o `null` si no hay hora de inicio válida). */
export const useEventPhase = (to: string | null, liveMinutes = EVENT_LIVE_MINUTES): EventPhase | null =>
  eventPhaseFor(to, useEventNow(), liveMinutes);

const pad = (n: number) => String(n).padStart(2, "0");

const split = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
};

type Props = {
  /** ISO de inicio del evento (con hora). */
  to: string;
  label?: string;
  className?: string;
  /**
   * `boxes` (por defecto): cajas grandes con días/horas/min/seg.
   * `compact`: cajas pequeñas. `inline`: una línea («2 d 04:12:33»), para la
   * franja de arriba y la barra fija.
   */
  variant?: "boxes" | "compact" | "inline";
  liveMinutes?: number;
};

const EventCountdown = ({
  to,
  label = "Empieza en",
  className = "",
  variant = "boxes",
  liveMinutes = EVENT_LIVE_MINUTES,
}: Props) => {
  const now = useEventNow();
  const start = Date.parse(to);
  if (Number.isNaN(start)) return null;
  const phase = eventPhase(start, now, liveMinutes);
  if (phase === "after") return null;
  if (phase === "live") return <LiveNowPill className={className} />;

  const parts = now === null ? null : split(start - now);
  const spoken = parts
    ? `${label} ${parts.days} días, ${parts.hours} horas y ${parts.minutes} minutos`
    : label;

  if (variant === "inline") {
    const text = parts
      ? `${parts.days > 0 ? `${parts.days} d ` : ""}${pad(parts.hours)}:${pad(parts.minutes)}:${pad(parts.seconds)}`
      : "–:–:–";
    return (
      <span role="timer" aria-label={spoken} className={`inline-flex items-baseline gap-2 ${className}`}>
        <span aria-hidden="true" className="font-[font1] opacity-80">
          {label}
        </span>
        <span aria-hidden="true" className="font-[font2] tabular-nums">
          {text}
        </span>
      </span>
    );
  }

  const compact = variant === "compact";
  const cells: { key: keyof ReturnType<typeof split>; unit: string }[] = [
    { key: "days", unit: "días" },
    { key: "hours", unit: "horas" },
    { key: "minutes", unit: "min" },
    { key: "seconds", unit: "seg" },
  ];

  return (
    <div className={className}>
      <p className="font-[font1] text-sm opacity-80" aria-hidden="true">
        {label}
      </p>
      <div role="timer" aria-label={spoken} className={`mt-2 flex items-stretch ${compact ? "gap-1.5" : "gap-2 sm:gap-3"}`}>
        {cells.map((c) => (
          <span
            key={c.key}
            aria-hidden="true"
            className={`flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-current/20 bg-current/[0.06] ${
              compact ? "min-w-[3.1rem] px-2 py-1.5" : "min-w-[3.9rem] px-2.5 py-2.5 sm:min-w-[5rem] sm:py-3"
            }`}
          >
            <span className={`font-[font2] tabular-nums leading-none ${compact ? "text-xl" : "text-3xl sm:text-5xl"}`}>
              {parts ? (c.key === "days" ? String(parts.days) : pad(parts[c.key])) : "–"}
            </span>
            <span className="mt-1 font-[font1] text-[0.7rem] leading-none opacity-80">{c.unit}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

export default EventCountdown;
