import crypto from "crypto";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/notifications/channels/email";
import { sendPushToStaff } from "@/lib/notifications/channels/push";
import { rateLimit } from "@/lib/api/rate-limit";

// Fixed recipient by design: manual payment registration is gated behind a
// code sent to Dayana's own inbox, independent of any Contact/StaffUser
// record, so a compromised staff account alone can't approve a payment.
const VERIFICATION_EMAIL = "dianamilenabr2007@gmail.com";
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
/**
 * Segundo camino del código (dueña, 30-nov: «la capacidad de enviar correos se llenó»): un
 * aviso push a los dispositivos de la dueña (OWNER). Solo a los registrados hace más de 7 días,
 * para que una cuenta robada no pueda conectar su navegador y recibir el código ella misma.
 */
export const PUSH_DEVICE_MIN_AGE_MS = 7 * 24 * 3600_000;

export type OtpChannel = "email" | "push";

const hashCode = (code: string) =>
  crypto.createHash("sha256").update(code).digest("hex");

const generateCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

export type RequestOtpResult =
  | { ok: true; via: OtpChannel[] }
  | { ok: false; error: "rate_limited" | "email_failed" };

export const requestPaymentOtp = async (input: {
  staffUserId: string;
  staffName: string;
  enrollmentId?: string;
  context?: string;
}): Promise<RequestOtpResult> => {
  const rl = rateLimit(`payment-otp-send:${input.staffUserId}`, 3, 10 * 60_000);
  if (!rl.ok) return { ok: false, error: "rate_limited" };

  const code = generateCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  await prisma.$transaction([
    prisma.paymentVerificationCode.updateMany({
      where: { staffUserId: input.staffUserId, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.paymentVerificationCode.create({
      data: {
        codeHash: hashCode(code),
        email: VERIFICATION_EMAIL,
        staffUserId: input.staffUserId,
        enrollmentId: input.enrollmentId ?? null,
        expiresAt,
      },
    }),
  ]);

  const via: OtpChannel[] = [];
  const pushed = await sendCodeByPush(code, input).catch((e) => {
    console.error("[payment-otp] push failed", e);
    return 0;
  });
  if (pushed > 0) via.push("push");

  try {
    await sendEmail({
      to: VERIFICATION_EMAIL,
      subject: "Código para registrar un pago",
      html: `<p>${input.staffName} quiere registrar un pago${
        input.context ? ` (${input.context})` : ""
      } en el CRM.</p><p>Código de verificación:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>Vence en 10 minutos.</p>`,
      text: `${input.staffName} quiere registrar un pago${
        input.context ? ` (${input.context})` : ""
      } en el CRM.\n\nCódigo de verificación: ${code}\n\nVence en 10 minutos.`,
    });
    via.push("email");
  } catch (e) {
    console.error("[payment-otp] send failed", e);
    if (via.length === 0) return { ok: false, error: "email_failed" };
  }

  return { ok: true, via };
};

const sendCodeByPush = async (
  code: string,
  input: { staffName: string; context?: string }
): Promise<number> => {
  const owners = await prisma.staffUser.findMany({
    where: { role: "OWNER", isActive: true },
    select: { id: true },
  });
  return sendPushToStaff(
    owners.map((o) => o.id),
    {
      title: `Código para registrar un pago: ${code}`,
      body: `${input.staffName} quiere registrar un pago${input.context ? ` (${input.context})` : ""}. Vence en 10 minutos.`,
      href: "/admin",
      tag: "payment-otp",
      urgent: true,
    },
    { registeredBefore: new Date(Date.now() - PUSH_DEVICE_MIN_AGE_MS) }
  );
};

export type VerifyOtpResult =
  | { ok: true }
  | { ok: false; error: "invalid_code" | "expired_code" | "too_many_attempts" };

/**
 * Checks the code but does NOT consume it — the caller may still reject the
 * payment for unrelated reasons (price cap, ACTIVE_THERAPY_EXISTS) and the
 * staff member must be able to retry with the same code rather than burning
 * it on a correct-code-but-rejected-payment attempt. Call `consumePaymentOtp`
 * only once the payment actually goes through.
 */
export const peekPaymentOtp = async (input: {
  staffUserId: string;
  code: string;
}): Promise<VerifyOtpResult> => {
  const row = await prisma.paymentVerificationCode.findFirst({
    where: { staffUserId: input.staffUserId, usedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!row || row.expiresAt < new Date()) {
    return { ok: false, error: "expired_code" };
  }

  if (row.attempts >= MAX_ATTEMPTS) {
    await prisma.paymentVerificationCode.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    });
    return { ok: false, error: "too_many_attempts" };
  }

  if (hashCode(input.code.trim()) !== row.codeHash) {
    await prisma.paymentVerificationCode.update({
      where: { id: row.id },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, error: "invalid_code" };
  }

  return { ok: true };
};

export const consumePaymentOtp = async (staffUserId: string): Promise<void> => {
  await prisma.paymentVerificationCode.updateMany({
    where: { staffUserId, usedAt: null },
    data: { usedAt: new Date() },
  });
};
