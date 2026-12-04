"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { reportWhatsAppClick } from "@/app/components/whatsapp/reportWhatsAppClick";

type Props = {
  href: string;
  /** `true` para wa.me: se abre en otra pestaña. */
  external: boolean;
  children: ReactNode;
  /** Origen del clic de WhatsApp. Sólo se manda cuando la acción es la llamada. */
  track?: string | null;
  size?: "md" | "lg";
  block?: boolean;
  className?: string;
  onActivate?: () => void;
  /** `ghost`: botón secundario (borde, sin relleno de acento). */
  variant?: "primary" | "ghost";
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
  const cls =
    variant === "ghost"
      ? `inline-flex items-center justify-center gap-2 rounded-full border border-[var(--cmp-pill-line)] bg-[var(--cmp-pill-bg)] px-5 py-3 font-[font2] text-sm text-[var(--cmp-card-fg)] transition-transform duration-200 hover:-translate-y-0.5 ${block ? "w-full" : ""} ${className}`
      : `cmp-btn ${size === "lg" ? "cmp-btn--lg" : ""} ${block ? "cmp-btn--block" : ""} ${className}`;
  const onClick = () => {
    if (track) reportWhatsAppClick(track);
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
  return (
    <Link href={href} className={cls} onClick={onClick}>
      {children}
    </Link>
  );
};

export default CampaignCta;
