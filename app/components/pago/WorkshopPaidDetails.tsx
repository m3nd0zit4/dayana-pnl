"use client";

import { CalendarPlus, Download, Laptop, MessageCircle, NotebookPen } from "lucide-react";
import LocalScheduleChips from "@/app/components/datetime/LocalScheduleChips";
import { downloadIcs, googleCalendarUrl, type CalendarEvent } from "@/app/components/webinar/event-calendar";

export type WorkshopPaidView = {
  title: string;
  startsAtIso: string | null;
  startsAtHasTime: boolean;
  dateLabel: string | null;
  scheduleLabel: string | null;
  /** Para «Agregar al calendario» (sólo si el taller aún no empieza). */
  calendar: CalendarEvent | null;
};

type Props = {
  workshop: WorkshopPaidView;
  userCountry?: string | null;
};

const chip =
  "inline-flex items-center gap-2 rounded-full border border-[var(--cmp-line)] px-3.5 py-2 font-[font1] text-sm";

/**
 * Lo propio del taller en `/pago/exito` (sólo presentación, debajo del
 * resumen del pago): cuándo es (en la hora de quien mira), guardarlo en el
 * calendario y qué preparar. Sin ofertas ni nada que vender: ya compró.
 */
const WorkshopPaidDetails = ({ workshop, userCountry }: Props) => {
  const gcal = workshop.calendar ? googleCalendarUrl(workshop.calendar) : null;
  const calendar = workshop.calendar;
  const label = "font-[font2] text-xs uppercase tracking-[0.18em] text-[var(--cmp-accent)]";

  return (
    <div className="mb-8 space-y-7">
      <div>
        <p className={label}>Cuándo es</p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          {workshop.startsAtIso ? (
            <LocalScheduleChips
              startsAtIso={workshop.startsAtIso}
              hasTime={workshop.startsAtHasTime}
              userCountry={userCountry}
              chipClassName={chip}
            />
          ) : (
            <>
              {workshop.dateLabel ? <span className={`${chip} capitalize`}>{workshop.dateLabel}</span> : null}
              {workshop.scheduleLabel ? <span className={chip}>{workshop.scheduleLabel}</span> : null}
              {!workshop.dateLabel && !workshop.scheduleLabel ? (
                <span className={chip}>Dayana te confirma la fecha por WhatsApp</span>
              ) : null}
            </>
          )}
          <span className={chip}>
            <Laptop aria-hidden="true" className="h-4 w-4 text-[var(--cmp-accent)]" />
            En vivo · Online
          </span>
        </div>
      </div>

      {calendar && gcal ? (
        <div>
          <p className={label}>Guárdalo en tu calendario</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <a href={gcal} target="_blank" rel="noopener noreferrer" className="cmp-btn-soft">
              <CalendarPlus aria-hidden="true" className="h-5 w-5" />
              Google Calendar
              <span className="sr-only"> (se abre en otra pestaña)</span>
            </a>
            <button type="button" onClick={() => downloadIcs(calendar)} className="cmp-btn-soft">
              <Download aria-hidden="true" className="h-5 w-5" />
              Apple u Outlook (.ics)
            </button>
          </div>
        </div>
      ) : null}

      <div>
        <p className={label}>Qué preparar</p>
        <ul className="mt-3 space-y-2.5 font-[font1] text-sm leading-relaxed sm:text-base">
          <li className="flex items-start gap-3">
            <MessageCircle aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[var(--cmp-accent)]" />
            <span>El enlace para entrar te llega por correo y por WhatsApp antes de empezar.</span>
          </li>
          <li className="flex items-start gap-3">
            <Laptop aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[var(--cmp-accent)]" />
            <span>Conéctate unos minutos antes, mejor desde el computador.</span>
          </li>
          <li className="flex items-start gap-3">
            <NotebookPen aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[var(--cmp-accent)]" />
            <span>Un lugar tranquilo, algo para escribir y este tiempo sólo para ti.</span>
          </li>
        </ul>
      </div>
    </div>
  );
};

export default WorkshopPaidDetails;
