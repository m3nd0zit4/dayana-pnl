import type { ReactNode } from "react";

import PublicProductCard from "@/app/components/productos/PublicProductCard";
import PaymentSeasonFrame, { GiftBox, type PaymentLook } from "@/app/components/pagar/PaymentSeasonFrame";
import { BRAND } from "@/lib/contact";
import type { Plan } from "@/lib/plans";

/**
 * La pantalla de un pago, compartida por las dos formas de llegar a ella.
 *
 * Hay dos:
 *
 * - `/pagar/<token>` — el enlace que se le manda a UNA persona. Lleva su
 *   nombre y cuelga el cobro de su ficha.
 * - `/pagar/p/<producto>` — el enlace fijo del paquete, que se copia una vez y
 *   sirve para cualquiera.
 *
 * La maqueta vivía dentro de la primera. Sacarla aquí antes de escribir la
 * segunda es lo que evita que dentro de un mes haya dos páginas de pago que se
 * parecen y que ya no dicen lo mismo — el fallo que este proyecto ya pagó con
 * tres maquetaciones distintas de la tarjeta de producto.
 *
 * Es deliberadamente escueta: nombre, precio, qué incluye, botón. Sin menú, sin
 * comparativa, sin las otras opciones y sin argumentos de venta. Quien llega
 * aquí ya decidió; todo lo que se añada es una oportunidad de reconsiderarlo.
 * Por eso tampoco lleva el chrome de marketing (ver `app/providers.tsx`).
 *
 * Viste la temporada (`PaymentSeasonFrame`): portada con la foto de Dayana y la
 * tarjeta clara (de regalo en Navidad). Sólo presentación: precio, rieles y
 * textos son los mismos.
 */

type Props = {
  /**
   * Lo que se ofrece. Una sola opcion es el caso normal; con varias la
   * persona elige UNA y paga ahi mismo, sin volver a WhatsApp a decir cual
   * quiere. Nunca es un catalogo: son las opciones que se acordaron.
   */
  plans: Plan[];
  isColombia: boolean;
  /**
   * Nombre de pila para el saludo, si se sabe de quién es el enlace.
   *
   * `null` es el caso normal del enlace del paquete: entonces el titular es
   * «Tu pago». Un enlace abierto no puede inventarse un nombre, y «Hola, ,» se
   * lee como una página rota.
   */
  greetingName?: string | null;
  /** Nota bajo el titular. La escribe Dayana al crear un enlace personal. */
  note?: string | null;
  /** Los botones de pago de cada opcion. */
  action: (plan: Plan) => ReactNode;
  /**
   * El precio ya formateado, para un enlace de monto libre (con centavos). Si no
   * se da, cada tarjeta calcula el suyo a partir del plan y la región.
   */
  priceLabel?: string;
  /** El «look» de temporada (`getCampaignLook`), el mismo del taller. */
  look: PaymentLook;
};

const PagarShell = ({
  plans,
  isColombia,
  greetingName = null,
  note = null,
  action,
  priceLabel,
  look,
}: Props) => (
  <PaymentSeasonFrame
    {...look}
    eyebrow={BRAND.name}
    title={greetingName ? `Hola, ${greetingName}` : "Tu pago"}
    intro={
      note || plans.length > 1 ? (
        <>
          {note && <p>{note}</p>}
          {plans.length > 1 && (
            <p className={note ? "mt-3" : undefined}>Elige una opción y págala aquí mismo.</p>
          )}
        </>
      ) : undefined
    }
    boxed={plans.length === 1}
    gift
    below={
      <p className="font-[font1] text-xs leading-relaxed text-[var(--cmp-muted)]">
        Pago seguro. Al terminar recibes la confirmación por correo y
        coordinamos tu agenda.
      </p>
    }
  >
    {/* Una sola opción: va dentro de la tarjeta de regalo. Varias: cada una
        es ya una tarjeta, una debajo de otra. */}
    {/* En Navidad, con varias opciones, cada una va envuelta como regalo. */}
    <div className={`flex flex-col ${look.design === "navidad" && plans.length > 1 ? "gap-12" : "gap-6"}`}>
      {plans.map((plan) => {
        const card = (
          <PublicProductCard
            key={plan.id}
            plan={plan}
            isColombia={isColombia}
            size="sm"
            priceLabel={priceLabel}
            action={action(plan)}
          />
        );
        return look.design === "navidad" && plans.length > 1 ? <GiftBox key={plan.id}>{card}</GiftBox> : card;
      })}
    </div>
  </PaymentSeasonFrame>
);

export default PagarShell;
