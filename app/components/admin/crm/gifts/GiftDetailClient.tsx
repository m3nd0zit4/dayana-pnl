"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Link2, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/app/components/ui/alert";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Progress } from "@/app/components/ui/progress";
import { DEFAULT_CAMPAIGN_REMINDER, type CampaignResults } from "@/lib/crm/gifts/campaign";
import type { GiftDetail } from "@/lib/crm/gifts/send";
import { GIFT_CHANNEL_LABEL, type GiftProgress } from "@/lib/crm/gifts/types";
import CrmPageHeader from "../CrmPageHeader";
import CrmPageShell from "../CrmPageShell";
import { useCrm } from "../CrmProvider";
import SearchableSelect from "../SearchableSelect";
import {
  CrmDataList,
  CrmDataListRow,
  CrmEmptyState,
  CrmErrorState,
  CrmFilterBar,
  CrmLoadingState,
  CrmSearchInput,
} from "../ui";
import { channelsLabel, DELIVERY_STATUS, fmtSize, giftDate, n, readMessage, reasonLabel, SEND_STATUS } from "./gift-ui";

type Detail = GiftDetail & { canSend: boolean; results?: CampaignResults | null };

const STEP_DELAY_MS = 400;
const MAX_IDLE_STEPS = 2;

const STATUS_FILTER = [
  { value: "all", label: "Todos los estados" },
  { value: "SENT", label: "Enviados" },
  { value: "SKIPPED", label: "Sin canal" },
  { value: "FAILED", label: "Fallaron" },
  { value: "PENDING", label: "Pendientes" },
];

const Stat = ({ label, value }: { label: string; value: number }) => (
  <Card size="sm">
    <CardContent>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold">{n(value)}</p>
    </CardContent>
  </Card>
);

const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

