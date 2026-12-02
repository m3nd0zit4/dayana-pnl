import type { Metadata } from "next";

import { BRAND } from "@/lib/contact";

/**
 * La vista previa de los enlaces de pago cuando se mandan por WhatsApp (dueña, 2-dic: «personalizar
 * los links de pago y de los paquetes… que tengan la estética de la Open Graph… la descripción y
 * toda la metadata de esos links la actualices en base a la info del link»).
 *
 * Una imagen por paquete (`public/og/pagar/<producto>.jpg`, 1200×630, hechas con Higgsfield a partir
 * de las fichas del rostro de Dayana y aprobadas por la dueña). El título y la descripción salen del
 * paquete; un enlace personal NUNCA lleva el nombre de la persona ni la nota: WhatsApp y los
 * robots de vista previa guardan esa tarjeta.
 *
 * Puro: las páginas leen el producto y llaman aquí.
 */

const OG_DIR = "/og/pagar";
const OG_SIZE = { width: 1200, height: 630 } as const;

/** Lo que dice cada paquete (lo mismo que su imagen). */
const PACKAGE_COPY: Record<string, { title: string; description: string }> = {
  "therapy-1": {
    title: "1 Sesión Privada",
    description: "Terapia 1:1 de 1 hora en vivo por Google Meet, desde la comodidad de tu casa.",
  },
  "therapy-3": {
    title: "Terapia Básica · Paquete de 3 Sesiones",
    description: "3 sesiones 1:1 de 1 hora en vivo por Google Meet, desde la comodidad de tu casa.",
  },
  "therapy-6": {
    title: "Inicio de Transformación · Paquete de 6 Sesiones",
    description: "6 sesiones 1:1 de 1 hora en vivo por Google Meet, desde la comodidad de tu casa.",
  },
  "therapy-12": {
    title: "Transformación Avanzada · Paquete de 12 Sesiones",
    description: "12 sesiones 1:1 de 1 hora en vivo por Google Meet, desde la comodidad de tu casa.",
  },
  "therapy-24": {
    title: "Transformación Premium · Paquete de 24 Sesiones",
    description: "Tu proceso completo: 24 sesiones 1:1 de 1 hora en vivo por Google Meet.",
  },
  "course-live": {
    title: "Curso en vivo con Dayana",
    description: "Grupo en Google Meet, cupo máximo 30 personas: un espacio real para aprender y compartir.",
  },
};

const IMAGES = new Set(Object.keys(PACKAGE_COPY));

export type OgProduct = {
  id: string;
  title: string;
  sessionsLabel?: string | null;
  description?: string | null;
};

/** «Seciones» en la descripción de la base → «Sesiones»; líneas unidas con « · ». */
export const cleanDescription = (text: string | null | undefined): string | null => {
  const lines = (text ?? "")
    .replace(/seciones/gi, (m) => (m[0] === "S" ? "Sesiones" : "sesiones"))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const joined = lines.join(" · ");
  return joined ? (joined.length > 200 ? `${joined.slice(0, 197).trimEnd()}…` : joined) : null;
};

/** La imagen del paquete, o la del enlace personal si el paquete no tiene una propia. */
export const ogImageFor = (productId: string | null | undefined): string =>
  `${OG_DIR}/${productId && IMAGES.has(productId) ? productId : "enlace"}.jpg`;

const build = (title: string, description: string, image: string, alt: string): Metadata => ({
  title,
  description,
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    locale: "es_ES",
    siteName: BRAND.name,
    title,
    description,
    images: [{ url: image, ...OG_SIZE, alt }],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
});

/** `/pagar/p/<producto>` y `/pagar/<token>` de un paquete. */
export const packageLinkMetadata = (product: OgProduct | null): Metadata => {
  if (!product) return paymentLinkFallbackMetadata();
  const copy = PACKAGE_COPY[product.id];
  const name = copy?.title ?? (product.sessionsLabel?.trim() || product.title);
  const description =
    copy?.description ?? cleanDescription(product.description) ?? `Tu proceso con ${BRAND.name}. Pago seguro con PayPal o Mercado Pago.`;
  return build(`${name} | ${BRAND.name}`, description, ogImageFor(product.id), `${name} con ${BRAND.name}`);
};

/** Enlace personal sin paquete conocido (monto libre) o que ya no existe. */
export const paymentLinkFallbackMetadata = (): Metadata =>
  build(
    `Tu enlace de pago | ${BRAND.name}`,
    "Tu proceso con Dayana. Pago seguro con PayPal o Mercado Pago.",
    ogImageFor(null),
    `Tu proceso con ${BRAND.name}`
  );

/** `/pagar/terapias`: todas las terapias. */
export const allTherapiesMetadata = (): Metadata =>
  build(
    `Elige tu proceso de sanación | ${BRAND.name}`,
    "Terapias 1:1 en vivo por Google Meet: paquetes de 1, 3, 6, 12 o 24 sesiones.",
    `${OG_DIR}/terapias.jpg`,
    `Terapias 1:1 con ${BRAND.name}`
  );
