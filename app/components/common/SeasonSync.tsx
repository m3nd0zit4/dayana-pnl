"use client";

import { useEffect } from "react";
import { applyTemporada, temporadaFrom, vistaFromSearch } from "@/lib/site-campaign/temporada";

/**
 * Corrige la temporada del menú y la transición con lo que dice el servidor
 * (ver `lib/site-campaign/temporada.ts`). Una vez por carga; nunca falla.
 */
export default function SeasonSync() {
  useEffect(() => {
    // Vista previa (`?vista=`): la fija el script del <head>; no la pisa.
    if (vistaFromSearch(window.location.search)) return;
    let cancelled = false;
    fetch("/api/campana/anuncio")
      .then((r) => (r.ok ? (r.json() as Promise<{ design?: string | null }>) : null))
      .then((p) => {
        if (!cancelled && p) applyTemporada(temporadaFrom(p.design));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
