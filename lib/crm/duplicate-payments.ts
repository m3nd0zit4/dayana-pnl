import { PaymentProvider, PaymentStatus } from "@prisma/client";
import { prisma } from "../db";
import { PLACEHOLDER_PHONE_PREFIX } from "./checkout-placeholder";

/**
 * Pagos duplicados (dueña, 30-nov: «se está haciendo registro duplicado de pagos… casi siempre
 * estos duplicados son los que están sin identificar»).
 *
 * Dos formas en que un mismo dinero (o una misma compra) aparece dos veces:
 *
 * 1. **Un pago de la página queda sin identificar** (contacto temporal `+pending:` porque la
 *    persona no llenó `/pago/exito`) y después Dayana lo registra a mano desde WhatsApp sobre
 *    el contacto real (Carlos Castillo, 10/14-nov: PayPal 63.74 USD del taller sin identificar
 *    + «manual» 63.74 USD del mismo taller). Antes de registrar un pago manual se buscan los de
 *    la página sin identificar del mismo producto: si es el mismo, se UNE al contacto real en
 *    vez de registrar otro.
 * 2. **La persona paga dos veces en la página** (Francisco, 30-nov: dos órdenes de PayPal
 *    cobradas a los 4 minutos, mismo correo y mismo paquete). Ahí PayPal sí cobró dos veces: el
 *    CRM no lo puede deshacer solo; avisa a Dayana para que revise y reembolse uno en PayPal (el
 *    webhook del reembolso lo marca REFUNDED y sale de las estadísticas).
 */

/** Pagos de la página (PayPal / Mercado Pago) que entraron sin identificar. */
const SITE_PROVIDERS: PaymentProvider[] = [PaymentProvider.PAYPAL, PaymentProvider.MERCADO_PAGO];
/** Hasta cuántos días atrás un pago sin identificar puede ser el que Dayana va a registrar. */
export const UNIDENTIFIED_LOOKBACK_DAYS = 30;

export type UnidentifiedPayment = {
  id: string;
  provider: string;
  amountMinor: number;
  currency: string;
  paidAt: string | null;
  /** El nombre que dejó en la pasarela (puede no ser el de la persona: alguien le pagó). */
  payerName: string | null;
  payerEmail: string | null;
  placeholderContactId: string;
};

/**
 * Los pagos aprobados de la página, sin identificar (contacto temporal), del mismo producto que
 * esta matrícula, de los últimos 30 días. Lo más reciente primero, hasta 5.
 */
export const unidentifiedSitePaymentsFor = async (enrollmentId: string, now = new Date()): Promise<UnidentifiedPayment[]> => {
  const enrollment = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { productId: true, contactId: true },
  });
  if (!enrollment) return [];
  const rows = await prisma.payment.findMany({
    where: {
      status: PaymentStatus.APPROVED,
      provider: { in: SITE_PROVIDERS },
      createdAt: { gte: new Date(now.getTime() - UNIDENTIFIED_LOOKBACK_DAYS * 86400_000) },
      enrollment: {
        productId: enrollment.productId,
        contactId: { not: enrollment.contactId },
        contact: { phoneE164: { startsWith: PLACEHOLDER_PHONE_PREFIX } },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      id: true,
      provider: true,
      amountMinor: true,
      currency: true,
      paidAt: true,
      payerEmail: true,
      enrollment: { select: { contact: { select: { id: true, firstName: true, lastName: true, email: true } } } },
    },
  });
  return rows.map((r) => {
    const c = r.enrollment.contact;
    const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
    return {
      id: r.id,
      provider: r.provider,
      amountMinor: r.amountMinor,
      currency: r.currency,
      paidAt: r.paidAt?.toISOString() ?? null,
      payerName: name && name.toLowerCase() !== "pendiente" ? name : null,
      payerEmail: r.payerEmail ?? c.email ?? null,
      placeholderContactId: c.id,
    };
  });
};

/**
 * Otro pago aprobado de la página, del mismo correo y el mismo producto, en las 24 h alrededor
 * de este: la persona pagó dos veces. Null si no.
 */
export const doubleSitePaymentOf = async (paymentId: string) => {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, provider: true, payerEmail: true, createdAt: true, enrollment: { select: { productId: true } } },
  });
  if (!p || !SITE_PROVIDERS.includes(p.provider) || !p.payerEmail?.trim()) return null;
  return prisma.payment.findFirst({
    where: {
      id: { not: p.id },
      status: PaymentStatus.APPROVED,
      provider: { in: SITE_PROVIDERS },
      payerEmail: { equals: p.payerEmail.trim(), mode: "insensitive" },
      enrollment: { productId: p.enrollment.productId },
      createdAt: { gte: new Date(p.createdAt.getTime() - 86400_000), lte: new Date(p.createdAt.getTime() + 86400_000) },
    },
    select: { id: true, provider: true, providerPaymentId: true, amountMinor: true, currency: true, createdAt: true },
  });
};
