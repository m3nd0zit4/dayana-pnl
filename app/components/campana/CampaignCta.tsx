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
}: Props) => {
  const cls = `cmp-btn ${size === "lg" ? "cmp-btn--lg" : ""} ${block ? "cmp-btn--block" : ""} ${className}`;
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
