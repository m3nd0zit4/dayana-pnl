import type { ReactNode } from "react";

import PaymentSeasonFrame, { type PaymentLook } from "@/app/components/pagar/PaymentSeasonFrame";

/**
 * El marco de las páginas de la llamada gratis (`/llamada` y `/llamada/<token>`):
 * el mismo look de temporada que el inicio, el evento gratuito y los pagos
 * (`getCampaignLook`: Navidad o normal, `?vista=` para verlo), con la foto de
 * Dayana arriba y el formulario o la cita en la tarjeta clara.
 *
 * Van sin el menú del sitio (`app/providers.tsx`): son un paso de una sola
 * acción, y cada enlace de la cabecera sería una salida. Abajo, la ayuda por
 * WhatsApp y los enlaces legales.
 */
type Props = {
  look: PaymentLook;
  eyebrow: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  /** Lo de debajo de la tarjeta (el botón de WhatsApp, «ver mi llamada»). */
  below?: ReactNode;
  children: ReactNode;
};

const LEGAL = [
  { href: "/aviso-privacidad", label: "Aviso de privacidad" },
  { href: "/terminos", label: "Términos" },
  { href: "/cookies", label: "Cookies" },
] as const;

const CallFrame = ({ look, eyebrow, title, intro, below, children }: Props) => (
  <PaymentSeasonFrame
    {...look}
    eyebrow={eyebrow}
    title={title}
    intro={intro}
    below={
      <div className="flex flex-col items-center gap-5">
        {below}
        <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-5 font-[font1] text-[13px] text-[var(--cmp-muted)]">
          {/* Un <a> y no <Link>: carga completa, sin el Pixel ni GTM de otra página. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- carga completa a propósito */}
          <a href="/" className="inline-flex min-h-11 items-center underline decoration-current/30 underline-offset-4 hover:text-[var(--cmp-fg)]">
            Inicio
          </a>
          {LEGAL.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="inline-flex min-h-11 items-center underline decoration-current/30 underline-offset-4 hover:text-[var(--cmp-fg)]"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>
    }
  >
    {children}
  </PaymentSeasonFrame>
);

export default CallFrame;
