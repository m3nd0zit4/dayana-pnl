import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentSlugForPrevious } from "@/lib/crm/workshop-editions";

import PagarShell from "@/app/components/pagar/PagarShell";
import PaymentLinkCheckout from "@/app/components/pagar/PaymentLinkCheckout";
import { pickVista } from "@/app/components/webinar/event-view";
import { resolveDefaultProductLink } from "@/lib/crm/payment-links";
import { getServerUserCountry } from "@/lib/geo/user-country";
import { prisma } from "@/lib/db";
import { packageLinkMetadata } from "@/lib/payment-link-og";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const dynamic = "force-dynamic";

/**
 * Fuera de los buscadores (no es una página de catálogo: da por hecho que la conversación ya
 * ocurrió), pero con la tarjeta del paquete para cuando se manda por WhatsApp
 * (`lib/payment-link-og.ts`).
 */
export const generateMetadata = async ({
  params,
}: {
  params: Promise<{ productId: string }>;
}): Promise<Metadata> => {
  const { productId } = await params;
  const product = await prisma.product
    .findUnique({ where: { id: productId }, select: { id: true, title: true, sessionsLabel: true, description: true } })
    .catch(() => null);
  return packageLinkMetadata(product);
};

/**
 * El enlace FIJO de un paquete.
 *
 * Se copia desde la tarjeta en Paquetes y sirve para cualquiera que lo reciba:
 * no caduca, no se revoca y no lleva contacto. Cada quien que pague desde aquí
 * recibe su propia ficha, reconciliada con el correo y el teléfono que escriba
 * en el checkout.
 *
 * La ruta usa el id del producto directamente porque **ya es legible**
 * (`therapy-6`, `course-live`): no hay columna `slug` en `Product` y no hace
 * falta inventarla. `dayanabeltran.com/pagar/p/therapy-6` se lee y se dicta.
 */
const PagarProductoPage = async ({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  /** `?vista=navidad|normal`: vista previa de un diseño sin tocar nada. */
  searchParams: Promise<{ vista?: string | string[] }>;
}) => {
  const { productId } = await params;
  const userCountry = await getServerUserCountry().catch(() => null);
  const isColombia = userCountry === "CO";

  /*
    Las mismas puertas que el enlace con token, y por la misma función: un
    paquete retirado, un contenedor de curso de la biblioteca o un producto sin
    precio en la moneda de quien mira dan 404. Sin eso se publicaría un botón
    que revienta al llegar al checkout.
  */
  const resolved = await resolveDefaultProductLink(productId, isColombia);
  if (!resolved && productId.startsWith("taller-")) {
    // El taller cambio de URL (y su producto de id): el enlace fijo viejo
    // lleva al nuevo en vez de dar 404.
    const renamedTo = await currentSlugForPrevious(productId.slice("taller-".length));
    if (renamedTo) redirect(`/pagar/p/taller-${renamedTo}`);
  }
  if (!resolved) notFound();

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const { vista } = await searchParams;
  const look = await getCampaignLook({ forceDesign: pickVista(vista) });

  return (
    <PagarShell
      plans={[resolved.plan]}
      isColombia={isColombia}
      look={look}
      action={() => (
        <PaymentLinkCheckout plan={resolved.plan} userCountry={userCountry} />
      )}
    />
  );
};

export default PagarProductoPage;