const GiftDetailClient = ({ id, autoSend }: { id: string; autoSend: boolean }) => {
  const { toast, confirm } = useCrm();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [progress, setProgress] = useState<GiftProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [stoppedNote, setStoppedNote] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const runningRef = useRef(false);
  const cancelRef = useRef(false);
  const startedRef = useRef(false);

  const load = useCallback(async (): Promise<Detail | null> => {
    const res = await fetch(`/api/admin/gifts/${encodeURIComponent(id)}`).catch(() => null);
    if (!res?.ok) return null;
    return (await res.json()) as Detail;
  }, [id]);

  useEffect(() => {
    let live = true;
    setError(null);
    load().then((d) => {
      if (!live) return;
      if (d) setDetail(d);
      else setError("No se pudo cargar el regalo.");
    });
    return () => {
      live = false;
    };
  }, [load, tick]);

  useEffect(
    () => () => {
      cancelRef.current = true;
    },
    []
  );

  /** Pide tandas hasta terminar. Se puede reabrir: el servidor sigue donde quedó y nada sale dos veces. */
  const run = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    cancelRef.current = false;
    setRunning(true);
    setStoppedNote(null);
    let idle = 0;
    let last: GiftProgress | null = null;
    try {
      for (;;) {
        if (cancelRef.current) break;
        const res = await fetch(`/api/admin/gifts/${encodeURIComponent(id)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "next" }),
        }).catch(() => null);
        if (!res?.ok) throw new Error(await readMessage(res, "El envío se interrumpió."));
        const p = (await res.json()) as GiftProgress;
        const done = (x: GiftProgress) => x.sent + x.failed + x.skipped;
        const moved = !last || done(p) !== done(last) || p.pending !== last.pending;
        last = p;
        setProgress(p);
        if (p.status !== "SENDING") break;
        if (p.emailBlockedUntil && !moved) {
          setStoppedNote(
            `El correo se detuvo por la cuota de Resend hasta ${hour(p.emailBlockedUntil)}; lo demás siguió. Vuelve a abrir esta página después para continuar.`
          );
          break;
        }
        idle = p.stalled || !moved ? idle + 1 : 0;
        if (idle >= MAX_IDLE_STEPS) {
          setStoppedNote(
            "El envío no avanza: puede que esté saliendo desde otra ventana o que un intento se haya cortado. Vuelve a abrir esta página en unos minutos: a nadie le llega dos veces."
          );
          break;
        }
        await new Promise((r) => setTimeout(r, STEP_DELAY_MS));
      }
      if (last?.status === "DONE") toast(`Regalo enviado a ${n(last.sent)} ${last.sent === 1 ? "persona" : "personas"}.`);
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "El envío se interrumpió. Vuelve a abrir esta página para continuar.", "error");
    } finally {
      runningRef.current = false;
      setRunning(false);
      const fresh = await load();
      if (fresh) setDetail(fresh);
    }
  }, [id, load, toast]);

  // Reanuda el envío al abrir la página (también con ?enviar=1) si sigue en curso.
  useEffect(() => {
    if (!detail || startedRef.current) return;
    if (detail.status === "SENDING" && detail.canSend) {
      startedRef.current = true;
      void run();
    } else if (autoSend) {
      startedRef.current = true;
    }
  }, [detail, autoSend, run]);

  // Campaña: un recordatorio a quien no respondió (30-nov).
  const remind = () =>
    confirm({
      title: "¿Recordarle la campaña a quien no respondió?",
      message: `Le llega solo a quien la recibió, no escribió nada desde entonces y no se dio de baja: «${DEFAULT_CAMPAIGN_REMINDER}» con la misma imagen. Un solo recordatorio por campaña.`,
      confirmLabel: "Enviar recordatorio",
      onConfirm: async () => {
        const res = await fetch(`/api/admin/gifts/${encodeURIComponent(id)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "remind", message: DEFAULT_CAMPAIGN_REMINDER }),
        }).catch(() => null);
        if (!res?.ok) {
          toast(await readMessage(res, "No se pudo crear el recordatorio."), "error");
          return;
        }
        const data = (await res.json()) as { id: string };
        window.location.assign(`/admin/regalos/${data.id}?enviar=1`);
      },
    });

  const cancel = () =>
    confirm({
      title: "¿Cancelar el envío?",
      message: "A quienes no les ha llegado todavía no se les enviará. Lo ya enviado no se puede deshacer.",
      confirmLabel: "Cancelar envío",
      destructive: true,
      onConfirm: async () => {
        cancelRef.current = true;
        const res = await fetch(`/api/admin/gifts/${encodeURIComponent(id)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
        }).catch(() => null);
        if (!res?.ok) {
          toast(await readMessage(res, "No se pudo cancelar el envío."), "error");
          return;
        }
        toast("Envío cancelado: a quienes faltaban no se les escribió.", "info");
        setProgress(null);
        const fresh = await load();
        if (fresh) setDetail(fresh);
      },
    });

  const rows = useMemo(() => {
    if (!detail) return [];
    const needle = q.trim().toLowerCase();
    return detail.deliveries.filter(
      (d) => (status === "all" || d.status === status) && (!needle || d.name.toLowerCase().includes(needle))
    );
  }, [detail, q, status]);

  if (error) {
    return (
      <CrmPageShell>
        <CrmPageHeader title="Campaña o regalo" backHref="/admin/regalos" backLabel="Campañas" />
        <CrmErrorState message={error} onRetry={() => setTick((t) => t + 1)} />
      </CrmPageShell>
    );
  }
  if (!detail) {
    return (
      <CrmPageShell>
        <CrmPageHeader title="Campaña o regalo" backHref="/admin/regalos" backLabel="Campañas" />
        <CrmLoadingState rows={4} />
      </CrmPageShell>
    );
  }

  const st = SEND_STATUS[detail.status];
  const live = progress ?? {
    status: detail.status,
    total: detail.total,
    sent: detail.sent,
    failed: detail.failed,
    skipped: detail.skipped,
  };
  const processed = live.sent + live.failed + live.skipped;
  const pct = live.total ? Math.min(100, Math.round((processed / live.total) * 100)) : 100;
  const sending = detail.status === "SENDING";

  return (
    <CrmPageShell>
      <CrmPageHeader
        title={detail.title}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant="outline" className={st.className}>
              {st.label}
            </Badge>
            <span>
              {giftDate(detail.createdAt)} · {channelsLabel(detail.channels)} · {detail.channelMode === "first" ? "un canal por persona" : "todos los canales"}
            </span>
          </span>
        }
        backHref="/admin/regalos"
        backLabel="Campañas"
        secondaryActions={
          <>
            {detail.canSend && sending ? (
              <Button type="button" variant="destructive" size="sm" onClick={cancel}>
                Cancelar envío
              </Button>
            ) : null}
            {detail.canSend && detail.kind === "campana" && !sending ? (
              <Button type="button" size="sm" variant="outline" onClick={remind}>
                Recordar a quien no respondió
              </Button>
            ) : null}
            {detail.canSend ? (
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/admin/regalos/nuevo?desde=${detail.id}`} />}>
                <Send aria-hidden />
                Enviar a las nuevas
              </Button>
            ) : null}
          </>
        }
      />

      {detail.kind === "campana" && detail.results ? (
        <Card>
          <CardHeader>
            <CardTitle>Resultados de la campaña</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {(
                [
                  ["Le llegó", detail.results.sent],
                  ["Respondieron", detail.results.replied],
                  ["Llamadas agendadas", detail.results.booked],
                  ["Pagaron", detail.results.paid],
                  ["Pasadas a Dayana", detail.results.handedOff],
                  ["No quieren promociones", detail.results.optedOut],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-semibold">{n(value)}</dd>
                </div>
              ))}
            </dl>
            {detail.offer ? <p className="mt-3 text-xs text-muted-foreground">Lo que la asistente puede decir: {detail.offer}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {sending ? (
        <Card>
          <CardContent className="space-y-2">
            <Progress value={pct} />
            <p className="text-sm text-muted-foreground">
              {n(processed)} de {n(live.total)} · {running ? "enviando, deja esta página abierta…" : "en pausa"}
            </p>
            {!running && detail.canSend ? (
              <Button type="button" size="sm" variant="outline" onClick={() => void run()}>
                Continuar el envío
              </Button>
            ) : null}
            {!detail.canSend ? <p className="text-xs text-muted-foreground">Solo la dueña puede continuar el envío.</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {stoppedNote ? (
        <Alert variant="warning">
          <AlertDescription>{stoppedNote}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Enviados" value={live.sent} />
        <Stat label="Abrieron su regalo" value={detail.opened} />
        <Stat label="Sin canal" value={live.skipped} />
        <Stat label="Fallaron" value={live.failed} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>El regalo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="whitespace-pre-wrap text-sm">{detail.message}</p>
          {detail.links.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {detail.links.map((l) => (
                <li key={l.url} className="flex items-center gap-2">
                  <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:underline">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {detail.files.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {detail.files.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{f.filename}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmtSize(f.size)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <CrmFilterBar count={`${n(rows.length)} ${rows.length === 1 ? "persona" : "personas"}`}>
        <CrmSearchInput value={q} onChange={setQ} placeholder="Buscar por nombre…" />
        <SearchableSelect
          id="gift-status"
          label="Estado"
          hideLabel
          value={status}
          options={STATUS_FILTER}
          onChange={setStatus}
          className="w-full sm:w-48"
        />
      </CrmFilterBar>

      {rows.length === 0 ? (
        <CrmEmptyState title="Nadie coincide" description="Prueba con otro nombre u otro estado." />
      ) : (
        <CrmDataList>
          {rows.map((d) => {
            const ds = DELIVERY_STATUS[d.status] ?? { label: d.status, className: "" };
            const why = reasonLabel(d.reason);
            return (
              <CrmDataListRow key={d.id}>
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/admin/contacts/${d.contactId}`} className="font-medium text-foreground hover:underline">
                    {d.name}
                  </Link>
                  {why ? <p className="mt-0.5 text-xs text-muted-foreground">{why}</p> : null}
                  {d.error ? <p className="mt-0.5 text-xs text-muted-foreground">{d.error}</p> : null}
                  {d.tags.length > 0 ? (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {d.tags.map((t, i) => (
                        // Texto propio y no `Badge`: el Badge centra su contenido y, al
                        // truncar, cortaba la etiqueta por la izquierda.
                        <span
                          key={`${t.source}-${t.id ?? i}`}
                          title={t.label}
                          className="max-w-full truncate rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground"
                        >
                          {t.label}
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground sm:w-24">{GIFT_CHANNEL_LABEL[d.channel]}</p>
                <div className="sm:w-28">
                  <Badge variant="outline" className={ds.className}>
                    {ds.label}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground sm:w-36">{d.openedAt ? `Abrió · ${giftDate(d.openedAt)}` : ""}</p>
              </CrmDataListRow>
            );
          })}
        </CrmDataList>
      )}
    </CrmPageShell>
  );
};

export default GiftDetailClient;
