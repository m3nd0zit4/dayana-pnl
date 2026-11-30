import { foldForSearch } from "../search-normalize";

/**
 * Quién pagó NO es a quién se le pagó (David, +57 313…, 30-nov): el comprobante de
 * Nequi decía «a Diana Milena Beltran Riveros» y la IA lo guardó como `payerName`;
 * al confirmar el comprobante, el contacto nuevo quedó con el nombre de Dayana.
 * El nombre de Dayana y el del titular de una cuenta de pago nunca son quien pagó.
 */

const tokens = (s: string) =>
  foldForSearch(s)
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);

/** Dayana con cualquiera de sus nombres: Diana / Dayana + Beltrán. */
const isDayana = (words: string[]) =>
  words.includes("beltran") && words.some((w) => w === "diana" || w === "dayana" || w === "dayanna");

/** Titulares en textos de pago: «A nombre de X», «Nombre: X», «Titular: X». */
export const holderNames = (texts: (string | null | undefined)[]): string[] => {
  const out: string[] = [];
  for (const t of texts) {
    for (const m of (t ?? "").matchAll(/(?:a nombre de|nombre\s*:|titular\s*:)\s*([^\n,.;]{3,60})/gi)) out.push(m[1].trim());
  }
  return out;
};

/** ¿Es el nombre de quien recibe el pago (Dayana o el titular de una cuenta)? */
export const isRecipientName = (name: string | null | undefined, holders: string[] = []): boolean => {
  const words = tokens(name ?? "");
  if (!words.length) return false;
  if (isDayana(words)) return true;
  return holders.some((h) => {
    const hw = tokens(h);
    const shared = hw.filter((w) => words.includes(w)).length;
    return shared >= Math.min(2, hw.length);
  });
};

/** El nombre de quien pagó, o null si es el de quien recibe. */
export const payerOrNull = (name: string | null | undefined, holders: string[] = []): string | null =>
  name?.trim() && !isRecipientName(name, holders) ? name.trim() : null;
