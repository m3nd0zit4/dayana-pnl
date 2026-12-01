import { NextRequest, NextResponse } from "next/server";
import { EnrollmentStatus } from "@prisma/client";
import { z } from "zod";
import { requireManualPaymentStaff } from "@/lib/auth/api-staff";
import { fireAuditLog } from "@/lib/crm/audit";
import { unidentifiedSitePaymentsFor } from "@/lib/crm/duplicate-payments";
import { adoptPlaceholderContact } from "@/lib/crm/whatsapp-agent/receipts";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const schema = z.object({
  /** La matrícula sobre la que Dayana iba a registrar el pago a mano. */
  enrollmentId: z.string().min(1).max(64),
  /** El pago de la página sin identificar que es ese mismo. */
  paymentId: z.string().min(1).max(64),
});

/**
 * «Es el mismo pago» (dueña, 30-nov: los duplicados casi siempre son los sin identificar): en
 * vez de registrar otro pago, el de la página sin identificar se une al contacto real (su
 * matrícula y su pago pasan a esa persona y el contacto temporal se borra). La matrícula que se
 * había abierto solo para registrar este pago, sin pagos, queda cancelada.
 */
export async function POST(req: NextRequest) {
  const staff = await requireManualPaymentStaff();
  if (staff instanceof NextResponse) return staff;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "missing_fields" }, { status: 400 });

  const enrollment = await prisma.enrollment.findUnique({
    where: { id: parsed.data.enrollmentId },
    select: { id: true, contactId: true, status: true, _count: { select: { payments: true } } },
  });
  if (!enrollment) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const match = (await unidentifiedSitePaymentsFor(enrollment.id)).find((p) => p.id === parsed.data.paymentId);
  if (!match) return NextResponse.json({ error: "not_unidentified" }, { status: 409 });

  const adopted = await adoptPlaceholderContact(match.placeholderContactId, enrollment.contactId, staff.id);
  if (!adopted) return NextResponse.json({ error: "link_failed" }, { status: 409 });

  const cancelled =
    enrollment.status === EnrollmentStatus.PENDING_PAYMENT && enrollment._count.payments === 0
      ? await prisma.enrollment
          .updateMany({
            where: { id: enrollment.id, status: EnrollmentStatus.PENDING_PAYMENT },
            data: { status: EnrollmentStatus.CANCELLED },
          })
          .then((r) => r.count > 0)
      : false;

  fireAuditLog({
    staffUserId: staff.id,
    action: "UPDATE",
    entityType: "Payment",
    entityId: match.id,
    changes: { linkedUnidentifiedTo: enrollment.contactId, fromPlaceholder: match.placeholderContactId, cancelledEnrollment: cancelled ? enrollment.id : null },
  });

  return NextResponse.json({ ok: true, paymentId: match.id, cancelledEnrollment: cancelled });
}
