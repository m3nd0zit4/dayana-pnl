import type { Metadata } from "next";
import Link from "next/link";
import {
  BRAND,
  WHATSAPP_NUMBER,
  buildWhatsAppUrl,
} from "../../../lib/contact";
import { mapMercadoPagoStatus, parsePayPalError } from "@/lib/payments/errors";
import PaymentSeasonFrame from "@/app/components/pagar/PaymentSeasonFrame";
import { pickVista } from "@/app/components/webinar/event-view";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const metadata: Metadata = {
  title: `El pago no se completó — ${BRAND.name}`,
  description: "El pago no pudo completarse. Aquí te explicamos por qué.",
  robots: { index: false, follow: false },
};

/**
 * El pago se intentó y NO salió.
 *
 * Distinta de `/pago/cancelado`, que es cuando alguien se echa atrás por su
 * cuenta: ahí no hubo error y no hay nada que explicar. Aquí sí lo hubo, y el
 * motivo es lo único que la clienta necesita para saber qué hacer.
 *
 * Existe porque un rechazo del banco acababa en `/pago/exito` diciendo «se está
 * procesando tu pago». La clienta se quedó esperando un acceso que no iba a
 * llegar, y el motivo real —su banco había rechazado la tarjeta— sólo se supo
 * llamando a PayPal.
 *
 * El código llega por la URL y se traduce con el mismo diccionario que usa el
 * backend, así que el texto no se duplica ni se puede desincronizar.
 */

type PageProps = {
  searchParams: Promise<{
    code?: string;
    provider?: string;
    /** `status_detail` de Mercado Pago, que llega con otro nombre. */
    status_detail?: string;
    /** Vista previa de un diseño (`navidad` | `normal`) sin tocar nada. */
    vista?: string | string[];
  }>;
};

const Page = async ({ searchParams }: PageProps) => {
  const params = await searchParams;

  const isMercadoPago =
    params.provider === "mercadopago" || Boolean(params.status_detail);

  const failure = isMercadoPago
    ? mapMercadoPagoStatus(params.status_detail ?? params.code, "rejected")
    : parsePayPalError(
        422,
        params.code ? { details: [{ issue: params.code }] } : {}
      );

  /**
   * Sin código reconocible se dice lo justo y verdadero: no se completó. Es
   * preferible a inventar un motivo — y sigue siendo mucho mejor que el
   * «procesando» de antes, que era directamente falso.
   */
  const explanation =
    failure.code === "UNKNOWN"
      ? "El pago no llegó a completarse. No se hizo ningún cargo."
      : failure.buyerMessage;

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const look = await getCampaignLook({ forceDesign: pickVista(params.vista) });

  return (
    <PaymentSeasonFrame
      {...look}
      withNav
      eyebrow="El pago no se completó"
      title="No se pudo cobrar"
      below={
        <p className="font-[font1] text-[11px] tracking-wide text-[var(--cmp-muted)]">
          o escríbenos al {WHATSAPP_NUMBER}
        </p>
      }
    >
      <p className="mb-5 font-[font1] text-base leading-relaxed opacity-80 lg:text-lg">
        {explanation}
      </p>

      {/*
        Decirlo explícitamente evita la llamada más frecuente: «¿me cobraron?».
        Un pago rechazado no mueve dinero, pero algunos bancos dejan una
        retención visible unas horas y eso asusta.
      */}
      <p className="mb-8 font-[font1] text-sm leading-relaxed opacity-70">
        No se realizó ningún cargo. Si tu banco te muestra una retención,
        desaparece sola en unas horas.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        {failure.retryable ? (
          <Link href="/#servicios" className="cmp-btn w-full sm:flex-1">
            Intentar de nuevo
          </Link>
        ) : null}
        <a
          href={buildWhatsAppUrl(
            "Hola Dayana, intenté pagar en línea y el pago fue rechazado. ¿Puedes ayudarme?"
          )}
          target="_blank"
          rel="noopener noreferrer"
          className={`${failure.retryable ? "cmp-btn-soft" : "cmp-btn"} w-full sm:flex-1`}
        >
          Escribir por WhatsApp
        </a>
      </div>
    </PaymentSeasonFrame>
  );
};

export default Page;
