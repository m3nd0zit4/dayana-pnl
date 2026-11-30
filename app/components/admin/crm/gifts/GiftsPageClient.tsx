"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Gift, Megaphone } from "lucide-react";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import type { GiftListRow } from "@/lib/crm/gifts/send";
import CrmNewButton from "../CrmNewButton";
import CrmPageHeader from "../CrmPageHeader";
import CrmPageShell from "../CrmPageShell";
import { CrmDataList, CrmDataListRow, CrmEmptyState, CrmErrorState, CrmLoadingState } from "../ui";
import { channelsLabel, giftDate, n, SEND_STATUS } from "./gift-ui";

const now = new Date().toISOString();
const PREVIEW: GiftListRow[] = [
  {
    id: "g1",
    title: "La grabación del taller",
    status: "DONE",
    channels: ["whatsapp", "email"],
    total: 20,
    sent: 16,
    failed: 1,
    skipped: 3,
    opened: 9,
    createdAt: now,
    originId: null,
    kind: "regalo",
    offer: null,
    endsAt: null,
  },
  {
    id: "c1",
    title: "Black Friday 2026",
    status: "DONE",
    channels: ["whatsapp"],
    total: 120,
    sent: 112,
    failed: 2,
    skipped: 6,
    opened: 0,
    createdAt: now,
    originId: null,
    kind: "campana",
    offer: "Promoción de Black Friday en las sesiones 1 a 1.",
    endsAt: now,
  },
];

const counts = (g: GiftListRow) =>
  [
    `${n(g.sent)} ${g.sent === 1 ? "enviado" : "enviados"}`,
    g.skipped > 0 ? `${n(g.skipped)} sin canal` : null,
    g.failed > 0 ? `${n(g.failed)} ${g.failed === 1 ? "falló" : "fallaron"}` : null,
    g.opened > 0 ? `${n(g.opened)} ${g.opened === 1 ? "abrió" : "abrieron"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

const GiftsPageClient = ({ preview }: { preview: boolean }) => {
  const router = useRouter();
  const [fetched, setRows] = useState<GiftListRow[] | null>(null);
  const rows = preview ? PREVIEW : fetched;
  const [canSend, setCanSend] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (preview) return;
    let live = true;
    setError(null);
    fetch("/api/admin/gifts")
      .then((r) => {
        if (!r.ok) throw new Error("load_failed");
        return r.json() as Promise<{ gifts: GiftListRow[]; canSend: boolean }>;
      })
      .then((d) => {
        if (!live) return;
        setRows(d.gifts ?? []);
        setCanSend(Boolean(d.canSend));
      })
      .catch(() => {
        if (live) setError("No se pudieron cargar las campañas y los regalos.");
      });
    return () => {
      live = false;
    };
  }, [preview, tick]);

  const goNew = () => router.push("/admin/regalos/nuevo");
  const goNewCampaign = () => router.push("/admin/regalos/nuevo?tipo=campana");

  return (
    <CrmPageShell>
      <CrmPageHeader
        title="Campañas"
        description="Campañas de venta por WhatsApp (la asistente atiende las respuestas y le pasa a Dayana lo que no sepa) y regalos para quienes se registraron."
        action={canSend ? <CrmNewButton label="Nueva campaña" icon={Megaphone} onClick={goNewCampaign} /> : undefined}
      />
      {canSend ? (
        <div className="-mt-2 flex justify-end">
          <Button size="sm" variant="outline" onClick={goNew}>
            <Gift aria-hidden />
            Nuevo regalo
          </Button>
        </div>
      ) : null}

      {error ? (
        <CrmErrorState message={error} onRetry={() => setTick((t) => t + 1)} />
      ) : !rows ? (
        <CrmLoadingState rows={4} />
      ) : rows.length === 0 ? (
        <CrmEmptyState
          icon={Gift}
          title="Aún no has enviado campañas ni regalos"
          description="Cuando envíes una campaña o regales un material, aparece aquí con quién lo recibió."
          action={
            canSend ? (
              <Button size="sm" nativeButton={false} render={<Link href="/admin/regalos/nuevo?tipo=campana" />}>
                Nueva campaña
              </Button>
            ) : undefined
          }
        />
      ) : (
        <CrmDataList>
          {rows.map((g) => {
            const st = SEND_STATUS[g.status];
            return (
              <CrmDataListRow key={g.id}>
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/admin/regalos/${g.id}`} className="font-medium text-foreground hover:underline">
                    {g.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {g.kind === "campana" ? "Campaña" : "Regalo"} · {giftDate(g.createdAt)} · {channelsLabel(g.channels)}
                    {g.kind === "campana" && g.endsAt ? ` · vence ${giftDate(g.endsAt)}` : ""}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground sm:w-72">{counts(g)}</p>
                <div className="sm:w-24">
                  <Badge variant="outline" className={st.className}>
                    {st.label}
                  </Badge>
                </div>
              </CrmDataListRow>
            );
          })}
        </CrmDataList>
      )}
    </CrmPageShell>
  );
};

export default GiftsPageClient;
