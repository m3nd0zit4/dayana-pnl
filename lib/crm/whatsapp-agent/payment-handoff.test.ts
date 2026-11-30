import { expect, test } from "bun:test";
import { defaultWhatsAppAiConfig } from "../whatsapp-ai-config";
import { aiSharesPayment, PAYMENT_TO_DAYANA_REPLY, withoutPaymentSharing } from "./payment-handoff";
import { isPaymentData } from "./chat-payment-link";

test("por defecto la IA no comparte medios de pago", () => {
  const c = defaultWhatsAppAiConfig();
  expect(aiSharesPayment(c)).toBe(false);
  const withMethods = { ...c, payments: { ...c.payments, methods: [{ key: "b", label: "Bancolombia", when: "", details: "Bancolombia 123", enabled: true }] } };
  const off = withoutPaymentSharing(withMethods);
  expect(off.payments.methods).toEqual([]);
  expect(off.payments.sendLinks).toBe(false);
  expect(off.payments.receipts).toBe(c.payments.receipts);
});

test("el texto de pase a Dayana no trae datos de pago", () => {
  expect(isPaymentData(PAYMENT_TO_DAYANA_REPLY)).toBe(false);
  expect(isPaymentData("Bancolombia\nN° Cuenta: 15460415745")).toBe(true);
});
