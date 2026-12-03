import { foldForSearch } from "../search-normalize";

/**
 * Comprobantes de pago por WhatsApp, aunque la IA no conteste (dueña, 3-dic: «los pagos ya no se
 * están detectando cuando se envía una imagen… que sea inteligente: si es por PayPal no envía la
 * solicitud de añadirlo, si es por Mercado Pago tampoco, pero si es por otro medio sí; un recibo
 * cuenta, un pantallazo de Nequi también»).
 *
 * Antes el comprobante solo quedaba si la IA corría y usaba `register_payment_receipt`. Pero la
 * IA no corre en muchos chats (clienta, favorito, después de la llamada, «contacto conocido»):
 * Grett, Johana, María y Flor mandaron capturas entre el 1 y el 3-dic y no salió la tarjeta.
 * Ahora cada foto o PDF que manda la persona se mira aparte (`receipt-scan.ts`) y, si es un
 * comprobante, queda «por confirmar» con el aviso a Dayana.
 *
 * Puro.
 */

export type ReceiptScan = {
  /** ¿Es un comprobante de un pago hecho (no una factura, ni una cotización, ni otra foto)? */
  isReceipt: boolean;
  /** 0–1. */
  confidence: number;
  method: string | null;
  amount: number | null;
  currency: string | null;
  reference: string | null;
  paidOn: string | null;
  payerName: string | null;
  summary: string | null;
  problem: string | null;
};

/** PayPal y Mercado Pago son los rieles de la página: esos pagos entran solos al CRM. */
// También la confirmación de la propia página (Grett, 3-dic: «Pago confirmado en dayanabeltran.com por 595 USD»).
const SITE_RAIL = /\b(paypal|pay pal|mercado ?pago|mercadopago|mercado libre|dayanabeltran(\.com)?|pagina de dayana)\b/;
export const isSiteRail = (method: string | null | undefined, summary?: string | null): boolean =>
  SITE_RAIL.test(foldForSearch(`${method ?? ""} ${summary ?? ""}`));

export const MIN_CONFIDENCE = 0.7;

/** ¿Abre la tarjeta «Confirmar pago»? Un comprobante claro que no es de PayPal ni de Mercado Pago. */
export const opensReceiptCard = (scan: ReceiptScan | null): boolean =>
  Boolean(scan && scan.isReceipt && scan.confidence >= MIN_CONFIDENCE && !isSiteRail(scan.method, scan.summary));

/** Lo que devuelve el modelo, ya limpio (nunca lanza). */
export const parseReceiptScan = (text: string | null | undefined): ReceiptScan | null => {
  const m = /\{[\s\S]*\}/.exec(text ?? "");
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]) as Record<string, unknown>;
    const str = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
    const num = (x: unknown) => {
      // «150.000» / «1,250,000» son miles; «63,74» / «63.74» decimales.
      const s = typeof x === "string" ? x.replace(/[^\d.,]/g, "") : "";
      const n =
        typeof x === "number"
          ? x
          : /^\d{1,3}([.,]\d{3})+$/.test(s)
            ? Number(s.replace(/[.,]/g, ""))
            : Number(s.replace(",", "."));
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const conf = typeof v.confidence === "number" ? v.confidence : Number(v.confidence);
    return {
      isReceipt: v.isReceipt === true || v.isReceipt === "true",
      confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0,
      method: str(v.method, 60),
      amount: num(v.amount),
      currency: str(v.currency, 3)?.toUpperCase() ?? null,
      reference: str(v.reference, 80),
      paidOn: str(v.paidOn, 40),
      payerName: str(v.payerName, 100),
      summary: str(v.summary, 200),
      problem: str(v.problem, 200),
    };
  } catch {
    return null;
  }
};

/** Las categorías del chat que no son de trabajo: ahí no se busca nada. */
export const NOT_WORK = new Set(["personal", "equipo", "negocio"]);

export const RECEIPT_PROMPT = `Mira este archivo que una persona le mandó por WhatsApp a Dayana Beltrán (terapeuta). ¿Es un COMPROBANTE de un pago ya hecho: captura de una transferencia o consignación (Bancolombia, Nequi, Daviplata, Davivienda, BBVA, Western Union, Remitly, Global66, Zelle, Yape, Plin, SPEI/OXXO, PayPal, Mercado Pago u otro), un recibo, un voucher, un giro?
No es comprobante: una factura o cotización sin pagar, una foto de una persona o un lugar, un meme, una captura de un chat, un enlace de pago sin pagar, una transferencia RECHAZADA o pendiente (eso va en "problem").
Responde SOLO con JSON:
{"isReceipt": true|false, "confidence": 0..1, "method": "banco o medio, como se ve", "amount": número sin símbolos o null, "currency": "COP|USD|MXN|EUR|PEN|… o null", "reference": "número de comprobante o null", "paidOn": "fecha como se ve o null", "payerName": "quien ENVÍA el dinero o null (nunca quien lo recibe: Dayana, Diana Beltrán)", "summary": "una línea para Dayana: medio, monto, a nombre de quién", "problem": "solo si algo está raro (rechazada, pendiente, otro titular, no se lee) o null"}`;
