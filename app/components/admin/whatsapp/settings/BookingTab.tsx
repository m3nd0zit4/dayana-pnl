"use client";

import { CalendarDays, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/app/components/ui/select";
import { Textarea } from "@/app/components/ui/textarea";
import { Toggle } from "@/app/components/ui/toggle";
import type { WhatsAppBookingConfig } from "@/lib/crm/whatsapp-ai-config";
import { TYPING_DELAY, useSettings } from "./context";
import { NumberField } from "./fields";
import SettingRow, { SettingsGroup } from "./SettingRow";
import ToggleRow, { WaSwitch } from "./ToggleRow";

export type CalendarAccountDto = { id: string; email: string | null; displayName: string | null };

const AUTO = "__auto";

const WEEKDAYS = [
  { id: 1, name: "Lunes" },
  { id: 2, name: "Martes" },
  { id: 3, name: "Miércoles" },
  { id: 4, name: "Jueves" },
  { id: 5, name: "Viernes" },
  { id: 6, name: "Sábado" },
  { id: 0, name: "Domingo" },
];

type Hours = WhatsAppBookingConfig["hours"];
type DateHours = WhatsAppBookingConfig["dateHours"];

const dayLabel = (date: string) =>
  new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

/** Hoy en Colombia, AAAA-MM-DD (el mínimo del selector). */
const todayInColombia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());

/**
 * Horario de un día concreto («hoy solo de 5 a 7», «el sábado no agendo»):
 * reemplaza el de ese día de la semana solo en esa fecha. Lo pone también el
 * asistente del panel (`booking_set_day_hours`).
 */
