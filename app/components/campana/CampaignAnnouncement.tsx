"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import type { CampaignDesign, ResolvedCampaign } from "@/lib/site-campaign/rules";
import { announcementAllowedOn, BOOK_PATH } from "@/lib/site-campaign/announcement-path";
import CampaignCta from "./CampaignCta";

type Announcement = NonNullable<ResolvedCampaign["announcement"]>;
type Payload = {
  design: CampaignDesign | null;
  announcement: Announcement | null;
  targetPath: string | null;
  /** Paleta y forma del botón del diseño (null en respuestas viejas en caché). */
  style?: Pick<ResolvedCampaign["style"], "palette" | "buttonShape"> | null;
};

const STORAGE_PREFIX = "campana.anuncio.";
const TRACK_SOURCE = "anuncio-campana";

/** Una sola petición por visita, compartida entre navegaciones. */
let payloadPromise: Promise<Payload | null> | null = null;
const loadPayload = () => {
  payloadPromise ??= fetch("/api/campana/anuncio")
    .then((r) => (r.ok ? (r.json() as Promise<Payload>) : null))
    .catch(() => null);
  return payloadPromise;
};

const storageKey = (design: CampaignDesign) => `${STORAGE_PREFIX}${design}`;

const recentlyDismissed = (design: CampaignDesign, everyHours: number): boolean => {
  try {
    const raw = window.localStorage.getItem(storageKey(design));
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) && Date.now() - at < everyHours * 3_600_000;
  } catch {
    return false;
  }
};

const remember = (design: CampaignDesign) => {
  try {
    window.localStorage.setItem(storageKey(design), String(Date.now()));
  } catch {
    /* modo privado sin almacenamiento: puede volver a salir */
  }
};

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Anuncio de la campaña que aparece al bajar por la página (como una tarjeta
 * de «lo último»): pide los datos una vez tras el primer scroll o en reposo,
 * comprueba si esta página lo admite y lo muestra cuando la persona ha bajado
 * `scrollPercent` % hacia abajo. Al cerrarlo o pulsar el botón no vuelve a
 * salir en `everyHours` horas.
 */
const CampaignAnnouncement = () => {
  const pathname = usePathname() ?? "/";
  const [payload, setPayload] = useState<Payload | null>(null);
  const [openOn, setOpenOn] = useState<string | null>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // 1) Cargar tras el primer scroll o cuando el navegador quede libre.
  useEffect(() => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      window.removeEventListener("scroll", go);
      void loadPayload().then((p) => setPayload(p));
    };
    window.addEventListener("scroll", go, { passive: true, once: true });
    // Safari no tiene requestIdleCallback: un temporizador hace lo mismo.
    const hasIdle = typeof window.requestIdleCallback === "function";
    const idle = hasIdle
      ? window.requestIdleCallback(go, { timeout: 5000 })
      : globalThis.setTimeout(go, 3000);
    return () => {
      window.removeEventListener("scroll", go);
      if (hasIdle) window.cancelIdleCallback(idle as number);
      else globalThis.clearTimeout(idle);
    };
  }, []);

  const ann = payload?.announcement ?? null;
  const design = payload?.design ?? null;
  const eligible =
    !!ann &&
    !!design &&
    ann.enabled &&
    announcementAllowedOn(pathname, ann.where, payload?.targetPath ?? null);

  // 2) Esperar a que baje lo suficiente (sólo hacia abajo) en esta página.
  useEffect(() => {
    if (!eligible || !ann || !design || openOn === pathname) return;
    if (recentlyDismissed(design, ann.everyHours)) return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const goingDown = y > lastY;
      lastY = y;
      if (!goingDown) return;
      const total = document.documentElement.scrollHeight;
      if (total <= 0) return;
      const depth = (y + window.innerHeight) / total;
      if (depth >= ann.scrollPercent / 100) {
        window.removeEventListener("scroll", onScroll);
        if (recentlyDismissed(design, ann.everyHours)) return;
        returnFocusRef.current = document.activeElement as HTMLElement | null;
        setOpenOn(pathname);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [eligible, ann, design, pathname, openOn]);

  const open = eligible && openOn === pathname && !!ann && !!design;

  const close = useCallback(() => {
    if (design) remember(design);
    setOpenOn(null);
    // Que no vuelva a salir en esta misma página hasta navegar.
    setPayload((p) => (p ? { ...p, announcement: null } : p));
    returnFocusRef.current?.focus?.();
  }, [design]);

  // 3) Foco dentro del diálogo, Escape y Tab en ciclo.
  useEffect(() => {
    if (!open) return;
    const node = dialogRef.current;
    node?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !node) return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open || !ann || !design) return null;

  return (
    <div
      className={`cmp cmp--${design} ${payload?.style ? `cmp-pal--${payload.style.palette} cmp-shape--${payload.style.buttonShape}` : ""} fixed inset-0 z-[60] flex items-end justify-center md:items-center md:p-6`}>
      <div
        className="cmp-backdrop absolute inset-0 bg-ink/55 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={close}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="cmp-sheet relative flex max-h-[92svh] w-full flex-col overflow-hidden overscroll-contain rounded-t-[var(--radius-4xl)] bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)] shadow-2xl md:max-w-[30rem] md:rounded-[var(--radius-4xl)]"
      >
        <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden bg-[var(--cmp-pill-bg)] md:aspect-[16/10]">
          {/* <img> a propósito: imagen local del sitio, caja con proporción fija. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={ann.image}
            alt=""
            width={1200}
            height={1200}
            decoding="async"
            className="h-full w-full object-cover object-[50%_25%]"
          />
          <button
            type="button"
            data-autofocus
            onClick={close}
            aria-label="Cerrar anuncio"
            className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--cmp-hero-bg)] text-[var(--cmp-hero-fg)] shadow-md outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-[var(--cmp-cta-bg)] focus-visible:ring-offset-2"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 md:px-8 md:pb-8">
          <span className="inline-flex rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-3 py-1 font-[font2] text-xs text-[var(--cmp-pill-fg)]">
            {ann.eyebrow}
          </span>
          <h2 id={titleId} className="mt-3 text-balance font-[font2] text-2xl leading-tight md:text-[1.75rem]">
            {ann.title}
          </h2>
          <p className="mt-2 font-[font1] text-base leading-relaxed text-[var(--cmp-hero-muted)]">{ann.body}</p>
          <CampaignCta
            href={ann.href}
            external={ann.external}
            track={ann.external || ann.href === BOOK_PATH ? TRACK_SOURCE : null}
            size="md"
            block
            className="mt-6"
            onActivate={close}
          >
            {ann.ctaLabel}
          </CampaignCta>
        </div>
      </div>
    </div>
  );
};

export default CampaignAnnouncement;
