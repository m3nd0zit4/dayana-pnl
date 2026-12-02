import type { GiftFileKind } from "./types";

/**
 * Textos del regalo. Puro: lo único que lee es `NEXT_PUBLIC_SITE_URL`.
 */

/**
 * Reemplaza `{nombre}`. Sin nombre seguro: «Hola {nombre},» → «Hola,»,
 * «¡Hola {nombre}!» → «¡Hola!» y cualquier otro `{nombre}` se quita sin dejar
 * espacios ni signos sueltos.
 */
export const renderGiftMessage = (message: string, name: string | null): string => {
  const safe = name?.trim();
  if (safe) return message.replace(/\{nombre\}/gi, safe);
  return message
    .replace(/,[ \t]*\{nombre\}[ \t]*([!?.])/gi, "$1")
    .replace(/[ \t]*\{nombre\}[ \t]*([,;:!?.])/gi, "$1")
    .replace(/[ \t]*\{nombre\}/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,;:!?.])/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
};

/**
 * Quita el saludo propio del mensaje cuando va dentro de una plantilla que ya saluda
 * («Hola {{nombre}}, {{mensaje}}»). Solo si es seguro: saludo + hasta tres palabras (el
 * nombre) + coma, punto, «!» o un emoji. «Hola Ana 🙏 Hoy es…» → «Hoy es…». Si no, igual.
 */
const GREETING =
  /^\s*¡?(?:hola|buen[oa]s?\s+(?:d[ií]as|tardes|noches))(?:\s+\p{L}[\p{L}'-]*){0,3}\s*(?:[,.!]+|\p{Extended_Pictographic}[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]*)\s*/iu;

export const withoutGreeting = (text: string): string => text.replace(GREETING, "").trim() || text;

const siteUrl = (): string => {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://www.dayanabeltran.com";
  return raw.replace(/\/+$/, "");
};

export const giftPageUrl = (token: string): string => `${siteUrl()}/regalo/${token}`;

const SMS_MAX = 160;

/** Quita tildes y todo lo que no sea ASCII imprimible (GSM-7 seguro). */
const gsm = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[¡¿]/g, "")
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** «Hola Ana, Dayana te envio un regalo: <título>. Miralo aqui: <url>», ≤ 160. */
export const giftSmsText = (input: { name: string | null; title: string; url: string }): string => {
  const name = input.name ? gsm(input.name) : "";
  const title = gsm(input.title);
  const build = (n: string, t: string): string =>
    `${n ? `Hola ${n}, Dayana` : "Dayana"} te envio un regalo${t ? `: ${t}` : ""}. Miralo aqui: ${input.url}`;

  const fit = (n: string): string | null => {
    if (build(n, title).length <= SMS_MAX) return build(n, title);
    let t = title;
    while (t.length > 0 && build(n, `${t}...`).length > SMS_MAX) t = t.slice(0, -1).trimEnd();
    return t.length >= 8 ? build(n, `${t}...`) : null;
  };

  const bare = build("", "");
  return fit(name) ?? fit("") ?? (bare.length <= SMS_MAX ? bare : `Dayana te envio un regalo: ${input.url}`);
};

/** Solo https con un host válido (con punto, sin usuario ni clave). */
export const isSafeGiftUrl = (url: string): boolean => {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password;
  } catch {
    return false;
  }
};

const DOCUMENT_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
]);

export const giftFileKind = (mimeType: string): GiftFileKind | null => {
  const m = mimeType.toLowerCase().split(";")[0].trim();
  if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(m)) return "image";
  if (m === "video/mp4") return "video";
  if (["audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/x-m4a", "audio/m4a"].includes(m)) return "audio";
  if (DOCUMENT_MIMES.has(m)) return "document";
  return null;
};
