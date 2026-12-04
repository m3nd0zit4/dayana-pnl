"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { reportWhatsAppClick } from "@/app/components/whatsapp/reportWhatsAppClick";
import { BOOK_PATH } from "@/lib/site-campaign/announcement-path";

type Props = {
  href: string;
  /** `true` para wa.me: se abre en otra pestaña. */
  external: boolean;
  children: ReactNode;
  /**
   * De dónde es el botón (`inicio-campana`, `enlaces-campana`…). Hacia
   * WhatsApp se manda como clic de WhatsApp; hacia la agenda (`/llamada`) va
   * como `?ref=` si la página no trae ya su propio origen.
   */
  track?: string | null;
  size?: "md" | "lg";
  block?: boolean;
  className?: string;
  onActivate?: () => void;
  /** `ghost`: botón secundario (borde, sin relleno de acento). */
  variant?: "primary" | "ghost";
};

/** Lo que dice de dónde llegó la persona (anuncios, redes): viaja con ella a la agenda. */
const ORIGIN_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "ttclid", "gclid", "ref"];

const noop = () => () => {};
const pageSearch = () => window.location.search;
const serverSearch = () => "";

/**
 * `/llamada` con el origen de la página en la que está el botón: quien llegó
 * al inicio por un anuncio (`?utm_source=instagram`) llega a la agenda con lo
 * mismo, y el CRM sabe de dónde vino. Sin origen, `?ref=<botón>`.
 */
const withOrigin = (href: string, search: string, track: string | null): string => {
  const from = new URLSearchParams(search);
  const out = new URLSearchParams();
  for (const key of ORIGIN_KEYS) {
    const v = from.get(key);
    if (v) out.set(key, v.slice(0, 200));
  }
  if (!out.has("ref") && ![...out.keys()].some((k) => k.startsWith("utm_")) && track) out.set("ref", track);
  const vista = from.get("vista");
  if (vista === "navidad" || vista === "normal") out.set("vista", vista);
  const q = out.toString();
  return q ? `${href}?${q}` : href;
};

/** El botón de la única acción de la campaña. */
const CampaignCta = ({
  href,
  external,
  children,
  track = null,
  size = "lg",
  block = false,
  className = "",
  onActivate,
  variant = "primary",
}: Props) => {
  // En el servidor no hay URL de la página: el enlace se completa al hidratar.
  const search = useSyncExternalStore(noop, pageSearch, serverSearch);
  const cls =
    variant === "ghost"
      ? `inline-flex items-center justify-center gap-2 rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-5 py-3 font-[font2] text-sm text-[var(--cmp-card-fg)] transition-transform duration-200 hover:-translate-y-0.5 ${block ? "w-full" : ""} ${className}`
      : `cmp-btn ${size === "lg" ? "cmp-btn--lg" : ""} ${block ? "cmp-btn--block" : ""} ${className}`;
  const onClick = () => {
    if (track && external) reportWhatsAppClick(track);
    onActivate?.();
  };

  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} onClick={onClick}>
        {children}
        <span className="sr-only"> (se abre WhatsApp en otra pestaña)</span>
      </a>
    );
  }
  const to = href === BOOK_PATH ? withOrigin(href, search, track) : href;
  return (
    <Link href={to} className={cls} onClick={onClick}>
      {children}
    </Link>
  );
};

export default CampaignCta;
