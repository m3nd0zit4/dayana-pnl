import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import PagarShell from "@/app/components/pagar/PagarShell";
import PaymentSeasonFrame from "@/app/components/pagar/PaymentSeasonFrame";
import { pickVista } from "@/app/components/webinar/event-view";
import PaymentLinkCheckout from "@/app/components/pagar/PaymentLinkCheckout";
import {
  markPaymentLinkOpened,
  resolvePaymentLink,
} from "@/lib/crm/payment-links";
import { providerForCurrency } from "@/lib/crm/custom-payment-rules";
import { getServerUserCountry } from "@/lib/geo/user-country";
import { BRAND } from "@/lib/contact";
import { prisma } from "@/lib/db";
import { packageLinkMetadata, paymentLinkFallbackMetadata } from "@/lib/payment-link-og";
import { getCampaignLook } from "@/lib/site-campaign/store";

export const dynamic = "force-dynamic";

/**
 * El nombre con el que saluda la página, o nada.
 *
 * Una ficha creada con teléfono pero sin nombre guarda el número como nombre,
 * y la página decía «Hola, +573005550199». Mejor el saludo genérico que
 * saludar a alguien por su teléfono.
 */
const greetingFor = (firstName: string | null | undefined): string | null => {
  const name = firstName?.trim();
  if (!name || /^\+?[\d\s()-]{6,}$/.test(name)) return null;
  return name;
};

const LINK_PREVIEW_BOT_RE =
  /bot|crawler|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|linkedin|twitter|skype|embedly|vkshare|pinterest/i;

/**
 * La tarjeta que dibuja WhatsApp al mandar el enlace (`lib/payment-link-og.ts`): la del paquete,
 * nunca el nombre ni la nota de la persona. Monto libre o enlace que ya no existe: la genérica.
 * Leer el enlace aquí no lo marca «abierto» (eso solo lo hace la página).
 */
export const generateMetadata = async ({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> => {
  const { token } = await params;
  const link = await prisma.paymentLink
    .findUnique({
      where: { token },
      select: {
        customAmountMinor: true,
        product: { select: { id: true, title: true, sessionsLabel: true, description: true } },
      },
    })
    .catch(() => null);
  if (!link || link.customAmountMinor != null) return paymentLinkFallbackMetadata();
  return packageLinkMetadata(link.product);
};

/**
 * El enlace de pago de UNA persona.
 *
 * Lo que lo distingue del enlace fijo del paquete (`/pagar/p/<id>`) es que
 * sabe de quién es: saluda por su nombre, puede llevar una nota, y el cobro se
 * cuelga de su ficha en vez de fabricar un contacto nuevo.
 *
 * La maqueta vive en `PagarShell`, compartida con la otra ruta.
 */
const PagarPage = async ({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  /** `?vista=navidad|normal`: vista previa de un diseño sin tocar nada. */
  searchParams: Promise<{ vista?: string | string[] }>;
}) => {
  const { token } = await params;
  const userCountry = await getServerUserCountry().catch(() => null);
  const isColombia = userCountry === "CO";

  const link = await resolvePaymentLink(token, isColombia);
  if (!link) notFound();

  // Pegar el enlace en WhatsApp o Telegram hace que su robot pida la página
  // para dibujar la vista previa, antes de que la persona lo toque. Contar esa
  // visita marcaría «abierto» un enlace que nadie abrió.
  const userAgent = (await headers()).get("user-agent") ?? "";
  if (!LINK_PREVIEW_BOT_RE.test(userAgent)) {
    await markPaymentLinkOpened(token);
  }

  const { plans, contact, note, custom } = link;

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const { vista } = await searchParams;
  const look = await getCampaignLook({ forceDesign: pickVista(vista) });

  // Un enlace de monto libre se paga una sola vez. Quien vuelve a abrirlo ya
  // pagado ve que está resuelto, no un 404 que parezca que falló.
  if (custom?.paid) {
    return (
      <PaymentSeasonFrame
        {...look}
        eyebrow={BRAND.name}
        title="Este pago ya está recibido"
      >
        <p className="font-[font1] text-base leading-snug opacity-75">
          No tienes que hacer nada más. Si tienes alguna duda, escríbele a
          Dayana por WhatsApp.
        </p>
      </PaymentSeasonFrame>
    );
  }

  return (
    <PagarShell
      plans={plans}
      // En un enlace libre la moneda es la del enlace, no la del país.
      isColombia={custom ? custom.currency === "COP" : isColombia}
      greetingName={greetingFor(contact?.firstName)}
      note={note}
      priceLabel={custom?.amountLabel}
      look={look}
      action={(plan) => (
        <PaymentLinkCheckout
          plan={plan}
          userCountry={userCountry}
          token={token}
          provider={
            custom ? providerForCurrency(custom.currency) : undefined
          }
        />
      )}
    />
  );
};

export default PagarPage;
