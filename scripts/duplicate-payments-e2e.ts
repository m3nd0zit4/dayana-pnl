/**
 * Pagos duplicados (30-nov), contra neondb_dev:
 * 1. un pago de la página sin identificar del mismo producto aparece al ir a registrar uno manual;
 * 2. unirlo pasa su matrícula al contacto real y borra el temporal;
 * 3. dos pagos de la página del mismo correo y producto en 24 h se detectan como pago doble.
 *
 *   bun --env-file=.env scripts/duplicate-payments-e2e.ts
 */
import { EnrollmentStatus, PaymentProvider, PaymentStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { doubleSitePaymentOf, unidentifiedSitePaymentsFor } from "@/lib/crm/duplicate-payments";
import { adoptPlaceholderContact } from "@/lib/crm/whatsapp-agent/receipts";

const db = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname;
if (db !== "/neondb_dev") {
  console.error(`La base es ${db}, no /neondb_dev: no corro.`);
  process.exit(1);
}
let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✅" : "❌"} ${label}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failures++;
};
const run = String(Date.now()).slice(-7);
const ids = { contacts: [] as string[], enrollments: [] as string[], payments: [] as string[] };

const main = async () => {
  const product = await prisma.product.findFirst({ where: { isActive: true }, select: { id: true } });
  if (!product) throw new Error("sin producto");
  const mkContact = async (phone: string, first: string, email?: string) => {
    const c = await prisma.contact.create({ data: { phoneE164: phone, firstName: first, email: email ?? null } });
    ids.contacts.push(c.id);
    return c;
  };
  const mkEnrollment = async (contactId: string, status: EnrollmentStatus) => {
    const e = await prisma.enrollment.create({ data: { contactId, productId: product.id, status, currency: "USD", amountMinor: 6374 } });
    ids.enrollments.push(e.id);
    return e;
  };
  const mkPayment = async (enrollmentId: string, pid: string, email: string) => {
    const p = await prisma.payment.create({
      data: { enrollmentId, provider: PaymentProvider.PAYPAL, providerPaymentId: pid, status: PaymentStatus.APPROVED, currency: "USD", amountMinor: 6374, payerEmail: email, paidAt: new Date() },
    });
    ids.payments.push(p.id);
    return p;
  };

  // 1. Sin identificar + el contacto real con la matrícula abierta para registrar a mano.
  const placeholder = await mkContact(`+pending:e2e-${run}`, "Carlos Roberto", `pagador-${run}@example.com`);
  const siteEnr = await mkEnrollment(placeholder.id, EnrollmentStatus.ACTIVE);
  const sitePay = await mkPayment(siteEnr.id, `E2E-${run}-A`, `pagador-${run}@example.com`);
  const real = await mkContact(`+50490${run}`, "Carlos");
  const manualEnr = await mkEnrollment(real.id, EnrollmentStatus.PENDING_PAYMENT);
  const found = await unidentifiedSitePaymentsFor(manualEnr.id);
  check("al registrar a mano aparece el pago de la página sin identificar", found.some((f) => f.id === sitePay.id && f.payerName === "Carlos Roberto"), found);
  const realOther = await mkContact(`+50491${run}`, "Otra");
  const otherProduct = await prisma.product.findFirst({ where: { isActive: true, id: { not: product.id } }, select: { id: true } });
  if (otherProduct) {
    const e = await prisma.enrollment.create({ data: { contactId: realOther.id, productId: otherProduct.id, status: EnrollmentStatus.PENDING_PAYMENT, currency: "USD" } });
    ids.enrollments.push(e.id);
    check("de otro producto no aparece", (await unidentifiedSitePaymentsFor(e.id)).every((f) => f.id !== sitePay.id));
  }

  // 2. Unirlo: la matrícula y el pago pasan al contacto real; el temporal se borra.
  const adopted = await adoptPlaceholderContact(placeholder.id, real.id, null);
  const moved = await prisma.enrollment.findUnique({ where: { id: siteEnr.id }, select: { contactId: true } });
  const gone = await prisma.contact.findUnique({ where: { id: placeholder.id } });
  check("unido: la matrícula de la página es del contacto real y el temporal ya no existe", adopted && moved?.contactId === real.id && !gone, { adopted, moved, gone: Boolean(gone) });
  check("después de unirlo ya no aparece como sin identificar", (await unidentifiedSitePaymentsFor(manualEnr.id)).length === 0);

  // 3. Pago doble: mismo correo y producto, dos órdenes.
  const p2Contact = await mkContact(`+1979${run}`, "Francisco", `fran-${run}@example.com`);
  const e1 = await mkEnrollment(p2Contact.id, EnrollmentStatus.ACTIVE);
  const e2 = await mkEnrollment(p2Contact.id, EnrollmentStatus.ACTIVE);
  const a = await mkPayment(e1.id, `E2E-${run}-B`, `fran-${run}@example.com`);
  const b = await mkPayment(e2.id, `E2E-${run}-C`, `FRAN-${run}@example.com`);
  const twin = await doubleSitePaymentOf(b.id);
  check("pago doble en la página: se detecta el otro (correo sin importar mayúsculas)", twin?.id === a.id, twin);
  check("un pago solo no es doble", (await doubleSitePaymentOf(sitePay.id)) === null);
};

main()
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await prisma.payment.deleteMany({ where: { id: { in: ids.payments } } }).catch(() => undefined);
    await prisma.enrollment.deleteMany({ where: { id: { in: ids.enrollments } } }).catch(() => undefined);
    await prisma.contact.deleteMany({ where: { id: { in: ids.contacts } } }).catch(() => undefined);
    console.log(failures === 0 ? "\nTodo bien." : `\n${failures} fallaron.`);
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
