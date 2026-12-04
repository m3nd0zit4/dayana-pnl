import type { Metadata } from "next";
import Link from "next/link";
import {
  BRAND,
  WHATSAPP_NUMBER,
  buildWhatsAppUrl,
} from "../../../lib/contact";
import CheckoutAbandonCleanup from "../../components/pago/CheckoutAbandonCleanup";
import { isCheckoutReference } from "@/lib/crm/checkout-reference";
import PaymentSeasonFrame from "@/app/components/pagar/PaymentSeasonFrame";
import { pickVista } from "@/app/components/webinar/event-view";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const metadata: Metadata = {
  title: `Pago cancelado — ${BRAND.name}`,
  description: "Tu pago no fue procesado. Puedes intentarlo de nuevo.",
  robots: { index: false, follow: false },
};

type PageProps = {
  /** `vista=navidad|normal`: vista previa de un diseño sin tocar nada. */
  searchParams: Promise<{ enrollmentId?: string; vista?: string | string[] }>;
};

const Page = async ({ searchParams }: PageProps) => {
  const params = await searchParams;
  const legacyEnrollmentId =
    params.enrollmentId && !isCheckoutReference(params.enrollmentId)
      ? params.enrollmentId
      : undefined;

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const look = await getCampaignLook({ forceDesign: pickVista(params.vista) });

  return (
    <PaymentSeasonFrame
      {...look}
      withNav
      eyebrow="Pago no procesado"
      title="Volvamos a intentarlo"
      below={
        <p className="font-[font1] text-[11px] tracking-wide text-[var(--cmp-muted)]">
          o escríbenos al {WHATSAPP_NUMBER}
        </p>
      }
    >
      <CheckoutAbandonCleanup enrollmentId={legacyEnrollmentId} />
      <p className="mb-8 font-[font1] text-base leading-relaxed opacity-80 lg:text-lg">
        El pago no se completó. Nada quedó registrado en tu método de pago.
        Puedes reintentar desde la página de servicios o escribirnos por
        WhatsApp y lo hacemos contigo paso a paso.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/terapias/empezar" className="cmp-btn w-full sm:flex-1">
          Reintentar el pago
        </Link>
        <a
          href={buildWhatsAppUrl(
            "Hola Dayana, intenté hacer un pago online pero quedó cancelado. ¿Puedes ayudarme a completarlo?"
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="cmp-btn-soft w-full sm:flex-1"
        >
          Escribir por WhatsApp
        </a>
      </div>
    </PaymentSeasonFrame>
  );
};

export default Page;
