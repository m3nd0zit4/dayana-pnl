import { describe, expect, test } from "bun:test";

import { isSiteRail, opensReceiptCard, parseReceiptScan, type ReceiptScan } from "./receipt-scan-rules";

const scan = (over: Partial<ReceiptScan>): ReceiptScan => ({
  isReceipt: true,
  confidence: 0.9,
  method: "Nequi",
  amount: 150000,
  currency: "COP",
  reference: null,
  paidOn: null,
  payerName: null,
  summary: "Nequi 150.000 COP",
  problem: null,
  ...over,
});

describe("comprobantes por WhatsApp (dueña, 3-dic)", () => {
  test("Nequi, banco, Western Union, un recibo: sí abre la tarjeta", () => {
    for (const method of ["Nequi", "Bancolombia", "Western Union", "Recibo de caja", "Daviplata", "Zelle"]) {
      expect(opensReceiptCard(scan({ method }))).toBe(true);
    }
  });
  test("PayPal y Mercado Pago no (entran solos por la página)", () => {
    expect(opensReceiptCard(scan({ method: "PayPal" }))).toBe(false);
    expect(opensReceiptCard(scan({ method: "Mercado Pago" }))).toBe(false);
    expect(opensReceiptCard(scan({ method: null, summary: "Pago por PayPal de 34 USD" }))).toBe(false);
    expect(isSiteRail("MercadoPago")).toBe(true);
    expect(opensReceiptCard(scan({ method: "dayanabeltran.com", summary: "Pago confirmado en dayanabeltran.com por 595 USD" }))).toBe(false);
  });
  test("no es comprobante o no está claro: no", () => {
    expect(opensReceiptCard(scan({ isReceipt: false }))).toBe(false);
    expect(opensReceiptCard(scan({ confidence: 0.5 }))).toBe(false);
    expect(opensReceiptCard(null)).toBe(false);
  });
  test("lee la respuesta del modelo", () => {
    const s = parseReceiptScan('```json\n{"isReceipt": true, "confidence": 0.92, "method": "Nequi", "amount": "150.000", "currency": "cop", "summary": "Nequi"}\n```');
    expect(s?.isReceipt).toBe(true);
    expect(s?.amount).toBe(150000);
    expect(s?.currency).toBe("COP");
    expect(parseReceiptScan("no sé")).toBeNull();
  });
});
