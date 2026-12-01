import { foldForSearch } from "../search-normalize";

/**
 * ¿Sigue en pie la llamada? — antes de cualquier aviso automático sobre una cita (recordatorio,
 * «Dayana está terminando una reunión, espérala unos 5 minutos», «¿pudiste hablar con Dayana?»,
 * horas para reagendar) se mira qué pasó en el chat DESDE que se agendó (dueña, 30-nov:
 * «antes de enviar el recordatorio tiene que ver qué ha pasado… si el chat sigue igual no lo
 * tiene que revisar, pero si no sigue igual sí»).
 *
 * - +57 322…: Dayana le ofreció reagendar, ella dijo «Si mejor mil gracias q pena» y un segundo
 *   después le llegó «Dayana está terminando una reunión. Espérala unos 5 minutos».
 * - Jamilton: «A esa hora voy a estar ocupado, puede ser para otra ocasión» / «No la verdad no me
 *   da», Dayana le contestó, y a la hora de la llamada le llegó «¿Pudiste hablar con Dayana?».
 *
 * Puro. `unchanged`: nadie escribió nada desde que se agendó más allá de un «ok», «gracias»,
 * «sí» o un sticker → se envía sin revisar. `off`: la persona dijo que no puede, que la cambien o
 * la cancela → no se envía. `review`: el chat cambió y las reglas no alcanzan (Dayana le escribió,
 * la persona contó algo) → lo revisa el modelo.
 */

export type CheckLine = {
  direction: string;
  body: string | null;
  /** Lo escribió Dayana o su equipo (no la IA ni un envío automático). */
  human: boolean;
  /** Lo mandó el sistema solo (recordatorio, aviso, la IA): no cambia nada. */
  auto: boolean;
  sentAt: Date;
};

export type ChatCheckVerdict = "unchanged" | "off" | "review";

/** Palabras de un mensaje que solo confirma o agradece. */
const PLAIN_WORDS = new Set([
  "ok", "okey", "okay", "okis", "oki", "si", "sip", "claro", "listo", "vale", "perfecto", "dale", "de", "acuerdo", "gracias",
  "muchas", "mil", "bendiciones", "bendicion", "amen", "confirmo", "confirmado", "confirmada", "ahi", "estare", "atenta",
  "atento", "te", "la", "lo", "espero", "esperamos", "muy", "bien", "buenas", "buenos", "noches", "tardes", "dias", "hola",
  "dra", "doctora", "dayana", "entendido", "entendida", "genial", "excelente", "super", "senora", "por", "favor", "y",
  "a", "usted", "ti", "igualmente", "tranquila", "tranquilo", "un", "abrazo", "dios", "bendiga", "le", "les", "yo",
]);

const normalize = (text: string) =>
  foldForSearch(text)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/(.)\1{2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** Un «ok», «sí gracias», «perfecto, ahí estaré», un emoji o un sticker. */
export const isPlainAck = (body: string | null): boolean => {
  const t = normalize(body ?? "");
  if (!t) return true;
  return t.split(" ").every((w) => PLAIN_WORDS.has(w) || /^si+$/.test(w));
};

/** La persona dice que no puede, que la cambien o que la cancela. */
const PERSON_OFF =
  /\b(no (puedo|podre|podria|voy a poder|alcanzo|alcanzare|me da|me queda|estare|estoy disponible|llego|voy a estar)|voy a estar ocupad|estoy ocupad|estare ocupad|ocupad[oa] a esa hora|otra (ocasion|vez|fecha|hora|dia)|otro (dia|momento|horario)|reagend|reprogram|re agend|cambiar (la|mi|el) (llamada|cita|hora|horario)|mover (la|mi) (llamada|cita)|cancel|mejor (otro|manana|despues|luego|otra)|si mejor\b|se me (complico|presento|cruzo)|no la puedo atender|no puedo atender)/;

export const personCalledOff = (body: string | null): boolean => PERSON_OFF.test(normalize(body ?? ""));

/**
 * Lo que pasó desde `since` (cuando se agendó). Los envíos automáticos no cuentan como cambio.
 */
export const chatCheckVerdict = (lines: CheckLine[], since: Date): ChatCheckVerdict => {
  const after = lines.filter((l) => l.sentAt.getTime() > since.getTime() && !l.auto);
  if (after.length === 0) return "unchanged";
  const person = after.filter((l) => l.direction === "INBOUND");
  if (person.some((l) => personCalledOff(l.body))) return "off";
  const dayana = after.filter((l) => l.direction === "OUTBOUND" && l.human);
  if (dayana.length === 0 && person.every((l) => isPlainAck(l.body))) return "unchanged";
  return "review";
};

/** La clave del estado revisado: el último mensaje que no es automático (si no cambia, no se revisa otra vez). */
export const chatCheckKey = (lines: { id: string; auto: boolean; sentAt: Date }[], since: Date): string | null => {
  const after = lines.filter((l) => l.sentAt.getTime() > since.getTime() && !l.auto);
  return after.length ? after.reduce((a, b) => (b.sentAt > a.sentAt ? b : a)).id : null;
};
