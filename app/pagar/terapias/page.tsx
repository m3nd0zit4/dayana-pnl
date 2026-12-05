import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PaymentLinkCheckout from "@/app/components/pagar/PaymentLinkCheckout";
import PublicProductCard from "@/app/components/productos/PublicProductCard";
import PaymentSeasonFrame, { GiftBox } from "@/app/components/pagar/PaymentSeasonFrame";
import { pickVista } from "@/app/components/webinar/event-view";
import { getPublicPlans } from "@/lib/plans-from-db";
import { isPlanVisibleForRegion } from "@/lib/pricing/plan-visibility";
import { getServerUserCountry } from "@/lib/geo/user-country";
import { BRAND } from "@/lib/contact";
import { allTherapiesMetadata } from "@/lib/payment-link-og";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const dynamic = "force-dynamic";

/**
 * Fuera de los buscadores y del sitemap: es UN enlace que Dayana manda por WhatsApp para ofrecer
 * todas las terapias. Con su tarjeta propia (`lib/payment-link-og.ts`).
 */
export const metadata: Metadata = allTherapiesMetadata();

/**
 * El enlace de TODAS las terapias, a precio de catálogo.
 *
 * A diferencia de `/pagar/p/<producto>` (un solo paquete) y `/pagar/<token>`
 * (una sola persona), esta ruta no depende de ningún id: lista cada terapia
 * activa y visible en la región de quien mira, para que la persona elija la
 * suya y pague ahí mismo. Existe para el caso «ya hablamos, todavía no sabe
 * cuál paquete» — mandar un enlace por producto obligaría a preguntar primero.
 *
 * No lleva token porque no es de nadie en particular: el pago sigue el camino
 * anónimo normal, igual que `/pagar/p/<producto>`, y cada quien que pague
 * recibe su propia ficha.
 *
 * Las puertas de visibilidad son las MISMAS que las de los otros dos enlaces
 * (`getPlanFromDb` / `isPlanVisibleForRegion` vía `resolveDefaultProductLink`),
 * aplicadas aquí producto a producto: una terapia retirada o sin precio en la
 * moneda de quien mira no aparece, en vez de aparecer con un botón roto.
 */
const PagarTerapiasPage = async ({
  searchParams,
}: {
  /** `?vista=navidad|normal`: vista previa de un diseño sin tocar nada. */
  searchParams: Promise<{ vista?: string | string[] }>;
}) => {
  const userCountry = await getServerUserCountry().catch(() => null);
  const isColombia = userCountry === "CO";

  const { therapyPlans } = await getPublicPlans();

  // `therapyPlans` ya viene en el orden del catálogo (`sortOrder` de
  // Product). Se reordena por número de sesiones —menos primero— y se
  // conserva el orden del catálogo como desempate: `Array.prototype.sort` es
  // estable, así que dos paquetes con el mismo número de sesiones (o sin él)
  // no se reordenan entre sí sin motivo.
  const visiblePlans = therapyPlans
    .filter((plan) => isPlanVisibleForRegion(plan, isColombia))
    .sort(
      (a, b) => (a.sessionsCount ?? Infinity) - (b.sessionsCount ?? Infinity)
    );

  if (visiblePlans.length === 0) notFound();

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const { vista } = await searchParams;
  const look = await getCampaignLook({ forceDesign: pickVista(vista) });

  // Misma entrada única que `PagarShell`: quien abre este enlace ya habló con
  // Dayana, sólo falta elegir el paquete. Varias tarjetas: van sueltas.
  return (
    <PaymentSeasonFrame
      {...look}
      eyebrow={BRAND.name}
      title="Elige tu proceso"
      intro={<p>Cada opción, al precio del catálogo. Elige la tuya y paga aquí mismo.</p>}
      boxed={false}
      below={
        <p className="font-[font1] text-xs leading-relaxed text-[var(--cmp-muted)]">
          Pago seguro. Al terminar recibes la confirmación por correo y
          coordinamos tu agenda.
        </p>
      }
    >
      {/* En Navidad cada paquete va envuelto como regalo, como en `PagarShell`. */}
      <div className={`flex flex-col ${look.design === "navidad" ? "gap-12" : "gap-6"}`}>
        {visiblePlans.map((plan) => {
          const card = (
            <PublicProductCard
              key={plan.id}
              plan={plan}
              isColombia={isColombia}
              size="sm"
              action={
                <PaymentLinkCheckout plan={plan} userCountry={userCountry} />
              }
            />
          );
          return look.design === "navidad" ? <GiftBox key={plan.id}>{card}</GiftBox> : card;
        })}
      </div>
    </PaymentSeasonFrame>
  );
};

export default PagarTerapiasPage;
