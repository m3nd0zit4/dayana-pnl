import { z } from "zod";

/**
 * Cupo premium de un evento gratuito (como el VIP de la referencia): la
 * inscripción es SIEMPRE gratis primero; en la página de confirmación salen
 * dos tarjetas, «Gratis» (lo que ya tiene) y «Premium» (lo mismo + extras,
 * de pago). El pago va por el checkout del propio sitio (`/pagar/…`), nunca
 * por un enlace externo.
 *
 * Vive en un `SiteSetting` por evento (`free_event.premium.<id>`): sin
 * migración, y lo edita la dueña o un agente por MCP (`free_event_premium_*`).
 */
export const premiumSettingKey = (eventId: string) => `free_event.premium.${eventId}`;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Sólo el checkout del sitio: un enlace de pago (`/pagar/<token>`) o un producto (`/pagar/p/<id>`). */
export const checkoutPathSchema = z
  .string()
  .trim()
  .regex(/^\/pagar\/(p\/)?[A-Za-z0-9_-]+$/, "El pago tiene que ser del sitio: /pagar/<enlace> o /pagar/p/<producto>.");

export const premiumSchema = z
  .object({
    enabled: z.boolean(),
    /** Nombre del cupo («Cupo Premium», «Pase VIP»). */
    title: text(40),
    /** Una frase: por qué conviene. */
    pitch: text(160),
    /** Precio tal cual se muestra («USD 37», «$150.000 COP»). */
    priceLabel: text(30),
    /** Precio de referencia tachado, opcional («antes USD 97»). */
    compareAtLabel: text(40).nullable(),
    /** Lo que suma sobre el cupo gratis (3–6 cosas). */
    extras: z.array(text(120)).min(1).max(6),
    ctaLabel: text(40),
    checkoutPath: checkoutPathSchema,
    /** Cinta en la esquina («Recomendado por Dayana»). */
    ribbon: text(40).nullable(),
  })
  .strict();
export type FreeEventPremium = z.infer<typeof premiumSchema>;

/** Lo que trae el cupo gratis (siempre igual; el evento no se cobra). */
export const FREE_TIER_ITEMS = [
  "El encuentro en vivo con Dayana",
  "Recordatorios por correo y WhatsApp",
] as const;

export const parsePremium = (raw: string | null): FreeEventPremium | null => {
  if (!raw) return null;
  try {
    const r = premiumSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
};
