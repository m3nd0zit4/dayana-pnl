"use client";

import { useSyncExternalStore } from "react";
import { EVENT_LIVE_MINUTES, eventPhase } from "./EventPhase";

/**
 * Cuenta regresiva de la campaña (inicio y /enlaces) y reloj compartido con la
 * de la página del evento (`webinar/EventCountdown`). Fases en `EventPhase.ts`:
 * antes de la hora cuenta; al llegar a 0 (sin recargar: el tic de cada segundo
 * cruza la hora) dice «En vivo ahora» con un punto que late durante
 * `liveMinutes`; después no pinta nada.
 *
 * Un solo `setInterval` para todas las cuentas de la página. En el servidor y
 * durante la hidratación vale `null`, así que el HTML del servidor y el primer
 * render del navegador coinciden (marcadores «–»).
 */
let nowMs: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!timer) {
    nowMs = Date.now();
    timer = setInterval(() => {
      nowMs = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
      nowMs = null;
    }
  };
};

/** La hora actual (ms) del reloj compartido, `null` en el servidor y al hidratar. */
export const useCountdownNow = () =>
  useSyncExternalStore(
    subscribe,
    () => nowMs,
    () => null
  );

/** Pastilla «En vivo ahora» con el punto que late (quieto sin movimiento). */
export const LiveNowPill = ({ className = "" }: { className?: string }) => (
  <span
    role="status"
    className={`inline-flex items-center gap-2 rounded-full border border-current/25 bg-current/[0.08] px-3.5 py-1.5 font-[font2] text-sm ${className}`}
  >
    <span aria-hidden="true" className="relative flex h-2.5 w-2.5">
      <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--cmp-accent)] opacity-70 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--cmp-accent)]" />
    </span>
    En vivo ahora
  </span>
);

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
  /** ISO de inicio. Sólo se pinta si la campaña trae `countdownTo`. */
  to: string;
  label?: string;
  className?: string;
  /** `inline`: fila compacta (tarjeta de /enlaces). */
  compact?: boolean;
  /** Minutos de «En vivo ahora» desde la hora de inicio. */
  liveMinutes?: number;
};

const Countdown = ({
  to,
  label = "Empieza en",
  className = "",
  compact = false,
  liveMinutes = EVENT_LIVE_MINUTES,
}: Props) => {
  const now = useCountdownNow();
  const target = Date.parse(to);
  if (Number.isNaN(target)) return null;

  const phase = eventPhase(target, now, liveMinutes);
  if (phase === "after") return null;
  if (phase === "live") {
    // Envoltorio para conservar el margen/alineación que trae `className`.
    return (
      <div className={className}>
        <LiveNowPill />
      </div>
    );
  }

  const parts = now === null ? null : split(target - now);
  const cells: { key: keyof ReturnType<typeof split>; unit: string }[] = [
    { key: "days", unit: "días" },
    { key: "hours", unit: "horas" },
    { key: "minutes", unit: "min" },
    { key: "seconds", unit: "seg" },
  ];

  const spoken = parts
    ? `${label} ${parts.days} días, ${parts.hours} horas y ${parts.minutes} minutos`
    : label;

  return (
    <div className={className}>
      <p className="font-[font1] text-sm opacity-80" aria-hidden="true">
        {label}
      </p>
      <div
        role="timer"
        aria-label={spoken}
        className={`mt-2 flex items-stretch ${compact ? "gap-1.5" : "gap-2 sm:gap-3"}`}
      >
        {cells.map((c) => (
          <span
            key={c.key}
            aria-hidden="true"
            className={`flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-current/20 bg-current/[0.06] ${
              compact ? "min-w-[3.1rem] px-2 py-1.5" : "min-w-[3.6rem] px-2.5 py-2 sm:min-w-[4.25rem]"
            }`}
          >
            <span
              className={`font-[font2] tabular-nums leading-none ${
                compact ? "text-xl" : "text-2xl sm:text-3xl"
              }`}
            >
              {parts ? (c.key === "days" ? String(parts.days) : pad(parts[c.key])) : "–"}
            </span>
            <span className="mt-1 font-[font1] text-[0.7rem] leading-none opacity-80">{c.unit}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

export default Countdown;
