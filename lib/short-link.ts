import crypto from "crypto";

/**
 * Enlace corto firmado: `https://www.dayanabeltran.com/l/<código>` abre otro enlace (Meet, pago,
 * comunidad, grabación). Es el botón de enlace de las plantillas de WhatsApp: Meta solo deja
 * cambiar el final de un enlace de botón, así que todos pasan por aquí.
 *
 * El código lleva el destino firmado con `AUTH_SECRET`: sin la firma, `/l/` serviría para mandar
 * a cualquiera a cualquier web desde nuestro dominio. Solo destinos `https://`.
 */

const SIGNATURE_LENGTH = 16;

const signingKey = (): string => {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error("AUTH_SECRET es obligatorio para firmar enlaces cortos.");
  return secret;
};

const sign = (data: string): string =>
  crypto.createHmac("sha256", signingKey()).update(`short-link:${data}`).digest("base64url").slice(0, SIGNATURE_LENGTH);

export const isShortLinkTarget = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && Boolean(u.hostname);
  } catch {
    return false;
  }
};

/** El código del enlace (sin la base). Lanza si el destino no es https. */
export const encodeShortLink = (target: string): string => {
  const url = target.trim();
  if (!isShortLinkTarget(url)) throw new Error("El destino de un enlace corto tiene que ser https://");
  const data = Buffer.from(url).toString("base64url");
  return `${data}.${sign(data)}`;
};

/** El destino, o `null` si el código está roto o la firma no cuadra. */
export const decodeShortLink = (code: string): string | null => {
  const dot = code.lastIndexOf(".");
  if (dot <= 0) return null;
  const data = code.slice(0, dot);
  let expected: string;
  try {
    expected = sign(data);
  } catch {
    return null;
  }
  const a = Buffer.from(code.slice(dot + 1));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const url = Buffer.from(data, "base64url").toString("utf8");
  return isShortLinkTarget(url) ? url : null;
};
