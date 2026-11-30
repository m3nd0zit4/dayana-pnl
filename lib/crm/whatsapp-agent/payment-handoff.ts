import type { WhatsAppAiConfig } from "../whatsapp-ai-config";

/**
 * La IA no comparte medios de pago (dueña, 30-nov, Orlando +58: a «¿cuál sería la
 * forma de pago para tres sesiones?» le llegaron los datos de Bancolombia; «Dijimos
 * que él no envía medios de pago. Si preguntan por medios de pago, se los redirige a
 * Dayana»). Con `payments.aiShares` apagado (por defecto) la IA no ve cuentas ni
 * enlaces de pago, no tiene send_payment_info / send_payment_link, y cualquier
 * respuesta que fuera a llevar datos o un enlace de pago se cambia por este texto.
 */
export const PAYMENT_TO_DAYANA_REPLY =
  "Claro que sí 🙏 Le paso tu mensaje a Dayana para que ella te indique la forma de pago. Te escribe por aquí.";

export const aiSharesPayment = (config: WhatsAppAiConfig): boolean => config.payments.aiShares === true;

/** La misma configuración sin nada de pago que la IA pueda mandar (los comprobantes siguen). */
export const withoutPaymentSharing = (config: WhatsAppAiConfig): WhatsAppAiConfig => ({
  ...config,
  payments: { ...config.payments, methods: [], sendLinks: false },
});
