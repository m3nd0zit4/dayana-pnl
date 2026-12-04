import type { Metadata } from "next";
import Link from "next/link";
import {
  BRAND,
  WHATSAPP_NUMBER,
  buildWhatsAppUrl,
} from "../../../lib/contact";
import { ProductKind } from "@prisma/client";
import { formatCop, formatUsd, isPlanId, type PlanId } from "../../../lib/plans";
import { minorToMajor } from "@/lib/crm/money";
import { getCustomTerms } from "@/lib/crm/custom-payment";
import { formatBareAmount } from "@/lib/crm/custom-payment-rules";
import { getPlanFromDb } from "@/lib/plans-from-db";
import { getEnrollmentById } from "../../../lib/crm/enrollments";
import { getMemberByContactId } from "@/lib/crm/member-accounts";
import { isPlaceholderContactPhone } from "../../../lib/crm/checkout-placeholder";
import {
  isCheckoutReference,
  parseCheckoutReference,
} from "../../../lib/crm/checkout-reference";
import { findEnrollmentForCheckout } from "../../../lib/crm/checkout-fulfillment";
import { syncMercadoPagoPayment } from "../../../lib/crm/mercadopago-payments";
import PostPaymentLeadForm from "../../components/pago/PostPaymentLeadForm";
import { prisma } from "@/lib/db";
import { payerCountryOf } from "@/lib/crm/payer-country";
import CheckoutAbandonCleanup from "../../components/pago/CheckoutAbandonCleanup";
import PurchaseConversionTracking from "../../components/pago/PurchaseConversionTracking";
import { purchaseEventId } from "@/lib/meta/capi";
import PaymentSeasonFrame from "../../components/pagar/PaymentSeasonFrame";
import { pickVista } from "../../components/webinar/event-view";
import { getCampaignLook } from "@/lib/site-campaign/store";
import WorkshopPaidDetails, { type WorkshopPaidView } from "../../components/pago/WorkshopPaidDetails";
import { getServerUserCountry } from "@/lib/geo/user-country";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Pago confirmado — ${BRAND.name}`,
  description:
    "Tu pago fue recibido. Agenda tu primera sesión con Dayana por WhatsApp.",
  robots: { index: false, follow: false },
};

type SearchParams = {
  collection_status?: string;
  status?: string;
  external_reference?: string;
  enrollmentId?: string;
  payment_id?: string;
  merchant_order_id?: string;
  preference_id?: string;
  ref?: string;
  /** Retorno de PayPal por redirección (/api/paypal/return). */
  paypal?: string;
  /** Alta de suscripción de PayPal — `suscripcion=1` + la referencia. */
  suscripcion?: string;
  plan?: string;
  /** Vista previa de un diseño (`navidad` | `normal`) sin tocar nada. */
  vista?: string | string[];
};

type Resolved = {
  status: "succeeded" | "processing" | "pending" | "failed" | "unknown";
  planId?: PlanId;
  refLabel?: string;
};

const resolveReturn = (params: SearchParams): Resolved => {
  const mpStatus = params.status ?? params.collection_status;
  const ext = params.external_reference;

  if (mpStatus || params.payment_id || ext) {
    let planId: PlanId | undefined;

    if (ext) {
      const checkout = parseCheckoutReference(ext);
      if (checkout && isPlanId(checkout.planId)) {
        planId = checkout.planId;
      } else if (isPlanId(ext)) {
        planId = ext;
      } else if (params.plan && isPlanId(params.plan)) {
        planId = params.plan;
      }
    } else if (params.plan && isPlanId(params.plan)) {
      planId = params.plan;
    }

    const ref =
      params.payment_id ??
      params.merchant_order_id ??
      params.preference_id;

    if (mpStatus === "approved") {
      return {
        status: "succeeded",
        planId,
        refLabel: ref ? String(ref) : undefined,
      };
    }
    if (mpStatus === "pending" || mpStatus === "in_process") {
      return {
        status: "pending",
        planId,
        refLabel: ref ? String(ref) : undefined,
      };
    }
    if (mpStatus === "rejected" || mpStatus === "failure") {
      return {
        status: "failed",
        planId,
        refLabel: ref ? String(ref) : undefined,
      };
    }
    if (params.payment_id && !mpStatus) {
      return {
        status: "succeeded",
        planId,
        refLabel: String(params.payment_id),
      };
    }
    return {
      status: "unknown",
      planId,
      refLabel: ref ? String(ref) : undefined,
    };
  }

  /**
   * Alta de suscripción de PayPal. Vuelve sólo con la referencia, igual que
   * Lemon Squeezy: el cobro lo confirma `PAYMENT.SALE.COMPLETED` por webhook,
   * que puede llegar en segundos. Sin esta rama caía en "unknown" y la pantalla
   * decía "no pudimos recuperar el detalle" sobre una suscripción que SÍ quedó
   * activa y cobrada — que es exactamente lo que pasó en la primera prueba.
   */
  if (params.suscripcion === "1" && params.ref) {
    const checkout = parseCheckoutReference(params.ref);
    return {
      status: "processing",
      planId:
        checkout && isPlanId(checkout.planId) ? checkout.planId : undefined,
    };
  }

  // PayPal por redirección: `/api/paypal/return` ya capturó el pago y manda
  // aquí con el enrollmentId. Sin esta rama caía en "unknown" y la página
  // decía "no pudimos recuperar el detalle" sobre un cobro que SÍ se hizo.
  if (params.enrollmentId && !isCheckoutReference(params.enrollmentId)) {
    return { status: "succeeded", refLabel: params.enrollmentId };
  }

  // Captura no concluyente en el retorno de PayPal: el webhook firmado es la
  // fuente de verdad y puede llegar en segundos, así que "en proceso", nunca
  // "falló".
  if (params.paypal === "1") {
    return { status: "processing" };
  }

  return { status: "unknown" };
};

/** ¿El taller aún no empieza? (para ofrecer «Agregar al calendario»). */
const startsInFuture = (startsAt: Date) => startsAt.getTime() > Date.now();

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const Page = async ({ searchParams }: PageProps) => {
  const params = await searchParams;
  let result = resolveReturn(params);

  // Lemon Squeezy: el webhook firmado es la única fuente de verdad, así que
  // aquí sólo se comprueba si YA llegó. `ref` no es frontera de confianza —
  // sólo lee una matrícula que el webhook verificado creó, nunca la concede.
  /**
   * Conciliación por referencia: vale igual para Lemon Squeezy y para el alta
   * de suscripción de PayPal. Si la matrícula ya existe, el webhook llegó y la
   * compra está cerrada; si no, se queda en "en proceso" — nunca en "falló",
   * porque no saber todavía no es lo mismo que haber fallado.
   */
  let referenceEnrollmentId: string | undefined;
  if (params.suscripcion === "1" && params.ref) {
    const checkout = parseCheckoutReference(params.ref);
    if (checkout) {
      referenceEnrollmentId =
        (await findEnrollmentForCheckout(
          checkout.contactId,
          checkout.planId
        ).catch(() => null)) ?? undefined;
      if (referenceEnrollmentId) {
        result = { ...result, status: "succeeded" };
      }
      // Si aún no está, queda "processing": el webhook viene en camino.
    }
  }

  const plan =
    result.planId != null ? await getPlanFromDb(result.planId) : null;
  const planTitle = plan?.title;
  const planSessions = plan?.sessions;
  // The actual charged amount/currency — never the plan's static USD sticker
  // price, since COP checkouts (Mercado Pago) charge in COP, not USD. This
  // fallback only applies until the real enrollment/payment resolves below
  // (or stays as-is for unknown/legacy return links with no enrollment).
  // Un enlace de monto libre trae su propia moneda: en COP el plan tiene
  // `amountUsd` en 0 (se leería «$0») y en USD `formatUsd` redondea los centavos.
  const customTerms =
    result.planId != null ? await getCustomTerms(result.planId) : null;
  let amountLabel = customTerms
    ? formatBareAmount(customTerms.amountMinor, customTerms.currency)
    : plan
      ? formatUsd(plan.amountUsd)
      : undefined;
  let amountValue = customTerms
    ? minorToMajor(customTerms.amountMinor, customTerms.currency)
    : plan?.amountUsd;
  let paymentCurrency: "USD" | "COP" | undefined = customTerms
    ? customTerms.currency
    : plan
      ? "USD"
      : undefined;
  // Mismo string que calcula el step de Inngest para la Conversions API: es lo
  // que hace que Meta cuente UNA compra y no dos. Se deriva del id del pago,
  // así que ambos lados llegan al mismo valor sin coordinarse.
  let purchaseEventIdValue: string | undefined;

  const isSuccess = result.status === "succeeded";
  const isProcessing =
    result.status === "processing" || result.status === "pending";
  const isFailed = result.status === "failed";

  const failedEnrollmentId =
    isFailed && params.enrollmentId && !isCheckoutReference(params.enrollmentId)
      ? params.enrollmentId
      : isFailed &&
          params.external_reference &&
          !isPlanId(params.external_reference) &&
          !isCheckoutReference(params.external_reference)
        ? params.external_reference
        : undefined;

  /**
   * `let` y no `const`: para el curso y los talleres el titular se reescribe
   * más abajo, cuando ya se sabe qué se compró. Ahí la compra no es sólo un
   * cobro confirmado — es entrar a algo, y merece decirlo.
   */
  let heading = isSuccess
    ? "Pago confirmado"
    : isProcessing
      ? "Pago en proceso"
      : isFailed
        ? "Pago no completado"
        : "Estado del pago";

  let eyebrow = isSuccess
    ? "Gracias por tu confianza"
    : isProcessing
      ? "Un momento"
      : isFailed
        ? "Algo ocurrió"
        : "Referencia";

  // Mercado Pago returns here with `payment_id` on approved checkouts.
  // Registration must not depend solely on the webhook arriving (a
  // misconfigured or missing dashboard webhook silently drops it) — reconcile
  // synchronously so the Payment/Enrollment rows exist before the lookups
  // below run. Safe to repeat: recordPayment/fulfillCheckoutPayment are
  // idempotent per provider+providerPaymentId, so a webhook that fires later
  // (or already fired) is a no-op.
  if (isSuccess && params.payment_id) {
    await syncMercadoPagoPayment(params.payment_id).catch((e) => {
      console.error("[pago/exito] mercadopago reconciliation failed", e);
    });
  }

  let enrollmentId =
    referenceEnrollmentId ??
    (params.enrollmentId && !isCheckoutReference(params.enrollmentId)
      ? params.enrollmentId
      : undefined);

  const extRef = params.external_reference;
  if (!enrollmentId && extRef && !isPlanId(extRef)) {
    const checkout = parseCheckoutReference(extRef);
    if (checkout) {
      enrollmentId =
        (await findEnrollmentForCheckout(
          checkout.contactId,
          checkout.planId
        )) ?? undefined;
    } else if (!isCheckoutReference(extRef)) {
      enrollmentId = extRef;
    }
  }

  let postPaymentMode: "none" | "legacy" | "email-only" = "none";
  // El país del teléfono arranca en el de quien pagó (Francisco, 30-nov: pagó desde Texas, el
  // formulario venía en Colombia y su número quedó +57 979…; el CRM no lo unió con su chat +1).
  let payerCountry: string | null = null;
  let coursePortal: "invite" | "account" | null = null;
  let portalKind: "COURSE" | "WORKSHOP" | null = null;
  // Sólo presentación: el taller que se pagó (para su confirmación propia).
  let paidWorkshop: {
    productId: string;
    productTitle: string;
    edition: {
      id: string;
      slug: string;
      title: string;
      startsAt: Date | null;
      startsAtHasTime: boolean;
      endsAt: Date | null;
      endedAt: Date | null;
      dateLabel: string | null;
      scheduleLabel: string | null;
    } | null;
  } | null = null;
  if (isSuccess && enrollmentId) {
    try {
      const enrollment = await getEnrollmentById(enrollmentId);
      if (enrollment) {
        const lastPayment = await prisma.payment
          .findFirst({
            where: { enrollmentId: enrollment.id },
            orderBy: { createdAt: "desc" },
            select: { payerCountryIso: true, rawPayload: true },
          })
          .catch(() => null);
        payerCountry = lastPayment ? payerCountryOf(lastPayment) : null;
        if (isPlaceholderContactPhone(enrollment.contact.phoneE164)) {
          postPaymentMode = "legacy";
        } else if (!enrollment.contact.email) {
          postPaymentMode = "email-only";
        }

        if (
          enrollment.product.kind === ProductKind.COURSE ||
          enrollment.product.kind === ProductKind.WORKSHOP
        ) {
          const member = await getMemberByContactId(enrollment.contactId);
          const hasAccess =
            member?.account?.passwordHash || member?.account?.googleSub;
          coursePortal = hasAccess ? "account" : "invite";
          portalKind = enrollment.product.kind;
        }
        if (enrollment.product.kind === ProductKind.WORKSHOP) {
          paidWorkshop = {
            productId: enrollment.product.id,
            productTitle: enrollment.product.title,
            edition: enrollment.workshopEdition,
          };
        }

        const paid = enrollment.payments.find((p) => p.status === "APPROVED");
        if (paid) {
          paymentCurrency = paid.currency === "COP" ? "COP" : "USD";
          const major = minorToMajor(paid.amountMinor, paid.currency);
          amountValue = major;
          purchaseEventIdValue = purchaseEventId(paid.id);
          amountLabel =
            // Un cobro libre se enseña exacto (265.12, no «$265»).
            enrollment.product.kind === ProductKind.OTHER
              ? formatBareAmount(paid.amountMinor, paymentCurrency)
              : paymentCurrency === "COP"
                ? formatCop(major)
                : formatUsd(major);
        }
      }
    } catch {
      postPaymentMode = "none";
    }
  }

  /**
   * Curso y talleres no son sólo un cobro: dan entrada a algo. El titular lo
   * dice y el botón de entrar pasa a ser la acción principal, en lugar de
   * quedar escondido bajo un "Agendar por WhatsApp" que aquí no aplica.
   */
  const abrePortal = isSuccess && coursePortal != null;
  if (abrePortal) {
    eyebrow = "¡Felicidades!";
    heading =
      portalKind === "WORKSHOP" ? "Tu lugar está reservado" : "Ya eres miembra";
  }

  /**
   * Taller pagado: su propia confirmación (sólo presentación). La matrícula
   * puede no estar ligada aún a su edición (lo hace `recordPayment` /
   * el webhook): entonces se busca la ÚNICA edición de ese producto, igual
   * que `linkEnrollmentToWorkshopEdition`, sin escribir nada. Nunca se dice
   * que el pago está aprobado: Dayana lo revisa y confirma por WhatsApp.
   */
  let workshopView: WorkshopPaidView | null = null;
  if (isSuccess && paidWorkshop) {
    let edition = paidWorkshop.edition;
    if (!edition) {
      const editions = await prisma.workshopEdition
        .findMany({
          where: { productId: paidWorkshop.productId },
          select: {
            id: true,
            slug: true,
            title: true,
            startsAt: true,
            startsAtHasTime: true,
            endsAt: true,
            endedAt: true,
            dateLabel: true,
            scheduleLabel: true,
          },
          take: 2,
        })
        .catch(() => []);
      edition = editions.length === 1 ? editions[0] : null;
    }
    const startsAtIso = edition?.startsAt ? edition.startsAt.toISOString() : null;
    const upcoming = Boolean(edition?.startsAt && !edition.endedAt && startsInFuture(edition.startsAt));
    workshopView = {
      title: edition?.title ?? paidWorkshop.productTitle,
      startsAtIso,
      startsAtHasTime: edition?.startsAtHasTime ?? true,
      dateLabel: edition?.dateLabel ?? null,
      scheduleLabel: edition?.scheduleLabel ?? null,
      calendar:
        edition && upcoming && edition.startsAtHasTime
          ? {
              id: `taller-${edition.id}`,
              headline: `Taller «${edition.title}»`,
              eventLabel: "Taller en vivo",
              locationLabel: "En línea",
              publicPath: `/taller-virtual/${edition.slug}`,
              startsAtIso,
              startsAtHasTime: true,
              startsAtDateKey: null,
              endsAtIso: edition.endsAt ? edition.endsAt.toISOString() : null,
            }
          : null,
    };
    eyebrow = "Gracias por inscribirte";
    heading = `Gracias por inscribirte al taller «${workshopView.title}»`;
  }

  const whatsappMessage = workshopView
    ? `Hola Dayana, acabo de pagar el taller «${workshopView.title}»${
        amountLabel ? ` por ${amountLabel} ${paymentCurrency ?? "USD"}` : ""
      }.`
    : isSuccess
    ? `Hola Dayana, acabo de completar mi pago${
        amountLabel ? ` por ${amountLabel} ${paymentCurrency ?? "USD"}` : ""
      }${
        planTitle ? ` del plan ${planTitle}` : ""
      }. Quiero agendar mi primera sesión.`
    : `Hola Dayana, tuve un problema con el pago online${
        planTitle ? ` del plan ${planTitle}` : ""
      }. ¿Puedes ayudarme a completarlo?`;

  const planId =
    extRef && isCheckoutReference(extRef)
      ? parseCheckoutReference(extRef)?.planId
      : extRef && isPlanId(extRef)
        ? extRef
        : params.plan && isPlanId(params.plan)
          ? params.plan
          : undefined;

  // El «look» de temporada (Navidad o normal), el mismo del taller. Nunca lanza.
  const look = await getCampaignLook({ forceDesign: pickVista(params.vista) });
  const userCountry = workshopView ? await getServerUserCountry() : null;

  return (
    <PaymentSeasonFrame
      {...look}
      withNav
      eyebrow={eyebrow}
      title={heading}
      intro={
        workshopView
          ? "Dayana revisa tu pago y te confirma por WhatsApp. Aquí tienes lo que necesitas para el taller."
          : undefined
      }
      below={
        <p className="font-[font1] text-[11px] tracking-wide text-[var(--cmp-muted)]">
          o escríbenos al {WHATSAPP_NUMBER}
        </p>
      }
    >
      {failedEnrollmentId ? (
        <CheckoutAbandonCleanup enrollmentId={failedEnrollmentId} />
      ) : null}
      {isSuccess ? (
        <PurchaseConversionTracking
          refLabel={result.refLabel}
          value={amountValue}
          currency={paymentCurrency}
          planId={planId}
          eventId={purchaseEventIdValue}
        />
      ) : null}

      {isSuccess && (
        <div className="mb-8 rounded-[var(--radius-2xl)] border border-[var(--cmp-line)] bg-[var(--color-paper)] p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <div
              aria-hidden="true"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--cmp-accent)] text-[var(--color-paper)]"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-6 w-6"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            <div className="min-w-0">
              {planTitle && (
                <div className="font-[font2] text-xs uppercase tracking-[0.3em] opacity-70">
                  {planTitle}
                  {planSessions ? ` · ${planSessions}` : ""}
                </div>
              )}
              {amountLabel && (
                <div className="mt-1 font-[font1] text-3xl leading-none">
                  {amountLabel}{" "}
                  <span className="font-[font2] text-xs uppercase tracking-[0.3em] opacity-65">
                    {paymentCurrency ?? "USD"}
                  </span>
                </div>
              )}
            </div>
          </div>
          {result.refLabel && (
            <div className="mt-4 break-all font-[font1] text-[11px] opacity-60">
              Ref: {result.refLabel}
            </div>
          )}
        </div>
      )}

      {workshopView && (
        <WorkshopPaidDetails workshop={workshopView} userCountry={userCountry} />
      )}

      {isProcessing && (
        <p className="mb-8 font-[font1] text-base leading-relaxed opacity-80 lg:text-lg">
          Tu medio de pago puede tardar unos minutos en confirmarse. Te
          escribiremos por WhatsApp apenas quede listo. No necesitas volver a
          pagar.
        </p>
      )}

      {isFailed && (
        <p className="mb-8 font-[font1] text-base leading-relaxed opacity-80 lg:text-lg">
          El pago no se completó. Puedes intentarlo de nuevo desde la sección
          de servicios o escribirnos por WhatsApp para ayudarte.
        </p>
      )}

      {result.status === "unknown" && (
        <p className="mb-8 font-[font1] text-base leading-relaxed opacity-80 lg:text-lg">
          No pudimos recuperar el detalle de tu pago. Si completaste la
          operación, escríbenos por WhatsApp y lo verificamos contigo.
        </p>
      )}

      {isSuccess && postPaymentMode === "none" && (
        <p className="mb-6 font-[font1] text-base leading-relaxed opacity-85 lg:text-lg">
          {workshopView
            ? "Tu pago quedó vinculado a tu contacto. Si tienes una pregunta del taller, escríbenos por WhatsApp."
            : "Tu pago quedó vinculado a tu contacto. Agenda tu primera sesión por WhatsApp cuando quieras."}
        </p>
      )}

      {isSuccess && postPaymentMode === "legacy" && (
        <p className="mb-6 font-[font1] text-base leading-relaxed opacity-85 lg:text-lg">
          Para vincular este pago en nuestro sistema, confirma tu teléfono a
          continuación.
        </p>
      )}

      {isSuccess && postPaymentMode === "email-only" && (
        <p className="mb-6 font-[font1] text-base leading-relaxed opacity-85 lg:text-lg">
          Tu pago quedó vinculado. Si quieres, puedes dejar tu correo para
          recibir confirmaciones.
        </p>
      )}

      {isSuccess && postPaymentMode !== "none" && (
        <PostPaymentLeadForm
          enrollmentId={enrollmentId}
          planId={planId}
          mode={postPaymentMode}
          {...(payerCountry ? { defaultCountry: payerCountry } : {})}
        />
      )}

      {isSuccess && coursePortal && (
        <div className="mb-8 rounded-[var(--radius-2xl)] border border-blush/45 bg-blush/[0.14] p-5 sm:p-6">
          <div className="mb-3 font-[font2] text-xs uppercase tracking-[0.3em] text-[var(--cmp-accent)]">
            Portal de miembros
          </div>
          {coursePortal === "invite" ? (
            <>
              <p className="mb-5 font-[font1] text-sm leading-relaxed opacity-85 lg:text-base">
                {portalKind === "WORKSHOP"
                  ? "Te enviamos un correo para crear tu cuenta del portal de miembros: con ella podrás volver a entrar a la página completa de tu taller cuando quieras."
                  : "Te enviamos un correo para crear tu cuenta del portal de miembros: ahí encontrarás el enlace de las clases en vivo, las grabaciones y los módulos del curso."}
              </p>
              <Link href="/miembros/crear-cuenta" className="cmp-btn">
                Crear mi cuenta
              </Link>
            </>
          ) : (
            <>
              <p className="mb-5 font-[font1] text-sm leading-relaxed opacity-85 lg:text-base">
                {portalKind === "WORKSHOP"
                  ? "Ya tienes cuenta del portal. Entra para ver la página completa de tu taller."
                  : "Tu mensualidad quedó al día. Entra al portal para ver las próximas clases, grabaciones y módulos."}
              </p>
              <Link href="/miembros" className="cmp-btn">
                Entrar al portal
              </Link>
            </>
          )}
        </div>
      )}

      {/*
        Con portal, entrar es lo que la clienta quiere hacer ahora, así que
        es la acción principal y WhatsApp baja a secundaria. En terapias es al
        revés: lo siguiente es agendar.
      */}
      <div className="flex flex-col gap-3">
        {abrePortal ? (
          <Link
            href={coursePortal === "invite" ? "/miembros/crear-cuenta" : "/miembros"}
            className="cmp-btn w-full"
          >
            {coursePortal === "invite"
              ? "Crear mi cuenta"
              : portalKind === "WORKSHOP"
                ? "Ver mi taller"
                : "Entrar a mis clases"}
          </Link>
        ) : (
          <a
            href={buildWhatsAppUrl(whatsappMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="cmp-btn w-full"
          >
            {isSuccess ? "Agendar por WhatsApp" : "Escribir por WhatsApp"}
          </a>
        )}
        {abrePortal ? (
          <a
            href={buildWhatsAppUrl(whatsappMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="cmp-btn-soft w-full"
          >
            Escribir por WhatsApp
          </a>
        ) : (
          <Link href="/" className="cmp-btn-soft w-full">
            Volver al inicio
          </Link>
        )}
      </div>
    </PaymentSeasonFrame>
  );
};

export default Page;