const DateHoursEditor = ({ value, onChange }: { value: DateHours; onChange: (next: DateHours) => void }) => {
  const today = todayInColombia();
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState("17:00");
  const [to, setTo] = useState("19:00");
  const [closed, setClosed] = useState(false);
  const upcoming = value.filter((d) => d.date >= today);
  const valid = date >= today && (closed || from < to);
  const add = () => {
    if (!valid) return;
    onChange(
      [...upcoming.filter((d) => d.date !== date), { date, ranges: closed ? [] : [{ from, to }] }].sort((a, b) => a.date.localeCompare(b.date))
    );
  };
  return (
    <div className="space-y-3">
      {upcoming.length > 0 ? (
        <ul className="divide-y divide-border/60" data-testid="wa-date-hours-list">
          {upcoming.map((d) => (
            <li key={d.date} className="flex min-h-11 items-center gap-3 py-1.5 text-sm">
              <span className="w-48 shrink-0 capitalize">{dayLabel(d.date)}</span>
              <span className="min-w-0 flex-1 text-muted-foreground">
                {d.ranges.length ? d.ranges.map((r) => `${r.from} a ${r.to}`).join(", ") : "No agenda ese día"}
                {d.note ? ` · ${d.note}` : ""}
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Quitar el horario especial del ${dayLabel(d.date)}`}
                onClick={() => onChange(upcoming.filter((x) => x.date !== d.date))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Ningún día con horario especial.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" aria-label="Fecha" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
        <label className="flex items-center gap-2 text-sm">
          <WaSwitch checked={closed} onCheckedChange={setClosed} aria-label="No agendar ese día" />
          No agendar
        </label>
        {!closed && (
          <>
            <Input type="time" aria-label="Desde" value={from} onChange={(e) => setFrom(e.target.value)} className="w-32" />
            <span className="text-xs text-muted-foreground">a</span>
            <Input type="time" aria-label="Hasta" value={to} onChange={(e) => setTo(e.target.value)} className="w-32" />
          </>
        )}
        <Button type="button" size="sm" variant="outline" disabled={!valid} onClick={add}>
          <Plus /> Agregar
        </Button>
      </div>
    </div>
  );
};

/**
 * Pestaña «Horarios y citas»: todo lo que la IA necesita para agendar, en un
 * solo lugar (antes estaba repartido entre Ajustes y Agenda).
 */
const BookingTab = ({ accounts }: { accounts: CalendarAccountDto[] }) => {
  const { config, change, states } = useSettings();
  const b = config.booking;
  const off = !b.enabled;

  const setHours = (hours: Hours) =>
    change(
      "wa-booking-hours",
      "booking.hours",
      [...hours].sort((x, y) => x.weekday - y.weekday || x.from.localeCompare(y.from)),
      TYPING_DELAY
    );

  const setDateHours = (dateHours: DateHours) => change("wa-booking-date-hours", "booking.dateHours", dateHours, 0);

  const setServices = (services: WhatsAppBookingConfig["services"], delay = 0) =>
    change("wa-booking-services", "booking.services", services, delay);

  const accountLabel = (id: string) => {
    if (id === AUTO) return accounts.length > 1 ? "Sin elegir" : "Automático (la única conectada)";
    const a = accounts.find((x) => x.id === id);
    return a ? (a.email ?? a.displayName ?? "Cuenta de Google") : "Cuenta desconectada";
  };

  return (
    <div className="space-y-6">
      <SettingsGroup
        title="Citas por WhatsApp"
        action={
          <Button
            size="sm"
            variant="ghost"
            nativeButton={false}
            render={<Link href="/admin/whatsapp/agenda" />}
            className="text-[#008069] dark:text-[#00a884]"
          >
            <CalendarDays /> Ver agenda
          </Button>
        }
      >
        <ToggleRow
          id="wa-booking-enabled"
          label="La IA agenda citas sola"
          help={b.enabled ? "Agenda en tu Google Calendar y confirma con la persona." : "Te pasa a ti las citas."}
          info="Cambiar o cancelar una cita siempre te la pasa a ti. Si hay bloques «Disponible» en tu calendario, la IA usa esos en vez del horario de abajo."
          state={states["wa-booking-enabled"]}
          checked={b.enabled}
          onChange={(v) => change("wa-booking-enabled", "booking.enabled", v)}
        />
        <SettingRow
          id="wa-booking-account"
          label="Calendario de Google"
          help={
            accounts.length === 0 ? (
              <>
                No hay ninguno conectado.{" "}
                <Link href="/admin/ajustes/google" className="font-medium underline">
                  Conectar Google
                </Link>
              </>
            ) : accounts.length > 1 && !b.accountId ? (
              <span className="text-destructive">Tienes varias cuentas: elige una o la IA no podrá agendar.</span>
            ) : (
              "Dónde crea las citas."
            )
          }
          state={states["wa-booking-account"]}
        >
          <Select
            value={b.accountId || AUTO}
            onValueChange={(v) => change("wa-booking-account", "booking.accountId", v === AUTO || !v ? "" : String(v))}
            disabled={accounts.length === 0}
          >
            <SelectTrigger className="w-full sm:w-64" aria-label="Calendario de Google">
              <SelectValue>{(v: string) => accountLabel(v)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>{accountLabel(AUTO)}</SelectItem>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {accountLabel(a.id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingRow
          id="wa-booking-url"
          htmlFor="wa-booking-url-input"
          label="Enlace para agendar"
          help="Tu página de citas de Google. La IA lo comparte si no agenda ella."
          state={states["wa-booking-url"]}
        >
          <Input
            id="wa-booking-url-input"
            type="url"
            inputMode="url"
            placeholder="https://calendar.app.google/…"
            value={config.bookingUrl}
            aria-invalid={states["wa-booking-url"]?.status === "error" || undefined}
            onChange={(e) => change("wa-booking-url", "bookingUrl", e.target.value.trim(), TYPING_DELAY)}
            className="w-full sm:w-72"
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Qué se puede agendar" className={off ? "opacity-60" : undefined}>
        <SettingRow
          id="wa-booking-services"
          layout="stacked"
          label="Servicios y duración"
          help="La IA elige según la conversación."
          state={states["wa-booking-services"]}
        >
          <ul className="space-y-2">
            {b.services.map((svc, i) => (
              <li key={i} className="flex items-center gap-2">
                <Input
                  aria-label="Nombre del servicio"
                  value={svc.name}
                  onChange={(e) =>
                    setServices(
                      b.services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                      TYPING_DELAY
                    )
                  }
                  className="min-w-0 flex-1 sm:max-w-xs"
                />
                <NumberField
                  min={10}
                  max={240}
                  suffix="min"
                  value={svc.minutes}
                  onChange={(v) =>
                    setServices(
                      b.services.map((x, j) => (j === i ? { ...x, minutes: v } : x)),
                      TYPING_DELAY
                    )
                  }
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Quitar ${svc.name}`}
                  disabled={b.services.length <= 1}
                  onClick={() => setServices(b.services.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
          {b.services.length < 12 && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => setServices([...b.services, { name: "Nuevo servicio", minutes: 60 }])}
            >
              <Plus /> Agregar servicio
            </Button>
          )}
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Cuándo se puede agendar" className={off ? "opacity-60" : undefined}>
        <SettingRow
          id="wa-booking-hours"
          layout="stacked"
          label="Horario de citas (hora de Colombia)"
          info="Solo se usa si no hay bloques «Disponible» en tu Google Calendar."
          state={states["wa-booking-hours"]}
        >
          <ul className="divide-y divide-border/60">
            {WEEKDAYS.map(({ id: weekday, name }) => {
              const range = b.hours.find((h) => h.weekday === weekday);
              const others = b.hours.filter((h) => h.weekday !== weekday);
              const sameDayExtra = b.hours.filter((h) => h.weekday === weekday).slice(1);
              const update = (next: { from?: string; to?: string } | null) =>
                setHours([
                  ...others,
                  ...(next ? [{ weekday, from: "08:00", to: "18:00", ...range, ...next }, ...sameDayExtra] : []),
                ]);
              return (
                <li key={weekday} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-1.5">
                  <label className="flex w-32 items-center gap-2 text-sm">
                    <WaSwitch checked={!!range} onCheckedChange={(v) => update(v ? {} : null)} aria-label={name} />
                    {name}
                  </label>
                  {range ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type="time"
                        aria-label={`${name} desde`}
                        value={range.from}
                        onChange={(e) => update({ from: e.target.value })}
                        className="w-32"
                      />
                      <span className="text-xs text-muted-foreground">a</span>
                      <Input
                        type="time"
                        aria-label={`${name} hasta`}
                        value={range.to}
                        onChange={(e) => update({ to: e.target.value })}
                        className="w-32"
                      />
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">No agenda</span>
                  )}
                </li>
              );
            })}
          </ul>
        </SettingRow>
        <SettingRow
          id="wa-booking-date-hours"
          layout="stacked"
          label="Horario especial de un día (hora de Colombia)"
          help="Ese día la IA solo ofrece y agenda en estas horas. También lo pone el asistente cuando le dices «hoy solo de 5 a 7»."
          state={states["wa-booking-date-hours"]}
        >
          <DateHoursEditor value={b.dateHours ?? []} onChange={setDateHours} />
        </SettingRow>
        <SettingRow
          id="wa-booking-buffer"
          layout="row"
          label="Respiro entre citas"
          help="Minutos libres antes y después de cada cita."
          state={states["wa-booking-buffer"]}
        >
          <NumberField
            min={0}
            max={120}
            suffix="min"
            value={b.bufferMin}
            invalid={states["wa-booking-buffer"]?.status === "error"}
            onChange={(v) => change("wa-booking-buffer", "booking.bufferMin", v, TYPING_DELAY)}
          />
        </SettingRow>
        <SettingRow
          id="wa-booking-notice"
          layout="row"
          label="Antelación mínima"
          help="No ofrece horas más cerca que esto."
          state={states["wa-booking-notice"]}
        >
          <NumberField
            min={0}
            max={168}
            suffix="horas"
            value={b.minNoticeHours}
            invalid={states["wa-booking-notice"]?.status === "error"}
            onChange={(v) => change("wa-booking-notice", "booking.minNoticeHours", v, TYPING_DELAY)}
          />
        </SettingRow>
        <SettingRow
          id="wa-booking-horizon"
          layout="row"
          label="Agenda hasta"
          help="Cuántos días hacia adelante ofrece horas."
          state={states["wa-booking-horizon"]}
        >
          <NumberField
            min={1}
            max={60}
            suffix="días"
            value={b.horizonDays}
            invalid={states["wa-booking-horizon"]?.status === "error"}
            onChange={(v) => change("wa-booking-horizon", "booking.horizonDays", v, TYPING_DELAY)}
          />
        </SettingRow>
        <ToggleRow
          id="wa-booking-meet"
          label="Enlace de Google Meet en cada cita"
          state={states["wa-booking-meet"]}
          checked={b.addMeet}
          onChange={(v) => change("wa-booking-meet", "booking.addMeet", v)}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Qué horas ofrece primero para la llamada gratis"
        description="Siempre horas libres de verdad en tu calendario. Si la persona dice que no puede o cuándo sí puede, la IA vuelve a buscar con eso."
        className={off ? "opacity-60" : undefined}
      >
        <ToggleRow
          id="wa-free-soon"
          label="Hoy o mañana primero"
          help="Si hay espacio hoy o mañana (respetando la antelación mínima), ofrece esas horas antes que las de otros días."
          state={states["wa-free-soon"]}
          checked={config.freeCall.soonFirst}
          onChange={(v) => change("wa-free-soon", "freeCall.soonFirst", v)}
        />
        <SettingRow
          id="wa-free-days"
          layout="stacked"
          label="Días preferidos"
          help={
            config.freeCall.preferredWeekdays.length === 0
              ? "Sin elegir: ofrece el día más cercano con espacio."
              : "Después de hoy y mañana, ofrece primero estos días. Si no hay espacio o la persona no puede, ofrece los otros días de tu horario."
          }
          state={states["wa-free-days"]}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="Días preferidos para la llamada gratis">
            {WEEKDAYS.map(({ id: weekday, name }) => {
              const pressed = config.freeCall.preferredWeekdays.includes(weekday);
              // Un día fuera del horario no se agenda: no tiene sentido preferirlo.
              const inSchedule = b.hours.length === 0 || b.hours.some((h) => h.weekday === weekday);
              return (
                <Toggle
                  key={weekday}
                  variant="outline"
                  size="sm"
                  pressed={pressed}
                  disabled={!inSchedule && !pressed}
                  title={inSchedule ? undefined : "No está en tu horario de citas"}
                  onPressedChange={(on) =>
                    change(
                      "wa-free-days",
                      "freeCall.preferredWeekdays",
                      on
                        ? [...config.freeCall.preferredWeekdays, weekday].sort((x, y) => x - y)
                        : config.freeCall.preferredWeekdays.filter((d) => d !== weekday)
                    )
                  }
                  className="aria-pressed:border-[#00a884] aria-pressed:bg-[#00a884]/10 aria-pressed:text-[#008069] dark:aria-pressed:text-[#00a884]"
                >
                  {name}
                </Toggle>
              );
            })}
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="Te esperan en la sala"
        description="Sesiones pagadas con Meet: un aviso a tu celular, con su nombre, cuando la persona ya entró a la reunión y tú todavía no, o cuando escribe que está esperando o que no la dejan entrar."
      >
        <ToggleRow
          id="wa-session-arrival"
          label="Avisarme cuando me esperan"
          help={
            <>
              Lo de Meet necesita Meet activado en{" "}
              <Link href="/admin/ajustes/google" className="font-medium underline">
                Ajustes → Google
              </Link>
              ; lo que escriba por el chat («ya estoy en la sala», «no me deja entrar») avisa siempre.
            </>
          }
          info="Desde 15 minutos antes hasta 45 minutos después de la hora. Google no avisa de quien pide permiso para entrar: eso solo se sabe si lo escribe. A la persona no se le manda nada. Para que suene en tu celular, activa los avisos desde ese celular en la pestaña «Avisos»."
          state={states["wa-session-arrival"]}
          checked={config.sessionArrival.enabled}
          onChange={(v) => change("wa-session-arrival", "sessionArrival.enabled", v)}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Si no entra a su sesión"
        description="Sesiones pagadas con Meet: si a los minutos de empezar tú estás en la reunión y la persona no entró, le llega un mensaje para reagendar. Tú le confirmas la nueva hora."
      >
        <ToggleRow
          id="wa-no-show"
          label="Mandarle el mensaje para reagendar"
          help={
            <>
              Se mira en Meet quién entró (nunca por lo que diga el chat). Necesita Meet activado en{" "}
              <Link href="/admin/ajustes/google" className="font-medium underline">
                Ajustes → Google
              </Link>
              ; sin eso no se manda nada.
            </>
          }
          info="Una sola vez por sesión. Nunca para la llamada gratis. Si tú no estás en la reunión, no se manda. Fuera de las 24 h desde su último mensaje usa la plantilla «Sesión: no se conectó» (apruébala en Plantillas)."
          state={states["wa-no-show"]}
          checked={config.noShow.enabled}
          onChange={(v) => change("wa-no-show", "noShow.enabled", v)}
        />
        <SettingRow
          id="wa-no-show-minutes"
          layout="row"
          label="A los cuántos minutos"
          help="Desde la hora de la sesión. Entre 5 y 30."
          state={states["wa-no-show-minutes"]}
        >
          <NumberField
            min={5}
            max={30}
            suffix="min"
            value={config.noShow.afterMin}
            disabled={!config.noShow.enabled}
            invalid={states["wa-no-show-minutes"]?.status === "error"}
            onChange={(v) => change("wa-no-show-minutes", "noShow.afterMin", v, TYPING_DELAY)}
          />
        </SettingRow>
        <SettingRow
          id="wa-no-show-message"
          layout="stacked"
          label="El mensaje"
          help="{{nombre}} es su nombre (si no se sabe, se quita) y {{hora}} la hora de la sesión en su zona."
          state={states["wa-no-show-message"]}
        >
          <Textarea
            aria-label="Mensaje para quien no entró a su sesión"
            defaultValue={config.noShow.message}
            rows={3}
            maxLength={600}
            disabled={!config.noShow.enabled}
            onChange={(e) => {
              const message = e.target.value.trim();
              if (message.length >= 10) change("wa-no-show-message", "noShow.message", message, TYPING_DELAY);
            }}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="Recordatorio de la llamada gratis"
        description="El mismo día, antes de la hora: que esté pendiente de tu llamada y tenga un espacio para hablar."
      >
        <ToggleRow
          id="wa-free-reminder"
          label="Recordarle la llamada antes de la hora"
          help="La asistente le escribe «hoy a las 6:15 p. m. Dayana te llamará por WhatsApp a este número…», en su hora. Solo a la llamada gratis, una vez por cita."
          info="Si la llamada se agendó poco antes, no se manda: la confirmación ya le dijo la hora. Fuera de las 24 h desde su último mensaje usa la plantilla «Llamada gratis: recordatorio de hoy» (apruébala en Plantillas). En la Agenda ves si salió."
          state={states["wa-free-reminder"]}
          checked={config.freeCallReminder.enabled}
          onChange={(v) => change("wa-free-reminder", "freeCallReminder.enabled", v)}
        />
        <SettingRow
          id="wa-free-reminder-minutes"
          layout="row"
          label="Cuánto antes"
          help="Entre 30 y 180 minutos."
          state={states["wa-free-reminder-minutes"]}
        >
          <NumberField
            min={30}
            max={180}
            suffix="min"
            value={config.freeCallReminder.minutesBefore}
            disabled={!config.freeCallReminder.enabled}
            invalid={states["wa-free-reminder-minutes"]?.status === "error"}
            onChange={(v) => change("wa-free-reminder-minutes", "freeCallReminder.minutesBefore", v, TYPING_DELAY)}
          />
        </SettingRow>
        <SettingRow
          id="wa-free-reminder-message"
          layout="stacked"
          label="El mensaje"
          help="{{nombre}} es su nombre (si no se sabe, se quita) y {{hora}} la hora de la llamada en su zona, con a. m./p. m. Apodos y corazones se quitan solos."
          state={states["wa-free-reminder-message"]}
        >
          <Textarea
            aria-label="Mensaje del recordatorio de la llamada gratis"
            defaultValue={config.freeCallReminder.message}
            rows={3}
            maxLength={600}
            disabled={!config.freeCallReminder.enabled}
            onChange={(e) => {
              const message = e.target.value.trim();
              if (message.length >= 10) change("wa-free-reminder-message", "freeCallReminder.message", message, TYPING_DELAY);
            }}
          />
        </SettingRow>
        <ToggleRow
          id="wa-unconfirmed-release"
          label="Liberar la llamada si no la confirma"
          help={`Si no contesta el recordatorio del día anterior («Responde SÍ para confirmar»), ${config.unconfirmedRelease.hoursBefore} horas antes la llamada sale de tu calendario y la asistente le escribe que no se realizará, con la comunidad y el evento gratuito, y que si quiere otra, la pida por aquí.`}
          info="No se libera si contestó cualquier cosa, si tú le escribiste, si la pusiste tú en tu calendario o si nunca le llegó el recordatorio. Fuera de las 24 h desde su último mensaje usa la plantilla «Llamada: no se confirmó» (se manda sola a aprobar); mientras no esté aprobada, la llamada sigue. Te llega un aviso cada vez."
          state={states["wa-unconfirmed-release"]}
          checked={config.unconfirmedRelease.enabled}
          onChange={(v) => change("wa-unconfirmed-release", "unconfirmedRelease.enabled", v)}
        />
        <SettingRow
          id="wa-unconfirmed-hours"
          layout="row"
          label="Cuántas horas antes se libera"
          help="Entre 1 y 12 horas antes de la llamada."
          state={states["wa-unconfirmed-hours"]}
        >
          <NumberField
            min={1}
            max={12}
            suffix="h"
            value={config.unconfirmedRelease.hoursBefore}
            disabled={!config.unconfirmedRelease.enabled}
            invalid={states["wa-unconfirmed-hours"]?.status === "error"}
            onChange={(v) => change("wa-unconfirmed-hours", "unconfirmedRelease.hoursBefore", v, TYPING_DELAY)}
          />
        </SettingRow>
      </SettingsGroup>
    </div>
  );
};

export default BookingTab;
