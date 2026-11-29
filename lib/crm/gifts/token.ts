import crypto from "crypto";

/**
 * Token de la página del regalo (`/regalo/<token>`). Sin columna en la base:
 * es un HMAC de `sendId` + `contactId`, así que no se puede adivinar ni
 * fabricar, y la página lo verifica y además comprueba que la entrega exista.
 *
 * Formato: `1.<sendId>.<contactId>.<base64url(HMAC[0..12])>` (los ids son cuid:
 * alfanuméricos, URL-seguros; así el enlace cabe en un SMS de 160).
 * El `1` es la versión. Sin caducidad: es un regalo que la gente conserva.
 */

const VERSION = "1";
const SIG_BYTES = 12;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Clave derivada de `AUTH_SECRET`. Lanza si falta: con una clave vacía firma y
 * verificación coincidirían siempre y cualquier token falsificado pasaría.
 */
const signingKey = (): Buffer => {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("AUTH_SECRET es obligatorio para firmar el enlace del regalo.");
  }
  return crypto.createHmac("sha256", secret).update("gift-page-v1").digest();
};

const sign = (payload: string): Buffer =>
  crypto.createHmac("sha256", signingKey()).update(`${VERSION}.${payload}`).digest().subarray(0, SIG_BYTES);

export const signGiftToken = (sendId: string, contactId: string): string => {
  if (!ID_RE.test(sendId) || !ID_RE.test(contactId)) {
    throw new Error("Identificadores inválidos para el enlace del regalo.");
  }
  const payload = `${sendId}.${contactId}`;
  return `${VERSION}.${payload}.${sign(payload).toString("base64url")}`;
};

export const verifyGiftToken = (token: string): { sendId: string; contactId: string } | null => {
  if (typeof token !== "string" || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  const [, sendId, contactId, sig] = parts;
  if (!ID_RE.test(sendId) || !ID_RE.test(contactId) || !/^[A-Za-z0-9_-]+$/.test(sig)) return null;

  // Se compara el texto exacto de la firma, no los bytes decodificados: base64
  // ignora los bits sobrantes, así que «firma + x» decodificaba a lo mismo y
  // un enlace alterado abría el regalo.
  const expected = Buffer.from(sign(`${sendId}.${contactId}`).toString("base64url"));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return { sendId, contactId };
};
