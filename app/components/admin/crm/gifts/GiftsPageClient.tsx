"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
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
        if (live) setError("No se pudieron cargar los regalos.");
      });
    return () => {
      live = false;
    };
  }, [preview, tick]);

  const goNew = () => router.push("/admin/regalos/nuevo");

  return (
    <CrmPageShell>
      <CrmPageHeader
        title="Regalos"
        description="Entrega grabaciones, audios y material a quienes se registraron o pagaron. No es marketing: es dar algo."
        action={canSend ? <CrmNewButton label="Nuevo regalo" icon={Gift} onClick={goNew} /> : undefined}
      />

      {error ? (
        <CrmErrorState message={error} onRetry={() => setTick((t) => t + 1)} />
      ) : !rows ? (
        <CrmLoadingState rows={4} />
      ) : rows.length === 0 ? (
        <CrmEmptyState
          icon={Gift}
          title="Aún no has enviado regalos"
          description="Cuando regales una grabación o un material, aparece aquí con quién lo recibió y quién lo abrió."
          action={
            canSend ? (
              <Button size="sm" nativeButton={false} render={<Link href="/admin/regalos/nuevo" />}>
                Nuevo regalo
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
                    {giftDate(g.createdAt)} · {channelsLabel(g.channels)}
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
